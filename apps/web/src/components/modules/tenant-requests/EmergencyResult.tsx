"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

import type { TenantRequestFieldsFragment } from "@abriz/types";

import { SafetyGuidanceList } from "./SafetyGuidanceList";

/** Takes the place of the whole form, so the guidance cannot be missed. */
export function EmergencyResult({
  request,
  visitsHeldBack,
}: {
  request: TenantRequestFieldsFragment;
  visitsHeldBack: boolean;
}) {
  const guidanceRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    guidanceRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <>
      <div
        ref={guidanceRef}
        tabIndex={-1}
        role="region"
        aria-labelledby="emergency-title"
        className="space-y-3"
      >
        <h1 id="emergency-title" className="text-2xl font-bold text-red-800">
          Emergency: read this now
        </h1>
        <SafetyGuidanceList guidance={request.safetyGuidance} />
      </div>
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
