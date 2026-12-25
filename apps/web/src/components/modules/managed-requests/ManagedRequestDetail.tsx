"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import type { ManagedRequestFieldsFragment } from "@abriz/types";

import { Card } from "~/components/ui/Card";
import { listUrl, parseFilters } from "./filters";
import {
  activityLabel,
  CATEGORY_LABELS,
  formatDateTime,
  HAZARD_LABELS,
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
          Status: {fromStatus && `${STATUS_LABELS[fromStatus]} to `}
          {STATUS_LABELS[toStatus]}
        </p>
      )}
      {note && (
        <p className="break-words text-sm">
          {/* The note of a safety check lists the rules that fired. */}
          {type === "SAFETY_CHECKED"
            ? note.split(", ").map(ruleLabel).join("; ")
            : note}
        </p>
      )}
    </li>
  );
}

function Request({ request }: { request: ManagedRequestFieldsFragment }) {
  const { unit, urgency, category, hazards, safetyRules } = request;

  return (
    <>
      <dl className="grid grid-cols-2 gap-1">
        <dt>Status</dt>
        <dd className="font-semibold">{STATUS_LABELS[request.status]}</dd>
        <dt>Urgency</dt>
        <dd>{urgency ? URGENCY_LABELS[urgency] : "Not assessed"}</dd>
        <dt>Category</dt>
        <dd>{category ? CATEGORY_LABELS[category] : "Not assessed"}</dd>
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

      <Section title="Description">
        <p className="whitespace-pre-wrap break-words">{request.description}</p>
      </Section>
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

  return (
    <>
      <Link href={listHref} className="underline">
        Back to all requests
      </Link>
      <h1 className="text-2xl font-semibold">Maintenance request</h1>
      <LoadFailed message={error?.message} onRetry={() => void refetch()} />
      <p role="status">{!data && !error && "Loading…"}</p>
      {data && <Request request={data.managedMaintenanceRequest} />}
    </>
  );
}
