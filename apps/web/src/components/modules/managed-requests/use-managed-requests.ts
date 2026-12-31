import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import {
  ManagedMaintenanceRequestDocument,
  ManagedMaintenanceRequestsDocument,
  ReviewMaintenanceRequestDocument,
  type ManagedMaintenanceRequestQuery,
  type ManagedRequestFieldsFragment,
  type ReviewMaintenanceRequestInput,
} from "@abriz/types";

import { apiClient } from "~/libs/api/client";
import { getFirebaseAuth } from "~/libs/firebase";
import { listUrl, type Filters } from "./filters";

/** A late emergency must show without a reload. Not while the page is hidden. */
const CHECK_INTERVAL = 30_000;

const currentUid = () => getFirebaseAuth()?.currentUser?.uid;

/** Emergencies by the manager's own decision, which are no news to them. */
export const ownEmergencies = new Set<string>();

// Never taken from the cache without asking again: a new emergency must show.
// networkMode "always": offline, fail with a message instead of waiting.

const loadPage = ({ status, urgency, needsReview, page }: Filters) =>
  apiClient.request(ManagedMaintenanceRequestsDocument, {
    // Unticked means all requests, not those that need no review.
    filter: { status, urgency, ...(needsReview && { needsReview }) },
    page,
  });

export const useManagedRequests = (filters: Filters) =>
  useQuery({
    queryKey: [
      "managed-requests",
      filters.status,
      filters.urgency,
      filters.needsReview,
      filters.page,
    ],
    queryFn: () => loadPage(filters),
    staleTime: 0,
    refetchInterval: CHECK_INTERVAL,
    refetchIntervalInBackground: false,
    networkMode: "always",
  });

/**
 * Other pages of this view as they were when it was first shown, to know what
 * only moves over from there. Never asked again: a later answer would also hold
 * what has come in since.
 */
export const useNeighbourPages = (filters: Filters, pages: number[]) =>
  useQueries({
    queries: pages.map((page) => ({
      queryKey: ["managed-neighbours", listUrl(filters), page],
      queryFn: () => loadPage({ ...filters, page }),
      staleTime: Infinity,
      gcTime: 0,
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      networkMode: "always" as const,
    })),
  });

export const useManagedRequest = (id: string) =>
  useQuery({
    queryKey: ["managed-request", id],
    queryFn: () => apiClient.request(ManagedMaintenanceRequestDocument, { id }),
    staleTime: 0,
    refetchInterval: CHECK_INTERVAL,
    refetchIntervalInBackground: false,
    networkMode: "always",
  });

export function useReviewRequest({
  onSaved,
  onError,
}: {
  onSaved: (saved: ManagedRequestFieldsFragment) => void;
  onError: (error: Error) => void;
}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: ReviewMaintenanceRequestInput) =>
      apiClient.request(ReviewMaintenanceRequestDocument, { input }),
    networkMode: "always",
    onMutate: () => ({ sender: currentUid() }),
    onSuccess: async ({ reviewMaintenanceRequest: saved }, _input, context) => {
      // Signing out empties the cache, and nothing of this must go back in.
      if (currentUid() !== context.sender) return;
      if (saved.status === "EMERGENCY") ownEmergencies.add(saved.id);
      else ownEmergencies.delete(saved.id);
      const queryKey = ["managed-request", saved.id];
      // A load that is under way can hold what was there before the decision.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<ManagedMaintenanceRequestQuery>(
        queryKey,
        (current) =>
          // Nor must a late answer undo what a later load has brought.
          current &&
          current.managedMaintenanceRequest.updatedAt > saved.updatedAt
            ? current
            : { managedMaintenanceRequest: saved },
      );
      void queryClient.invalidateQueries({ queryKey: ["managed-requests"] });
      onSaved(saved);
    },
    // Somebody else decided, or the tenant answered meanwhile: load it again.
    onError: (error, { requestId }) => {
      void queryClient.invalidateQueries({
        queryKey: ["managed-request", requestId],
      });
      void queryClient.invalidateQueries({ queryKey: ["managed-requests"] });
      onError(error);
    },
  });
}
