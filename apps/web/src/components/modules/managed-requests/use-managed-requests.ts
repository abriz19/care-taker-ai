import { useQuery } from "@tanstack/react-query";

import {
  ManagedMaintenanceRequestDocument,
  ManagedMaintenanceRequestsDocument,
} from "@abriz/types";

import { apiClient } from "~/libs/api/client";
import type { Filters } from "./filters";

// Never taken from the cache without asking again: a new emergency must show.
// networkMode "always": offline, fail with a message instead of waiting.

export const useManagedRequests = ({
  status,
  urgency,
  needsReview,
  page,
}: Filters) =>
  useQuery({
    queryKey: ["managed-requests", status, urgency, needsReview, page],
    queryFn: () =>
      apiClient.request(ManagedMaintenanceRequestsDocument, {
        // Unticked means all requests, not those that need no review.
        filter: { status, urgency, ...(needsReview && { needsReview }) },
        page,
      }),
    staleTime: 0,
    networkMode: "always",
  });

export const useManagedRequest = (id: string) =>
  useQuery({
    queryKey: ["managed-request", id],
    queryFn: () => apiClient.request(ManagedMaintenanceRequestDocument, { id }),
    staleTime: 0,
    networkMode: "always",
  });
