import { randomUUID } from "node:crypto";
import { ScheduledTaskType } from "@prisma/client";

/** With the activity in it, a request that becomes an emergency again gets a new email. */
export const emergencyKey = (requestId: string, activityId: string): string =>
  `emergency:${requestId}:${activityId}`;

/**
 * The email that a request became an emergency: the id for the activity that
 * says so, and the task. Both for nested creates in the transaction of the change.
 */
export function emergencyTask(requestId: string) {
  const activityId = randomUUID();

  return {
    activityId,
    task: {
      type: ScheduledTaskType.NOTIFY_EMERGENCY,
      dedupeKey: emergencyKey(requestId, activityId),
    },
  };
}
