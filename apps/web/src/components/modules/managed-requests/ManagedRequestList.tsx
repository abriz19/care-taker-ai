"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import type { ManagedMaintenanceRequestsQuery } from "@abriz/types";

import { Checkbox } from "~/components/ui/Checkbox";
import { Field } from "~/components/ui/Field";
import { Select } from "~/components/ui/Select";
import { filterQuery, listUrl, parseFilters, type Filters } from "./filters";
import {
  CATEGORY_LABELS,
  formatDateTime,
  labelOf,
  REVIEW_REASON_LABELS,
  STATUS_LABELS,
  URGENCY_LABELS,
} from "./labels";
import { LoadFailed } from "./LoadFailed";
import { useManagedRequests } from "./use-managed-requests";

type Item =
  ManagedMaintenanceRequestsQuery["managedMaintenanceRequests"]["items"][number];

const isEmergencyItem = ({ status, urgency }: Item) =>
  status === "EMERGENCY" || urgency === "EMERGENCY";

const PAGE_SIZE = 25;

function Filter({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Record<string, string>;
  value: string | null;
  onChange: (value: string) => void;
}) {
  return (
    <div className="min-w-40 flex-1">
      <Field label={label}>
        <Select
          value={value ?? ""}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">All</option>
          {Object.entries(options).map(([option, text]) => (
            <option key={option} value={option}>
              {text}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}

export function ManagedRequestList() {
  const router = useRouter();
  const filters = parseFilters(useSearchParams());
  const { data, error, refetch } = useManagedRequests(filters);
  const page = data?.managedMaintenanceRequests;
  const pageCount = page
    ? Math.max(1, Math.ceil(page.totalCount / PAGE_SIZE))
    : 1;

  // The emergencies that were there when this view was first shown.
  const view = listUrl(filters);
  const [known, setKnown] = useState<{ view: string; ids: string[] }>();
  if (page && known?.view !== view) {
    setKnown({
      view,
      ids: page.items.filter(isEmergencyItem).map((i) => i.id),
    });
  }
  const newEmergencies =
    page && known?.view === view
      ? page.items.filter(
          (item) => isEmergencyItem(item) && !known.ids.includes(item.id),
        )
      : [];

  // A new filter starts at the first page.
  const filterBy = (name: keyof Filters, value: string) => {
    const params = new URLSearchParams(filterQuery(filters));
    params.set(name, value);
    params.delete("page");
    router.replace(listUrl(parseFilters(params)));
  };

  return (
    <>
      {/* Always there, so that an emergency that comes in is announced. */}
      <div aria-live="assertive">
        {newEmergencies.length > 0 && (
          <div className="space-y-1 rounded-lg border-2 border-red-700 bg-red-50 p-4 text-red-900">
            <p className="font-semibold">Emergency, new in this list</p>
            <ul>
              {newEmergencies.map(({ id, description }) => (
                <li key={id}>
                  <Link
                    href={`/manage/${id}${filterQuery(filters)}`}
                    className="line-clamp-2 break-words underline"
                  >
                    {description}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <h1 className="text-2xl font-semibold">Maintenance requests</h1>
      <div className="flex flex-wrap gap-3">
        <Filter
          label="Status"
          options={STATUS_LABELS}
          value={filters.status}
          onChange={(value) => filterBy("status", value)}
        />
        <Filter
          label="Urgency"
          options={URGENCY_LABELS}
          value={filters.urgency}
          onChange={(value) => filterBy("urgency", value)}
        />
        <div className="w-full">
          <Field label="Needs review, or waiting for the tenant's answers">
            <Checkbox
              checked={filters.needsReview}
              onChange={(event) =>
                filterBy("needsReview", event.target.checked ? "true" : "")
              }
            />
          </Field>
        </div>
      </div>

      <LoadFailed message={error?.message} onRetry={() => void refetch()} />
      <p role="status">
        {page
          ? `${page.totalCount} ${page.totalCount === 1 ? "request" : "requests"}`
          : !error && "Loading…"}
      </p>
      {page && (
        <>
          {page.totalCount === 0 && (
            <p>
              {filters.status || filters.urgency || filters.needsReview
                ? "No request matches these filters."
                : "No requests yet."}
            </p>
          )}
          <ul aria-label="Requests" className="space-y-3">
            {page.items.map((request) => {
              const isEmergency = isEmergencyItem(request);

              return (
                <li key={request.id}>
                  <Link
                    href={`/manage/${request.id}${filterQuery(filters)}`}
                    className={
                      isEmergency
                        ? "block space-y-1 rounded-lg border-2 border-red-700 bg-red-50 p-4"
                        : "block space-y-1 rounded-lg border border-slate-200 bg-white p-4 hover:border-slate-400"
                    }
                  >
                    <span
                      className={
                        isEmergency
                          ? "block font-semibold text-red-800"
                          : "block font-semibold"
                      }
                    >
                      {labelOf(STATUS_LABELS, request.status)} ·{" "}
                      {request.urgency
                        ? `Urgency: ${labelOf(URGENCY_LABELS, request.urgency)}`
                        : "Urgency not assessed"}
                    </span>
                    {request.reviewReason && (
                      <span className="block text-sm font-semibold text-amber-800">
                        Needs review:{" "}
                        {labelOf(REVIEW_REASON_LABELS, request.reviewReason)}
                      </span>
                    )}
                    <span className="line-clamp-2 break-words">
                      {request.description}
                    </span>
                    <span className="block break-words text-sm text-slate-600">
                      {request.unit.label}, {request.unit.propertyName}
                      {request.category &&
                        ` · ${labelOf(CATEGORY_LABELS, request.category)}`}{" "}
                      · {formatDateTime(request.createdAt)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {(pageCount > 1 || filters.page > 1) && (
            <nav aria-label="Pages" className="flex items-center gap-4">
              {filters.page > 1 && (
                <Link
                  className="underline"
                  href={listUrl({
                    ...filters,
                    page: Math.min(filters.page - 1, pageCount),
                  })}
                >
                  Previous page
                </Link>
              )}
              <span>
                Page {filters.page} of {pageCount}
              </span>
              {filters.page < pageCount && (
                <Link
                  className="underline"
                  href={listUrl({ ...filters, page: filters.page + 1 })}
                >
                  Next page
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </>
  );
}
