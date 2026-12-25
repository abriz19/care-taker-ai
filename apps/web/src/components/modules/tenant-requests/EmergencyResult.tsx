"use client";

import Link from "next/link";

import type { TenantRequestFieldsFragment } from "@abriz/types";

import { SafetyGuidanceList } from "./SafetyGuidanceList";

/** Takes the place of the whole form, so the guidance cannot be missed. */
export function EmergencyResult({
  request,
  visitsHeldBack,
  hasChanged,
}: {
  request: TenantRequestFieldsFragment;
  visitsHeldBack: boolean;
  /** The form was changed after it was sent. */
  hasChanged: boolean;
}) {
  return (
    <>
      <SafetyGuidanceList guidance={request.safetyGuidance} headingAs="h1" />
      {hasChanged && (
        <p className="font-semibold text-red-800">
          What you changed after pressing Send was not sent. If you added a
          danger, tell the emergency service about it, or report it in a new
          request.
        </p>
      )}
      {visitsHeldBack && (
        <p>No visit times were saved, because one of them was unfinished.</p>
      )}
      <p>Your request is saved. Do not wait for a reply before you act.</p>
      <p className="flex flex-wrap gap-4">
        <Link href={`/requests/${request.id}`} className="underline">
          View your request
        </Link>
        <Link href="/requests" className="underline">
          Back to your requests
        </Link>
      </p>
    </>
  );
}
