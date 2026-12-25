"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import type {
  ManagedRequestFieldsFragment,
  RequestStatus,
  ReviewReason,
} from "@abriz/types";

import { Card } from "~/components/ui/Card";
import { listUrl, parseFilters } from "./filters";
import {
  activityLabel,
  CATEGORY_LABELS,
  CONFIDENCE_LABELS,
  formatDateTime,
  HAZARD_LABELS,
  labelOf,
  REVIEW_REASON_LABELS,
  ruleLabel,
  STATUS_LABELS,
  URGENCY_LABELS,
} from "./labels";
import { LoadFailed } from "./LoadFailed";
import { useManagedRequest } from "./use-managed-requests";

type Activity = ManagedRequestFieldsFragment["activities"][number];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <h2 className="font-semibold">{title}</h2>
      {children}
    </Card>
  );
}

function noteText({ type }: Activity, note: string): string {
  // The note of a safety check lists the rules that fired.
  if (type === "SAFETY_CHECKED") {
    return note.split(", ").map(ruleLabel).join("; ");
  }
  if (type === "TRIAGE_FAILED" || type === "TRIAGE_COMPLETED") {
    return labelOf(REVIEW_REASON_LABELS, note);
  }

  return note;
}

function HistoryEntry({ activity }: { activity: Activity }) {
  const { type, byUser, fromStatus, toStatus, note, createdAt } = activity;

  return (
    <li className="space-y-1">
      <p className="font-medium">{activityLabel(type)}</p>
      <p className="text-sm text-slate-600">
        {formatDateTime(createdAt)} · {byUser ? "By a person" : "Automatic"}
      </p>
      {toStatus && (
        <p className="text-sm">
          Status: {fromStatus && `${labelOf(STATUS_LABELS, fromStatus)} to `}
          {labelOf(STATUS_LABELS, toStatus)}
        </p>
      )}
      {note && (
        <p className="break-words text-sm">{noteText(activity, note)}</p>
      )}
    </li>
  );
}

/** The reasons after which the backend tries again by itself. */
const TRIED_AGAIN: Partial<Record<ReviewReason, string>> = {
  AI_NOT_CONFIGURED:
    "It is tried again once AI is set up. If you cannot wait, assess the request yourself.",
  AI_UNAVAILABLE:
    "It is tried again every hour for about a day. If there is still no suggestion after that, assess the request yourself.",
};

/** Says when a person has to assess the request, or that the AI still does. */
function AssessmentState({
  request: { status, reviewReason, triage },
}: {
  request: ManagedRequestFieldsFragment;
}) {
  if (reviewReason) {
    return (
      <section
        aria-label="Needs review"
        className="space-y-2 rounded-lg border-2 border-amber-600 bg-amber-50 p-4"
      >
        <h2 className="font-semibold">Needs review</h2>
        <p>
          {labelOf(REVIEW_REASON_LABELS, reviewReason)}.{" "}
          {triage
            ? "Treat the AI suggestion below with care."
            : "There is no AI suggestion."}
        </p>
        <p>
          {TRIED_AGAIN[reviewReason] ?? "Please assess this request yourself."}
        </p>
      </section>
    );
  }

  // An emergency is raised before the AI has looked at it.
  const isRunning =
    status === "SUBMITTED" ||
    status === "TRIAGING" ||
    (status === "EMERGENCY" && !triage);

  return (
    isRunning && (
      <p>The AI assessment is still running. Reload the page to see it.</p>
    )
  );
}

/** The AI's questions are not put to the tenant yet, and never in an emergency. */
function questionNote(status: RequestStatus): string {
  if (status === "EMERGENCY") {
    return "Nobody asks the tenant these. Ask them yourself when you call.";
  }

  return status === "NEEDS_INFORMATION"
    ? "Chosen, but not asked yet: the tenant has not seen them."
    : "The tenant has not been asked these.";
}

