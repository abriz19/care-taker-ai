"use client";

import { useState } from "react";

import type { ApiError, FieldErrors } from "@abriz/shared";

import type { PhotoUploads } from "./PhotoUploads";

/** A refused photo, by its place in the list that was sent. */
export const REFUSED_PHOTO = /^photoUploadIds\.(\d+)$/;

/** The backend's answers to a send whose photos the storage does not take. */
const STORAGE_DOWN: Record<string, string> = {
  // Without its advice, which the field gives.
  "Photos cannot be stored right now. You can send the request without photos.":
    "Photos cannot be stored right now.",
};

/** A send that may be stored: it runs, or it was not clearly refused. */
interface Sent {
  content: string;
  ids: string[];
  /** The keys of the photos that were chosen then, sent or not. */
  chosen: number[];
  /** A send of these ids ended without an answer. */
  mayBeStored: boolean;
}

/** Whether the backend takes a send for this one. */
const isOf = (content: string, ids: string[]) => (send: Sent) =>
  send.content === content && send.ids.join() === ids.join();

/** "Photo 2", or "Photos 1, 2 and 3". */
function named(numbers: number[]): string {
  const last = numbers.at(-1);

  return numbers.length === 1
    ? `Photo ${last}`
    : `Photos ${numbers.slice(0, -1).join(", ")} and ${last}`;
}

/** Which of the chosen photos go out with a send of the form. */
export function usePhotoSending(
  {
    photos,
    readyIds,
    refuse,
  }: Pick<PhotoUploads, "photos" | "readyIds" | "refuse">,
  content: string,
) {
  // The backend knows a repeat by the content and the ids of the photos. While
  // the outcome of a send is unknown, a repeat of it therefore carries exactly
  // the same ids: with others it could be stored twice. It is another request
  // once the content changes, a photo that was sent is taken away, or one is
  // chosen after the send.
  const [sent, setSent] = useState<Sent[]>([]);
  /** Whether a photo was chosen that was not there with these keys. */
  const hasAddedTo = (chosen: number[]) =>
    photos.some(({ key }) => !chosen.includes(key));
  // The latest is last.
  const repeated = sent
    .filter(
      (send) =>
        send.content === content &&
        !hasAddedTo(send.chosen) &&
        send.ids.every((id) => photos.some(({ uploadId }) => uploadId === id)),
    )
    .at(-1);
  const nextIds = repeated?.ids ?? readyIds;

  /** The numbers of the chosen photos that are not among those of a send. */
  const notAmong = (ids: string[]) =>
    photos.flatMap(({ uploadId }, index) =>
      uploadId && ids.includes(uploadId) ? [] : [index + 1],
    );

  /** Records a send, and gives back the ids that go with it. */
  const send = (isWithoutPhotos: boolean): string[] => {
    const ids = repeated?.ids ?? (isWithoutPhotos ? [] : readyIds);
    const chosen = photos.map(({ key }) => key);
    setSent((current) => {
      const isSame = isOf(content, ids);
      const mayBeStored = current.some(
        (earlier) => isSame(earlier) && earlier.mayBeStored,
      );

      return [
        ...current.filter((earlier) => !isSame(earlier)),
        { content, ids, chosen, mayBeStored },
      ];
    });

    return ids;
  };

  /**
   * After a failed send: marks the photos that the backend refused, and gives
   * back what the form has to show. The text of a photo that is gone meanwhile
   * is in `gone`.
   */
  const fail = (
    {
      kind,
      fieldErrors,
      message,
    }: Pick<ApiError, "kind" | "fieldErrors" | "message">,
    sentContent: string,
    ids: string[],
  ) => {
    // For the field, when it was the storage and photos had been sent.
    const storageDown = ids.length > 0 ? STORAGE_DOWN[message] : undefined;
    const isSame = isOf(sentContent, ids);
    if (kind === "network" || kind === "server") {
      setSent((current) =>
        current.map((send) =>
          isSame(send) ? { ...send, mayBeStored: true } : send,
        ),
      );
    } else {
      // This one stored nothing. An earlier one still may have, unless the
      // answer is about the storage: the backend looks for a stored request
      // before it touches that, as it does before it refuses a photo.
      setSent((current) =>
        current.filter(
          (send) => !isSame(send) || (send.mayBeStored && !storageDown),
        ),
      );
    }

    const rest: FieldErrors = {};
    const refused: string[] = [];
    const gone: string[] = [];
    for (const [field, messages] of Object.entries(fieldErrors)) {
      const [, index] = REFUSED_PHOTO.exec(field) ?? [];
      const id = index === undefined ? undefined : ids[Number(index)];
      const [text] = messages;
      if (!id || !text) rest[field] = messages;
      else {
        refused.push(id);
        if (!refuse(id, text)) gone.push(`A photo you removed: ${text}`);
      }
    }
    // Not under a refused id again, also not as a repeat of an earlier send.
    if (refused.length > 0) {
      setSent((current) =>
        current.filter((send) => !send.ids.some((id) => refused.includes(id))),
      );
    }

    return { storageDown, rest, gone };
  };

  /** What the chosen photos have to do with a saved, running or next send. */
  const note = (savedIds?: string[], sendingIds?: string[]): string | null => {
    const left = notAmong(savedIds ?? sendingIds ?? nextIds);
    if (left.length === 0) return null;
    const are = left.length === 1 ? "is" : "are";
    if (savedIds) return `${named(left)} ${are} not part of the saved request.`;
    if (sendingIds) {
      return `${named(left)} ${are} not part of what is being sent.`;
    }
    const next = `${named(left)} will not be part of the request if you send now.`;
    if (!repeated) return next;
    // A repeat does not take them, also not once they are ready.
    const include =
      left.length === 1
        ? "it, remove the photo and add it again"
        : "them, remove those photos and add them again";

    return `${next} Sending again repeats what you sent before. To include ${include}, or change the text.`;
  };

  return {
    /** The next send repeats one whose outcome may be unknown. */
    isRepeat: repeated !== undefined,
    send,
    fail,
    note,
    hasAddedTo,
    /** Whether every chosen photo is among these ids. */
    hasAll: (ids: string[]) => notAmong(ids).length === 0,
    /**
     * From the photos, so that an entry goes with the photo it is about. Named
     * like the backend's errors, by the place in the list.
     */
    refused: Object.fromEntries(
      photos.flatMap(({ isRefused, problem }, index) =>
        isRefused
          ? [[`photoUploadIds.${index}`, `Photo ${index + 1}: ${problem}`]]
          : [],
      ),
    ),
  };
}
