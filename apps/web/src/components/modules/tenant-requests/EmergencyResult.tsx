"use client";

import Link from "next/link";

import type { TenantRequestFieldsFragment } from "@abriz/types";

import { missingPhotosText } from "./labels";
import { SafetyGuidanceList } from "./SafetyGuidanceList";

/** Takes the place of the whole form, so the guidance cannot be missed. */
export function EmergencyResult({
  requests,
  visitsHeldBack,
  hasChanged,
  missingPhotos,
}: {
  /** Newest first. Several when more than one send was answered. */
  requests: TenantRequestFieldsFragment[];
  visitsHeldBack: boolean;
  /** The form was changed after it was sent. */
  hasChanged: boolean;
  missingPhotos: number;
}) {
  const [requestId, ...others] = [...new Set(requests.map(({ id }) => id))];

  return (
    <>
      <SafetyGuidanceList
        guidance={requests.flatMap(({ safetyGuidance }) => safetyGuidance)}
        headingAs="h1"
      />
      {hasChanged && (
        <p className="font-semibold text-red-800">
          What you changed after pressing Send is not part of this request. If
          you added a danger, tell the emergency service about it, or report it
          in a new request.
        </p>
      )}
      {missingPhotos > 0 && <p>{missingPhotosText(missingPhotos)}</p>}
      {visitsHeldBack && (
        <p>No visit times were saved, because one of them was unfinished.</p>
      )}
      <p>
        {others.length === 0 ? "Your request is" : "Your requests are"} saved.
        Do not wait for a reply before you act.
      </p>
      <p className="flex flex-wrap gap-4">
        {others.length === 0 && (
          <Link href={`/requests/${requestId}`} className="underline">
            View your request
          </Link>
        )}
        <Link href="/requests" className="underline">
          Back to your requests
        </Link>
      </p>
    </>
  );
}
