"use client";

import Link from "next/link";

import { formatDateTime, STATUS_TEXT } from "./labels";
import { LoadFailed } from "./LoadFailed";
import { SafetyGuidanceList } from "./SafetyGuidanceList";
import { useMyRequest } from "./use-tenant-requests";

export function RequestDetail({ id }: { id: string }) {
  const { request, status, isStatusStale, error, refetch } = useMyRequest(id);
  // The API's words for a mistyped address are technical.
  const message = error?.message.includes("uuid is expected")
    ? "This address does not lead to a request."
    : error?.message;
  // The status check can be ahead of the request, which carries the guidance.
  const isGuidanceMissing =
    status === "EMERGENCY" && !request?.safetyGuidance.length;

  return (
    <>
      {request && request.safetyGuidance.length > 0 && (
        <SafetyGuidanceList guidance={request.safetyGuidance} headingAs="h2" />
      )}
      {/* inline-block, or the gap to the guidance above it is lost. */}
      <Link href="/requests" className="inline-block underline">
        Back to your requests
      </Link>
      <h1 className="text-2xl font-semibold">Your request</h1>
      <LoadFailed message={message} onRetry={() => void refetch()} />
      <div role="status" className="space-y-1">
        {status ? (
          <>
            <p>
              Status: <strong>{STATUS_TEXT[status].label}</strong>
            </p>
            <p>
              {isGuidanceMissing
                ? "Do not wait for a reply. If you are in danger, leave and call your local emergency number. The safety advice is being loaded."
                : STATUS_TEXT[status].explanation}
            </p>
          </>
        ) : (
          !error && <p>Loading…</p>
        )}
      </div>
      {request && (
        <>
          {isStatusStale && (
            <p className="text-sm text-red-700">
              The status could not be updated. It will be tried again.
            </p>
          )}
          <dl className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 [&_dt]:text-sm [&_dt]:font-medium [&_dt]:text-slate-600">
            <div>
              <dt>Problem</dt>
              <dd className="whitespace-pre-wrap break-words">
                {request.description}
              </dd>
            </div>
            <div>
              <dt>Home</dt>
              <dd>
                {request.unit.label}, {request.unit.propertyName},{" "}
                {request.unit.propertyAddress}
              </dd>
            </div>
            <div>
              <dt>Sent</dt>
              <dd>{formatDateTime(request.createdAt)}</dd>
            </div>
            <div>
              <dt>Visit times</dt>
              {request.visitWindows.length === 0 && <dd>None given</dd>}
              {request.visitWindows.map(({ startsAt, endsAt }) => (
                <dd key={`${startsAt} ${endsAt}`}>
                  {formatDateTime(startsAt)} to {formatDateTime(endsAt)}
                </dd>
              ))}
            </div>
            <div>
              <dt>Entry when you are not there</dt>
              <dd>{request.permissionToEnter ? "Allowed" : "Not allowed"}</dd>
            </div>
            {request.accessInstructions && (
              <div>
                <dt>How to get in</dt>
                <dd className="whitespace-pre-wrap break-words">
                  {request.accessInstructions}
                </dd>
              </div>
            )}
            <div>
              <dt>Contact</dt>
              <dd className="break-words">{request.contactName}</dd>
              <dd>{request.contactPhone}</dd>
              {request.contactEmail && (
                <dd className="break-all">{request.contactEmail}</dd>
              )}
            </div>
          </dl>
        </>
      )}
    </>
  );
}