/** What the AI said, apart from the status and urgency that count. */
function AiSuggestion({
  request: { status, triage, safetyRules },
}: {
  request: ManagedRequestFieldsFragment;
}) {
  if (!triage) return null;

  return (
    <Card aria-label="AI suggestion" className="border-dashed border-slate-400">
      <h2 className="font-semibold">AI suggestion</h2>
      <p className="text-sm text-slate-600">
        Made by AI on {formatDateTime(triage.createdAt)}. It can be wrong: the
        status and urgency at the top of this page are the ones that count.
      </p>
      {safetyRules.length > 0 && triage.urgency !== "EMERGENCY" && (
        <p className="font-semibold text-red-800">
          A safety rule fired, so this request stays an emergency.
        </p>
      )}
      <dl className="grid grid-cols-2 gap-1">
        <dt>Suggested category</dt>
        <dd>{labelOf(CATEGORY_LABELS, triage.category)}</dd>
        <dt>Suggested urgency</dt>
        <dd>{labelOf(URGENCY_LABELS, triage.urgency)}</dd>
        <dt>Confidence</dt>
        <dd>{labelOf(CONFIDENCE_LABELS, triage.confidence)}</dd>
      </dl>
      <h3 className="text-sm font-medium">Suspected cause</h3>
      <p className="whitespace-pre-wrap break-words">{triage.suspectedCause}</p>
      <h3 className="text-sm font-medium">Safety concerns</h3>
      {triage.safetyConcerns.length === 0 ? (
        <p>None named.</p>
      ) : (
        <ul className="list-disc break-words pl-5">
          {triage.safetyConcerns.map((concern) => (
            <li key={concern}>{concern}</li>
          ))}
        </ul>
      )}
      <h3 className="text-sm font-medium">Dangers the AI saw</h3>
      <p>
        {triage.hazards
          .map((hazard) => labelOf(HAZARD_LABELS, hazard))
          .join(", ") || "None."}
      </p>
      <h3 className="text-sm font-medium">Questions for the tenant</h3>
      {triage.questions.length === 0 ? (
        <p>None chosen.</p>
      ) : (
        <>
          <p className="text-sm text-slate-600">{questionNote(status)}</p>
          <ul className="list-disc break-words pl-5">
            {triage.questions.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function Request({ request }: { request: ManagedRequestFieldsFragment }) {
  const { unit, urgency, category, hazards, safetyRules } = request;

  return (
    <>
      <dl className="grid grid-cols-2 gap-1">
        <dt>Status</dt>
        <dd className="font-semibold">
          {labelOf(STATUS_LABELS, request.status)}
        </dd>
        <dt>Urgency</dt>
        <dd>{urgency ? labelOf(URGENCY_LABELS, urgency) : "Not assessed"}</dd>
        <dt>Category</dt>
        <dd>
          {category ? labelOf(CATEGORY_LABELS, category) : "Not assessed"}
        </dd>
        <dt>Submitted</dt>
        <dd>{formatDateTime(request.createdAt)}</dd>
        <dt>Last change</dt>
        <dd>{formatDateTime(request.updatedAt)}</dd>
      </dl>

      {(safetyRules.length > 0 || hazards.length > 0) && (
        <section
          aria-label="Safety"
          className="space-y-2 rounded-lg border-2 border-red-700 bg-red-50 p-4 text-red-900"
        >
          {hazards.length > 0 && (
            <>
              <h2 className="font-semibold">Dangers</h2>
              <p>{hazards.map((hazard) => HAZARD_LABELS[hazard]).join(", ")}</p>
            </>
          )}
          {safetyRules.length > 0 && (
            <>
              <h2 className="font-semibold">Safety rules that fired</h2>
              <ul className="list-disc pl-5">
                {safetyRules.map((rule) => (
                  <li key={rule}>{ruleLabel(rule)}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      <AssessmentState request={request} />

      <Section title="Description">
        <p className="whitespace-pre-wrap break-words">{request.description}</p>
      </Section>
      <AiSuggestion request={request} />
      <Section title="Home and contact">
        <p>
          {unit.label}, {unit.propertyName}, {unit.propertyAddress}
        </p>
        <p className="break-words">{request.contactName}</p>
        <p>{request.contactPhone}</p>
        {request.contactEmail && (
          <p className="break-all">{request.contactEmail}</p>
        )}
      </Section>
      <Section title="Access">
        <p>
          {request.permissionToEnter
            ? "Entry is allowed when the tenant is not there."
            : "Entry is not allowed when the tenant is not there."}
        </p>
        <p className="whitespace-pre-wrap break-words">
          {request.accessInstructions ?? "No instructions given."}
        </p>
      </Section>
      <Section title="Availability">
        {request.visitWindows.length === 0 ? (
          <p>No visit times given.</p>
        ) : (
          <ul>
            {request.visitWindows.map(({ startsAt, endsAt }) => (
              <li key={`${startsAt} ${endsAt}`}>
                {formatDateTime(startsAt)} to {formatDateTime(endsAt)}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="History">
        <ol aria-label="History" className="space-y-3">
          {request.activities.map((activity) => (
            <HistoryEntry key={activity.id} activity={activity} />
          ))}
        </ol>
      </Section>
    </>
  );
}

export function ManagedRequestDetail({ id }: { id: string }) {
  const { data, error, refetch } = useManagedRequest(id);
  // The list's filters and page travel along, for the way back.
  const listHref = listUrl(parseFilters(useSearchParams()));
  // The API's words for a mistyped address are technical.
  const message = error?.message.includes("uuid is expected")
    ? "This address does not lead to a request."
    : error?.message;

  return (
    <>
      <Link href={listHref} className="underline">
        Back to all requests
      </Link>
      <h1 className="text-2xl font-semibold">Maintenance request</h1>
      <LoadFailed message={message} onRetry={() => void refetch()} />
      <p role="status">{!data && !error && "Loading…"}</p>
      {data && <Request request={data.managedMaintenanceRequest} />}
    </>
  );
}
