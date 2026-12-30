import { useEffect } from "react";
import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { ApiError, toApiError } from "@abriz/shared";
import {
  AnswerClarificationsDocument,
  MyMaintenanceRequestDocument,
  MyMaintenanceRequestsDocument,
  MyMaintenanceRequestStatusDocument,
  MyUnitsDocument,
  SubmitMaintenanceRequestDocument,
  type ClarificationAnswerInput,
  type MyMaintenanceRequestQuery,
  type TenantRequestFieldsFragment,
} from "@abriz/types";

import { apiClient } from "~/libs/api/client";
import { getFirebaseAuth } from "~/libs/firebase";
import type { Submission } from "./form-data";

const STATUS_INTERVAL = 30_000;
// The links to photos end after 10 minutes.
const PHOTO_LINK_INTERVAL = 5 * 60_000;
const GIVE_UP_AFTER = 30_000;

export type SentSubmission = Submission & {
  /** What the form held when it was sent, as text, to see later changes. */
  content: string;
  /** The keys of the photos that were chosen, sent or not. */
  chosenPhotos: number[];
};

export interface SubmitAnswer {
  request: TenantRequestFieldsFragment;
  content: string;
  chosenPhotos: number[];
  visitsHeldBack: boolean;
  photoUploadIds: string[];
  /** Chosen photos that the request does not have, whoever left them out. */
  missingPhotos: number;
  /** It came after the form had already given up waiting. */
  isLate: boolean;
}

/** What tells whether a form still holds what a send held. */
export type SentForm = Pick<SubmitAnswer, "content" | "chosenPhotos">;

const currentUid = () => getFirebaseAuth()?.currentUser?.uid;

/**
 * Sends and gives up waiting after a while, with the error of a network failure.
 * The sending itself goes on: `onAnswer` gets its answer also then, and also
 * when the screen is gone, but never for another person.
 */
async function sendAndGiveUp<Result>(
  send: () => Promise<Result>,
  onAnswer: (result: Result, isLate: boolean) => void | Promise<void>,
): Promise<void> {
  const sender = currentUid();
  let isLate = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const answered = send().then(async (result) => {
    if (currentUid() === sender) await onAnswer(result, isLate);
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
}

export function useSubmitRequest({
  onAnswer,
  onError,
}: {
  onAnswer: (answer: SubmitAnswer) => void;
  onError: (error: Error, submission: SentSubmission) => void;
}) {
  return useMutation({
    mutationFn: ({
      input,
      visitsHeldBack,
      content,
      chosenPhotos,
    }: SentSubmission) =>
      sendAndGiveUp(
        () => apiClient.request(SubmitMaintenanceRequestDocument, { input }),
        ({ submitMaintenanceRequest: request }, isLate) =>
          onAnswer({
            request,
            content,
            chosenPhotos,
            visitsHeldBack,
            photoUploadIds: input.photoUploadIds,
            missingPhotos: Math.max(
              0,
              chosenPhotos.length - request.photos.length,
            ),
            isLate,
          }),
      ),
    // Offline, fail at once: a paused submit would show nothing at all.
    networkMode: "always",
    onError,
  });
}

export function useAnswerClarifications(
  requestId: string,
  {
    onAnswer,
    onError,
  }: {
    onAnswer: (
      request: TenantRequestFieldsFragment,
      answers: ClarificationAnswerInput[],
    ) => void;
    onError: (error: Error, answers: ClarificationAnswerInput[]) => void;
  },
) {
  const queryClient = useQueryClient();

  const keep = async (request: TenantRequestFieldsFragment) => {
    const queryKey = ["my-request", requestId];
    // A load that is under way can hold what was there before the answers.
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<MyMaintenanceRequestQuery>(queryKey, (current) =>
      // A late answer must not undo what a newer one brought.
      current && current.myMaintenanceRequest.updatedAt > request.updatedAt
        ? current
        : { myMaintenanceRequest: request },
    );
    void queryClient.invalidateQueries({ queryKey: ["my-requests"] });
  };

  return useMutation({
    mutationFn: (answers: ClarificationAnswerInput[]) =>
      sendAndGiveUp(
        () =>
          apiClient.request(AnswerClarificationsDocument, {
            input: { requestId, answers },
          }),
        async ({ answerClarifications: request }) => {
          await keep(request);
          onAnswer(request, answers);
        },
      ),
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

/** Asked again while the page is visible, so that an emergency shows. */
export const useMyRequests = () =>
  useQuery({
    queryKey: ["my-requests"],
    queryFn: () => apiClient.request(MyMaintenanceRequestsDocument, {}),
    staleTime: 0,
    refetchInterval: STATUS_INTERVAL,
    refetchIntervalInBackground: false,
    networkMode: "always",
  });

/** One request, whose status is asked for again while the page is visible. */
export function useMyRequest(id: string) {
  const detail = useQuery({
    queryKey: ["my-request", id],
    queryFn: () => apiClient.request(MyMaintenanceRequestDocument, { id }),
    refetchInterval: (query) =>
      query.state.data?.myMaintenanceRequest.photos.length
        ? PHOTO_LINK_INTERVAL
        : false,
    refetchIntervalInBackground: false,
    networkMode: "always",
  });
  const request = detail.data?.myMaintenanceRequest;

  // Every status: a late danger or a manager can still raise a decided request.
  const poll = useQuery({
    queryKey: ["my-request-status", id],
    queryFn: request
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
    // A refused sign-in has its own notice, and trying again does not help.
    isStatusStale:
      poll.isError && toApiError(poll.error).kind !== "unauthorized",
  };
}
