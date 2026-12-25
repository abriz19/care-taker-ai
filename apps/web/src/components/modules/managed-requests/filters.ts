import type { RequestStatus, Urgency } from "@abriz/types";

import { STATUS_LABELS, URGENCY_LABELS } from "./labels";

export interface Filters {
  status: RequestStatus | null;
  urgency: Urgency | null;
  needsReview: boolean;
  page: number;
}

const oneOf = <Value extends string>(
  labels: Record<Value, string>,
  value: string | null,
): Value | null =>
  value !== null && Object.hasOwn(labels, value) ? (value as Value) : null;

/** Anything else in the URL is ignored. */
export function parseFilters(params: {
  get: (name: string) => string | null;
}): Filters {
  const page = params.get("page") ?? "";

  return {
    status: oneOf(STATUS_LABELS, params.get("status")),
    urgency: oneOf(URGENCY_LABELS, params.get("urgency")),
    needsReview: params.get("needsReview") === "true",
    page: /^[1-9]\d{0,5}$/.test(page) ? Number(page) : 1,
  };
}

/** "?status=…" for the filters and page that are set, else nothing. */
export function filterQuery(filters: Filters): string {
  const { status, urgency, needsReview, page } = filters;
  const query = new URLSearchParams({
    ...(status && { status }),
    ...(urgency && { urgency }),
    ...(needsReview && { needsReview: "true" }),
    ...(page > 1 && { page: String(page) }),
  }).toString();

  return query && `?${query}`;
}

export const listUrl = (filters: Filters) => `/manage${filterQuery(filters)}`;
