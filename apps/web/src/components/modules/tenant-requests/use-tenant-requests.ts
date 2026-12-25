import { useEffect } from "react";
import { skipToken, useMutation, useQuery } from "@tanstack/react-query";

import { ApiError } from "@abriz/shared";
import {
  MyMaintenanceRequestDocument,
  MyMaintenanceRequestsDocument,
  MyMaintenanceRequestStatusDocument,
  MyUnitsDocument,
  SubmitMaintenanceRequestDocument,
  type TenantRequestFieldsFragment,
} from "@abriz/types";

import { apiClient } from "~/libs/api/client";
import { getFirebaseAuth } from "~/libs/firebase";
import type { Submission } from "./form-data";

const STATUS_INTERVAL = 30_000;
const GIVE_UP_AFTER = 30_000;

export type SentSubmission = Submission & {
  /** What the form held when it was sent, as text, to see later changes. */
  content: string;
};

export interface SubmitAnswer {
  request: TenantRequestFieldsFragment;
  content: string;
  visitsHeldBack: boolean;
  /** It came after the form had already given up waiting. */
  isLate: boolean;
}

const currentUid = () => getFirebaseAuth()?.currentUser?.uid;

/**
 * Sends a request and gives up waiting after a while, with the error of a
 * network failure. The request itself goes on: `onAnswer` gets its answer also
 * then, and also when the form is gone, but never for another person.
 */
export function useSubmitRequest({
  onAnswer,
  onError,
}: {
  onAnswer: (answer: SubmitAnswer) => void;
  onError: (error: Error, submission: SentSubmission) => void;
}) {
  return useMutation({
    mutationFn: async ({ input, visitsHeldBack, content }: SentSubmission) => {
      const sender = currentUid();
      let isLate = false;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const answered = apiClient
        .request(SubmitMaintenanceRequestDocument, { input })
        .then(({ submitMaintenanceRequest: request }) => {
          if (currentUid() === sender) {
            onAnswer({ request, content, visitsHeldBack, isLate });
          }
        });
      const givenUp = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          isLate = true;
          reject(new ApiError("network", "The server did not answer in time."));
        }, GIVE_UP_AFTER);
      });

      try {
        await Promise.race([answered, givenUp]);
      } finally {
        clearTimeout(timer);
      }
    },
    // Offline, fail at once: a paused submit would show nothing at all.
    networkMode: "always",
    onError,
  });
}

// networkMode "always" everywhere: offline, fail with a message instead of
// waiting without one.

export const useMyUnits = () =>
  useQuery({
    queryKey: ["my-units"],
    queryFn: () => apiClient.request(MyUnitsDocument, {}),
    networkMode: "always",
  });

export const useMyRequests = () =>
  useQuery({
    queryKey: ["my-requests"],
    queryFn: () => apiClient.request(MyMaintenanceRequestsDocument, {}),
    networkMode: "always",
  });

/** One request, whose status is asked for again while the page is visible. */
export function useMyRequest(id: string) {
  const detail = useQuery({
    queryKey: ["my-request", id],
    queryFn: () => apiClient.request(MyMaintenanceRequestDocument, { id }),
    networkMode: "always",
  });
  const request = detail.data?.myMaintenanceRequest;

  // Nothing follows READY_FOR_DISPATCH.
  const poll = useQuery({
    queryKey: ["my-request-status", id],
    queryFn:
      request && request.status !== "READY_FOR_DISPATCH"
        ? () => apiClient.request(MyMaintenanceRequestStatusDocument, { id })
        : skipToken,
    refetchInterval: STATUS_INTERVAL,
    refetchIntervalInBackground: false,
    networkMode: "always",
  });
  const polled = poll.data?.myMaintenanceRequest;
  const newer =
    request && polled && polled.updatedAt > request.updatedAt
      ? polled
      : undefined;

  // The guidance belongs to the status, so a change loads the request again,
  // and so does each later check for as long as that load has not succeeded.
  const changedAt = newer?.updatedAt;
  const checkedAt = poll.dataUpdatedAt;
  const { refetch } = detail;
  useEffect(() => {
    if (changedAt) void refetch();
  }, [changedAt, checkedAt, refetch]);

  return {
    ...detail,
    request,
    status: newer?.status ?? request?.status,
    isStatusStale: poll.isError,
  };
}
