"use client";

import { useId, useRef, useState } from "react";

import { Button } from "~/components/ui/Button";
import { Field } from "~/components/ui/Field";
import { Input } from "~/components/ui/Input";
import { cn } from "~/utils/cn";
import { MAX_PHOTOS, type Photo, type PhotoUploads } from "./PhotoUploads";

const STATE = {
  preparing: "Being prepared…",
  uploading: "Uploading…",
  ready: "Ready",
};

function PhotoRow({
  photo,
  number,
  isOff,
  onRetry,
  onRemove,
}: {
  photo: Photo;
  number: number;
  isOff: boolean;
  onRetry: () => void;
  onRemove: () => void;
}) {
  const id = useId();
  const isFailed = photo.status === "failed";
  const describedBy = isFailed ? `${id}-state` : undefined;
  const removeRef = useRef<HTMLButtonElement>(null);

  return (
    <li className="flex gap-3">
      {photo.previewUrl ? (
        // A local object link: there is nothing for next/image to optimise.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photo.previewUrl}
          alt={`Preview of photo ${number}`}
          className="size-20 shrink-0 rounded-md object-cover"
        />
      ) : (
        <div
          aria-hidden="true"
          className="size-20 shrink-0 rounded-md bg-slate-200"
        />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="break-all text-sm font-medium">
          Photo {number}: {photo.name}
        </p>
        <p
          id={`${id}-state`}
          className={cn(
            "text-sm",
            isFailed && !isOff ? "text-red-700" : "text-slate-600",
          )}
        >
          {photo.status === "failed" ? photo.problem : STATE[photo.status]}
        </p>
        <div className="flex flex-wrap gap-2">
          {isFailed && photo.previewUrl && (
            <Button
              aria-label={`Try again with photo ${number}`}
              aria-describedby={describedBy}
              onClick={() => {
                // This button goes away, and the focus would go with it.
                removeRef.current?.focus();
                onRetry();
              }}
            >
              Try again
            </Button>
          )}
          <Button
            ref={removeRef}
            data-remove=""
            aria-label={`Remove photo ${number}`}
            aria-describedby={describedBy}
            onClick={onRemove}
          >
            Remove
          </Button>
        </div>
      </div>
    </li>
  );
}

/**
 * Chooses up to three photos for a request. It only has buttons that do not
 * send the form, and holds nothing back.
 */
export function PhotoField({
  uploads,
  error,
  onSendWithout,
}: {
  uploads: PhotoUploads;
  /** Why the backend refused the photos of a send. */
  error?: string;
  onSendWithout?: () => void;
}) {
  const { photos, isOff, announcement, add, retry, remove } = uploads;
  const problem =
    error ??
    (photos.some(({ isRefused }) => isRefused)
      ? "Not every photo was accepted."
      : undefined);
  const [refusal, setRefusal] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  const removeAndMoveFocus = (key: number, index: number) => {
    // To the photo that moves into its place, or else the one before it.
    const buttons = rootRef.current?.querySelectorAll<HTMLElement>(
      "button[data-remove]",
    );
    const next =
      buttons?.[index + 1] ??
      buttons?.[index - 1] ??
      rootRef.current?.querySelector<HTMLElement>("input");
    next?.focus();
    setRefusal("");
    remove(key);
  };

  return (
    <div ref={rootRef} className="space-y-3">
      <Field
        label="Photos (optional)"
        hint={`Up to ${MAX_PHOTOS}, from your camera or your files. You do not need a photo to send your request.`}
        error={
          problem && onSendWithout
            ? `${problem} You can send your request without photos.`
            : problem
        }
      >
        <Input
          name="photoUploadIds"
          type="file"
          accept="image/*"
          multiple
          onChange={(event) => {
            const refused = add(Array.from(event.target.files ?? []));
            // So that a removed file can be chosen again.
            event.target.value = "";
            setRefusal(
              refused.length === 0
                ? ""
                : `You can add up to ${MAX_PHOTOS} photos. Not added: ${refused.map(({ name }) => name).join(", ")}.`,
            );
          }}
        />
      </Field>
      {problem && onSendWithout && (
        <Button onClick={onSendWithout}>Send without photos</Button>
      )}
      {/* Always there, so screen readers announce what appears in it. */}
      <p role="status" className="text-sm font-medium">
        {isOff &&
          "Photos cannot be added at the moment. You can send your request without them."}
      </p>
      <p role="status" className="break-words text-sm text-red-700">
        {refusal}
      </p>
      {photos.length > 0 && (
        <ul aria-label="Chosen photos" className="space-y-3">
          {photos.map((photo, index) => (
            <PhotoRow
              key={photo.key}
              photo={photo}
              number={index + 1}
              isOff={isOff}
              onRetry={() => retry(photo.key)}
              onRemove={() => removeAndMoveFocus(photo.key, index)}
            />
          ))}
        </ul>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
