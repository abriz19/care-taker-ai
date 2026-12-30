"use client";

import { useState } from "react";

import type { TenantRequestFieldsFragment } from "@abriz/types";

function Photo({
  url,
  label,
}: {
  url: string | null | undefined;
  label: string;
}) {
  // Every read brings a new link to the same picture. The picture keeps the one
  // it has, so that it does not load again, unless that one did not load.
  const [src, setSrc] = useState(url);
  const [hasFailed, setHasFailed] = useState(false);
  if (url && url !== src && (!src || hasFailed)) {
    setSrc(url);
    setHasFailed(false);
  }

  // A read without a link does not take away a picture that is shown.
  if (!src) return <p>{label} cannot be shown at the moment.</p>;

  return (
    // The newest link, because a link ends after some minutes. noreferrer: the
    // storage is not told the address of this page.
    <a href={url ?? src} target="_blank" rel="noreferrer">
      {/* next/image would fetch and keep the private picture on our server. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={label}
        referrerPolicy="no-referrer"
        className="size-32 rounded-md object-cover"
        onError={() => setHasFailed(true)}
      />
    </a>
  );
}

/** The photos of a request, each opened large in a new tab. */
export function RequestPhotos({
  photos,
}: {
  photos: TenantRequestFieldsFragment["photos"];
}) {
  return (
    <ul className="flex flex-wrap gap-3">
      {photos.map(({ id, url }, index) => (
        <li key={id}>
          <Photo url={url} label={`Photo ${index + 1} of ${photos.length}`} />
        </li>
      ))}
    </ul>
  );
}
