"use client";

import Link from "next/link";
import { useState } from "react";
import { skipToken, useQuery } from "@tanstack/react-query";

import type { TenantRequestFieldsFragment } from "@abriz/types";

import { LoadFailed } from "~/components/ui/LoadFailed";
import { formatDateTime } from "~/utils/format-date-time";
import { missingPhotosText, STATUS_TEXT } from "./labels";
import { useTakesLateEmergencies } from "./late-emergency";
import { QuestionForm } from "./QuestionForm";
import { RequestPhotos } from "./RequestPhotos";
import { SafetyGuidanceList } from "./SafetyGuidanceList";
import { useMyRequest } from "./use-tenant-requests";

export function RequestDetail({ id }: { id: string }) {
  const { request, status, isStatusStale, error, refetch } = useMyRequest(id);
  // Left by the form that sent this request, for as long as the app is open.
  const { data: missingPhotos } = useQuery<number>({
    queryKey: ["missing-photos", id],
    queryFn: skipToken,
  });
  // The API's words for a mistyped address are technical.
  const message = error?.message.includes("uuid is expected")
    ? "This address does not lead to a request."
    : error?.message;
  // The status check can be ahead of the request, which carries the guidance.
  const isGuidanceMissing =
    status === "EMERGENCY" && !request?.safetyGuidance.length;
  // Of other reports, whose answer came after the tenant had left their page.
  const [others, setOthers] = useState<TenantRequestFieldsFragment[]>([]);
  useTakesLateEmergencies((other) => {
    setOthers((current) => [other, ...current]);

    return true;
  });
  const guidance = [...others, ...(request ? [request] : [])].flatMap(
    ({ safetyGuidance }) => safetyGuidance,
  );
  // A report can be answered more than once.
  const otherIds = [...new Set(others.map((other) => other.id))].filter(
    (otherId) => otherId !== id,
  );

  return (
    <>
      {guidance.length > 0 && (
        <SafetyGuidanceList guidance={guidance} headingAs="h2" />
      )}
      {otherIds.map((otherId) => (
        <p key={otherId} className="font-semibold text-red-800">
          The advice above is also about another report you sent.{" "}
          <Link href={`/requests/${otherId}`} className="underline">
            View that report
          </Link>
        </p>
      ))}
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
      {missingPhotos !== undefined && missingPhotos > 0 && (
        <p>{missingPhotosText(missingPhotos)}</p>
      )}
      {request && (
        <>
          <QuestionForm
            key={request.id}
            requestId={request.id}
            status={request.status}
            openQuestions={request.openQuestions}
            onRefused={() => void refetch()}
          />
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
            {request.photos.length > 0 && (
              <div>
                <dt>Photos</dt>
                <dd>
                  <RequestPhotos photos={request.photos} />
                </dd>
              </div>
            )}
            <div>
              <dt>Home</dt>
              <dd className="break-words">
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
