import { randomUUID } from "node:crypto";
import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from "@nestjs/common";

import { ObjectStorage, type UploadUrl } from "@infrastructure/storage";
import type { FieldErrors } from "@infrastructure/validation";
import { describeError } from "./write-errors";

const JPEG = "image/jpeg";
const JPEG_START = Buffer.from([0xff, 0xd8, 0xff]);
const MAX_BYTES = 4 * 1024 * 1024;

/** How long a caller waits for all photos of one step. Storage has a limit of its own for each call. */
export const PHOTO_LIMITS_MS = {
  submit: 15_000,
  /** Together with the links in the answer less than 5 seconds. */
  emergency: 2_500,
  links: 2_000,
  triage: 15_000,
};

/** The words go into the history that the manager reads. */
type PhotoProblem =
  "missing" | "not a JPEG" | "larger than 4 MB" | "storage unavailable";

export interface KeptPhoto {
  objectKey: string;
  sizeBytes: number;
  /** From 1, as the tenant sent them. */
  position: number;
}

export interface SkippedPhoto {
  position: number;
  problem: PhotoProblem;
}

export interface CheckedPhotos {
  kept: KeptPhoto[];
  skipped: SkippedPhoto[];
}

export interface StoredPhoto {
  id: string;
  /** Null where no link is made, such as in lists. */
  objectKey: string | null;
}

export interface PhotoLink {
  id: string;
  url: string | null;
}

export type PhotoUpload = UploadUrl & { uploadId: string };

/** The id of the person is part of the place, so nobody can send the upload of somebody else. */
const uploadKey = (userId: string, uploadId: string) =>
  `uploads/${userId}/${uploadId.toLowerCase()}`;

/** No call here may run inside a transaction: the storage can take seconds. */
@Injectable()
export class RequestPhotosService {
  private readonly logger = new Logger(RequestPhotosService.name);

  constructor(private readonly storage: ObjectStorage) {}

  async createUpload(userId: string): Promise<PhotoUpload> {
    const uploadId = randomUUID();
    const upload = await this.storage.createUploadUrl(
      uploadKey(userId, uploadId),
      JPEG,
      MAX_BYTES,
    );

    return { uploadId, ...upload };
  }

  /** Copies the uploads to a place for good and checks the copies. Never rejects. */
  async keep(
    userId: string,
    requestId: string,
    uploadIds: string[],
    limitMs: number,
  ): Promise<CheckedPhotos> {
    const photos = await Promise.all(
      uploadIds.map(async (uploadId, index) => {
        const position = index + 1;
        try {
          const photo = await within(
            limitMs,
            this.keepOne(uploadKey(userId, uploadId)),
          );

          return { position, ...photo };
        } catch (error) {
          this.logger.warn({
            message: "A photo could not be kept",
            requestId,
            position,
            ...describeError(error),
          });

          return { position, problem: "storage unavailable" as const };
        }
      }),
    );

    return {
      kept: photos.filter((photo) => "objectKey" in photo),
      skipped: photos.filter((photo) => "problem" in photo),
    };
  }

  /** In the same order. Without a link where the storage gives none in time. */
  linksTo(requestId: string, photos: StoredPhoto[]): Promise<PhotoLink[]> {
    return Promise.all(
      photos.map(async ({ id, objectKey }) => {
        if (!objectKey) return { id, url: null };

        try {
          const url = await within(
            PHOTO_LIMITS_MS.links,
            this.storage.createDownloadUrl(objectKey),
          );

          return { id, url };
        } catch (error) {
          this.logger.warn({
            message: "A photo link could not be made",
            requestId,
            ...describeError(error),
          });

          return { id, url: null };
        }
      }),
    );
  }

  /** All of them or an error. */
  load(objectKeys: string[]): Promise<Buffer[]> {
    return within(
      PHOTO_LIMITS_MS.triage,
      Promise.all(objectKeys.map((key) => this.storage.download(key))),
    );
  }

  private async keepOne(
    upload: string,
  ): Promise<Omit<KeptPhoto, "position"> | { problem: PhotoProblem }> {
    // A new place every time, so that no later submit can replace a photo that was checked.
    const objectKey = `photos/${randomUUID()}`;
    if (!(await this.storage.copy(upload, objectKey))) {
      return { problem: "missing" };
    }

    // The copy, because the browser can still replace the upload.
    const { sizeBytes, firstBytes } = await this.storage.inspect(objectKey);
    if (sizeBytes > MAX_BYTES) return { problem: "larger than 4 MB" };
    if (!firstBytes.subarray(0, JPEG_START.length).equals(JPEG_START)) {
      return { problem: "not a JPEG" };
    }

    return { objectKey, sizeBytes };
  }
}

const MESSAGES: Record<Exclude<PhotoProblem, "storage unavailable">, string> = {
  missing: "This photo has not arrived. Add it again.",
  "not a JPEG": "This photo is not a JPEG.",
  "larger than 4 MB": "This photo is larger than 4 MB.",
};

/** For a request that can wait: every photo or none. Same error shape as input validation. */
export function assertAllKept({ skipped }: CheckedPhotos): void {
  const errors: FieldErrors = {};
  for (const { position, problem } of skipped) {
    if (problem === "storage unavailable") continue;
    errors[`photoUploadIds.${position - 1}`] = [MESSAGES[problem]];
  }

  const message = Object.values(errors)[0]?.[0];
  if (message) throw new UnprocessableEntityException({ message, errors });
  if (skipped.length > 0) {
    throw new ServiceUnavailableException(
      "Photos cannot be stored right now. You can send the request without photos.",
    );
  }
}

/** Gives up waiting. What the storage does later has no effect. */
async function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () =>
        reject(
          Object.assign(new Error("Out of time"), { name: "TimeoutError" }),
        ),
      ms,
    );
  });

  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
