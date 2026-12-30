import { addAbortSignal, type Readable } from "node:stream";
import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type * as Gcs from "@google-cloud/storage";

import type { Configuration } from "@config";

/** What `download` holds in memory at most. A photo may have 4 MB. */
export const MAX_DOWNLOAD_BYTES = 5 * 1024 * 1024;

const LINK_LIFETIME_MS = 10 * 60 * 1000;
const FIRST_BYTES = 16;
const UNAVAILABLE = "Photo uploads are not available.";

/**
 * All metadata of a kept photo. Google takes over what the uploader chose when
 * a copy names none, so the fields that stay empty are named as well.
 */
const PHOTO_METADATA = {
  contentType: "image/jpeg",
  contentDisposition: "inline",
  cacheControl: "private",
  contentEncoding: null,
  contentLanguage: null,
  customTime: null,
  metadata: null,
};

export interface UploadUrl {
  url: string;
  /** What the browser has to send with the PUT, or Google refuses it. */
  headers: { name: string; value: string }[];
  expiresAt: Date;
}

/**
 * The private Cloud Storage bucket. Every method throws a 503 when there is no
 * bucket, or when the call fails or takes too long.
 */
@Injectable()
export class ObjectStorage {
  protected readonly timeoutMs: number = 10_000;
  private readonly logger = new Logger(ObjectStorage.name);
  private readonly bucketName: string;
  private bucket: Gcs.Bucket | undefined;

  constructor(config: ConfigService<Configuration, true>) {
    this.bucketName = config.get("storage", { infer: true }).bucket;
  }

  /** A link that takes one PUT of this type, of 1 to `maxBytes` bytes. */
  createUploadUrl(
    key: string,
    contentType: string,
    maxBytes: number,
  ): Promise<UploadUrl> {
    return this.run("createUploadUrl", async (bucket) => {
      const signedAt = thisSecond();
      const expiresAt = new Date(signedAt.getTime() + LINK_LIFETIME_MS);
      const range = `1,${maxBytes}`;
      const [url] = await bucket.file(key).getSignedUrl({
        version: "v4",
        action: "write",
        accessibleAt: signedAt,
        expires: expiresAt,
        contentType,
        extensionHeaders: { "x-goog-content-length-range": range },
      });

      return {
        url,
        headers: [
          { name: "Content-Type", value: contentType },
          { name: "x-goog-content-length-range", value: range },
        ],
        expiresAt,
      };
    });
  }

  /** A link that shows a photo, whatever the metadata of the object says. */
  createDownloadUrl(key: string): Promise<string> {
    return this.run("createDownloadUrl", async (bucket) => {
      const signedAt = thisSecond();
      const [url] = await bucket.file(key).getSignedUrl({
        version: "v4",
        action: "read",
        accessibleAt: signedAt,
        expires: new Date(signedAt.getTime() + LINK_LIFETIME_MS),
        responseType: PHOTO_METADATA.contentType,
        responseDisposition: PHOTO_METADATA.contentDisposition,
      });

      return url;
    });
  }

  /** Copies the bytes of a photo only. False when there is nothing at `from`. */
  copy(from: string, to: string): Promise<boolean> {
    return this.run("copy", async (bucket) => {
      try {
        // Not File.copy: it finishes a copy in parts without our metadata.
        const { data } = await bucket.storage.storageTransport.makeRequest<{
          done?: boolean;
        }>({
          method: "POST",
          url: `/storage/v1/b/${bucket.name}/o/${encodeURIComponent(from)}/rewriteTo/b/${bucket.name}/o/${encodeURIComponent(to)}`,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(PHOTO_METADATA),
        });
        if (!data.done) throw failure("UnfinishedCopyError");
      } catch (error) {
        if ((error as { status?: unknown }).status === 404) return false;
        throw error;
      }

      return true;
    });
  }

  inspect(key: string): Promise<{ sizeBytes: number; firstBytes: Buffer }> {
    return this.run("inspect", async (bucket, deadline) => {
      const file = bucket.file(key);
      const [metadata] = await file.getMetadata();
      const sizeBytes = Number(metadata.size);
      if (!Number.isSafeInteger(sizeBytes)) throw failure("NoSizeError");
      // An empty object has no range to ask for.
      if (sizeBytes === 0) return { sizeBytes, firstBytes: Buffer.alloc(0) };

      const stream = file.createReadStream({
        start: 0,
        end: FIRST_BYTES - 1,
        decompress: false,
      });
      const bytes = await readFrom(stream, FIRST_BYTES, deadline);

      return { sizeBytes, firstBytes: bytes.subarray(0, FIRST_BYTES) };
    });
  }

  /** The stored bytes, for an object of at most `MAX_DOWNLOAD_BYTES`. */
  download(key: string): Promise<Buffer> {
    return this.run("download", async (bucket, deadline) => {
      // Not unpacked: a small compressed upload could fill the memory.
      const stream = bucket.file(key).createReadStream({ decompress: false });
      const bytes = await readFrom(stream, MAX_DOWNLOAD_BYTES + 1, deadline);
      if (bytes.length > MAX_DOWNLOAD_BYTES) throw failure("TooLargeError");

      return bytes;
    });
  }

  /** Makes no call and looks for no credentials: the first operation does. */
  protected createStorage(options: Gcs.StorageOptions): Gcs.Storage {
    // Loaded here and not at the top: see storage.config.ts.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Storage } = require("@google-cloud/storage") as typeof Gcs;

    return new Storage(options);
  }

  /**
   * One attempt with a deadline. The package's own timeout covers one request
   * only, and neither a signature nor the lookup of credentials.
   */
  private async run<T>(
    operation: string,
    work: (bucket: Gcs.Bucket, deadline: AbortSignal) => Promise<T>,
  ): Promise<T> {
    if (!this.bucketName) throw new ServiceUnavailableException(UNAVAILABLE);

    const deadline = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        deadline.abort();
        reject(failure("TimeoutError"));
      }, this.timeoutMs);
    });

    try {
      this.bucket ??= this.createStorage({
        retryOptions: { autoRetry: false },
        timeout: this.timeoutMs,
      }).bucket(this.bucketName);

      return await Promise.race([work(this.bucket, deadline.signal), timeout]);
    } catch (error) {
      // The package's error can quote the request, its token and the answer.
      this.logger.warn({
        message: "A storage operation failed",
        operation,
        ...describe(error),
      });
      throw new ServiceUnavailableException(UNAVAILABLE);
    } finally {
      clearTimeout(timer);
    }
  }
}

/** A signed link counts in whole seconds. */
const thisSecond = () => new Date(Math.floor(Date.now() / 1000) * 1000);

const failure = (name: string) => Object.assign(new Error(name), { name });

/** Reads until the end, or until it has at least `enough` bytes. */
async function readFrom(
  stream: Readable,
  enough: number,
  deadline: AbortSignal,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let length = 0;
  // Leaving the loop, early or by an error, closes the connection.
  for await (const chunk of addAbortSignal(deadline, stream)) {
    chunks.push(chunk as Buffer);
    length += (chunk as Buffer).length;
    if (length >= enough) break;
  }

  return Buffer.concat(chunks);
}

/** A status or the name of the error: nothing that can hold a secret. */
function describe(error: unknown): { kind: string; status?: number } {
  const { status, code, name } = error as Record<string, unknown>;
  if (typeof status === "number") return { kind: "http", status };

  const kind = [code, name].find(
    (value): value is string =>
      typeof value === "string" && /^\w{1,64}$/.test(value),
  );

  return { kind: kind ?? "unknown" };
}
