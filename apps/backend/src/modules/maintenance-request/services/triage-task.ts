import { ScheduledTaskType } from "@prisma/client";

/** Unique, so a request has one task per round. `TriageQueue` builds the same key in SQL. */
export const triageKey = (requestId: string, round: number): string =>
  `triage:${requestId}:${round}`;

/** For a nested create, in the transaction that starts the round. */
export const triageTask = (requestId: string, round: number) => ({
  type: ScheduledTaskType.TRIAGE_REQUEST,
  dedupeKey: triageKey(requestId, round),
});
