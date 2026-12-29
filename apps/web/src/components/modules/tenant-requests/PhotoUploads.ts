"use client";

import { useEffect, useRef, useState } from "react";

import { toApiError } from "@abriz/shared";

import { preparePhoto } from "~/utils/prepare-photo";
import {
  UPLOAD_TIME_LIMIT,
  uploadPhoto,
  type PhotoUpload,
} from "~/utils/upload-photo";

export const MAX_PHOTOS = 3;
/** The backend's words when photos are off or the storage is down. */
export const PHOTOS_OFF = "Photo uploads are not available.";

const NOT_OPENED =
  "This file could not be opened as a photo. Choose another one.";
const NOT_SENT = "The upload did not work.";

export interface Photo {
  key: number;
  name: string;
  status: "preparing" | "uploading" | "ready" | "failed";
  /** There once the photo is prepared, which is also what a retry needs. */
  previewUrl: string | null;
  uploadId: string | null;
  /** Why it failed. */
  problem: string | null;
  /** The backend did not take it at a send, although the upload worked. */
  isRefused?: boolean;
}

/** What belongs to a photo and is not shown. */
interface Work {
  controller: AbortController;
  jpeg?: Blob;
  previewUrl?: string;
  uploadId?: string;
}

/** The request for a link cannot be aborted, so it is only not waited for. */
async function withinTimeLimit<Value>(promise: Promise<Value>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(NOT_SENT)), UPLOAD_TIME_LIMIT);
  });

  try {
    return await Promise.race([promise, tooLate]);
  } finally {
    clearTimeout(timer);
  }
}

const linkProblem = (error: unknown) => {
  const { kind, message } = toApiError(error);

  // Only these carry words from the backend that are meant for people.
  return kind === "request" || kind === "unauthorized" ? message : NOT_SENT;
};

/**
 * The photos of one request: each is prepared and uploaded as soon as it is
 * chosen. Nothing here holds back the request: a form sends `readyIds`, and can
 * look at `isBusy` and `hasFailed` to say what is left behind.
 */
export function usePhotoUploads(requestUpload: () => Promise<PhotoUpload>) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const [isOff, setIsOff] = useState(false);
  // In the order shown, and up to date before the next render.
  const works = useRef(new Map<number, Work>());
  const nextKey = useRef(1);
  // One picture at a time: several large ones can exhaust a phone's memory.
  const preparing = useRef(Promise.resolve());

  useEffect(() => {
    const all = works.current;

    return () => {
      for (const { controller, previewUrl } of all.values()) {
        controller.abort();
        if (previewUrl) URL.revokeObjectURL(previewUrl);
      }
    };
  }, []);

  const numberOf = (key: number) => [...works.current.keys()].indexOf(key) + 1;
  const update = (key: number, change: Partial<Photo>, news: string) => {
    setPhotos((current) =>
      current.map((photo) =>
        photo.key === key ? { ...photo, ...change } : photo,
      ),
    );
    setAnnouncement(`Photo ${numberOf(key)} ${news}`);
  };
  const fail = (key: number, problem: string) => {
    update(key, { status: "failed", problem }, `failed. ${problem}`);
  };

  // An aborted signal means the photo or the page is gone: nothing may follow.
  const send = async (key: number, work: Work, jpeg: Blob) => {
    const { signal } = work.controller;
    const shown = {
      previewUrl: work.previewUrl ?? null,
      problem: null,
      isRefused: false,
    };
    update(key, { ...shown, status: "uploading" }, "is uploading.");
    let upload: PhotoUpload;
    try {
      upload = await withinTimeLimit(requestUpload());
    } catch (error) {
      if (signal.aborted) return;
      const problem = linkProblem(error);
      if (problem !== PHOTOS_OFF) return fail(key, problem);
      // Said once at the field, and not again with each photo.
      setIsOff(true);

      return fail(key, "Not uploaded.");
    }
    setIsOff(false);
    const arrived = await uploadPhoto(upload, jpeg, signal);
    if (signal.aborted) return;
    if (!arrived) return fail(key, NOT_SENT);
    work.uploadId = upload.uploadId;
    update(key, { status: "ready", uploadId: upload.uploadId }, "is ready.");
  };

  const prepare = async (key: number, file: File, work: Work) => {
    const { signal } = work.controller;
    if (signal.aborted) return;
    const jpeg = await preparePhoto(file);
    if (signal.aborted) return;
    if (!jpeg) return fail(key, NOT_OPENED);
    work.jpeg = jpeg;
    work.previewUrl = URL.createObjectURL(jpeg);
    // Not awaited: the next photo does not wait for this one's upload.
    void send(key, work, jpeg);
  };

  /** Returns the files for which there was no room. */
  const add = (files: File[]): File[] => {
    const room = MAX_PHOTOS - works.current.size;
    for (const file of files.slice(0, room)) {
      const key = nextKey.current++;
      const work: Work = { controller: new AbortController() };
      works.current.set(key, work);
      setPhotos((current) => [
        ...current,
        {
          key,
          name: file.name,
          status: "preparing",
          previewUrl: null,
          uploadId: null,
          problem: null,
        },
      ]);
      setAnnouncement(`Photo ${numberOf(key)} is being prepared.`);
      preparing.current = preparing.current.then(() =>
        prepare(key, file, work),
      );
    }

    return files.slice(room);
  };

  /** Asks for a new link, since the one before may have run out. */
  const retry = (key: number) => {
    const work = works.current.get(key);
    if (!work?.jpeg) return;
    work.controller.abort();
    work.controller = new AbortController();
    void send(key, work, work.jpeg);
  };

  /**
   * The backend did not take this upload: its photo is not ready any more and
   * needs a new one. False when no photo has it, as after a removal.
   */
  const refuse = (uploadId: string, problem: string) => {
    const found = [...works.current].find(
      ([, work]) => work.uploadId === uploadId,
    );
    if (!found) return false;
    const [key, work] = found;
    delete work.uploadId;
    update(
      key,
      { status: "failed", problem, uploadId: null, isRefused: true },
      `was not accepted. ${problem}`,
    );

    return true;
  };

  const remove = (key: number) => {
    const work = works.current.get(key);
    if (!work) return;
    const number = numberOf(key);
    work.controller.abort();
    if (work.previewUrl) URL.revokeObjectURL(work.previewUrl);
    works.current.delete(key);
    setPhotos((current) => current.filter((photo) => photo.key !== key));
    setAnnouncement(`Photo ${number} removed.`);
  };

  return {
    photos,
    /** In the order shown. */
    readyIds: photos.flatMap(({ status, uploadId }) =>
      status === "ready" && uploadId ? [uploadId] : [],
    ),
    isBusy: photos.some(
      ({ status }) => status === "preparing" || status === "uploading",
    ),
    hasFailed: photos.some(({ status }) => status === "failed"),
    isOff,
    /** The latest change, for screen readers. */
    announcement,
    add,
    retry,
    refuse,
    remove,
  };
}

export type PhotoUploads = ReturnType<typeof usePhotoUploads>;
