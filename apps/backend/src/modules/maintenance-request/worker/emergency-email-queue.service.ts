import { Injectable } from "@nestjs/common";
import { ActivityType, Prisma, RequestStatus } from "@prisma/client";

import type { MailFailure } from "@infrastructure/mail";
import { PrismaService } from "@infrastructure/prisma";
import type { Emergency } from "../domain";
import { emergencyKey } from "../services/emergency-task";
import { after, lockRequest } from "../services/request-row";

const QUICK_RETRY_SECONDS = [30, 120, 600];
const HOUR_SECONDS = 3_600;
const END_SECONDS = 24 * HOUR_SECONDS;
/** More than fit into a day, so only a process that dies of every attempt gets here. */
export const LAST_ATTEMPT = QUICK_RETRY_SECONDS.length + 25;

/**
 * For one tenant and home in 24 hours, so that nobody can use up what the
 * mailbox may send in a day. Several sends at once can go a few over it.
 */
const EMAIL_LIMIT = 10;

/** Longer than the longest send and both transactions together. */
export const LOCK_SECONDS = 60;

/** For `scheduled_tasks t`. */
const IS_DUE = Prisma.sql`t.type = 'NOTIFY_EMERGENCY'
  AND t.completed_at IS NULL
  AND (t.attempts = 0 OR t.run_at <= now())
  AND (t.locked_until IS NULL OR t.locked_until <= now())`;

/** The notes of a failed email. The web app has words for each. */
export type EmailFailure =
  MailFailure | "NO_ADDRESS" | "LIMIT_REACHED" | "GAVE_UP";

/** After these, no attempt follows. */
const FINAL_FAILURES: EmailFailure[] = ["LIMIT_REACHED", "GAVE_UP"];

/** Only a person can change these, so quick attempts would be wasted. */
const HOURLY_FAILURES: EmailFailure[] = ["NOT_CONFIGURED", "NO_ADDRESS"];

/** No two claims of a task share an attempt number. */
export interface EmailClaim {
  taskId: string;
  requestId: string;
  attempt: number;
  /** The manager's address, if their account has one. */
  to: string | null;
  /** Nothing is sent any more for this tenant and home for now. */
  isLimitReached: boolean;
  emergency: Emergency;
}

/** A claim before the emails of its tenant and home are counted. */
interface Claimed extends Omit<EmailClaim, "isLimitReached" | "emergency"> {
  tenantUserId: string;
  unitId: string;
  emergency: Omit<Emergency, "isLastForNow">;
}

/**
 * The activity that made the request an emergency, or null when this task is no
 * longer about its present state: the request was lowered, or raised again by
 * somebody, which has a task of its own or needs none.
 */
async function findRaise(
  tx: Prisma.TransactionClient,
  requestId: string,
  dedupeKey: string,
): Promise<{ createdAt: Date } | null> {
  const raise = await tx.activityLog.findFirst({
    where: {
      requestId,
      toStatus: RequestStatus.EMERGENCY,
      request: { status: RequestStatus.EMERGENCY },
    },
    select: { id: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });

  return raise && emergencyKey(requestId, raise.id) === dedupeKey
    ? raise
    : null;
}

/**
 * The emails about emergencies in PostgreSQL, next to `TriageQueue` and with
 * the same rules: times are written and compared by the database clock, and a
 * first attempt is always due.
 *
 * Nothing here changes the request itself. A new `updatedAt` would be a
 * conflict for the manager who is deciding on it.
 */
@Injectable()
export class EmergencyEmailQueue {
  constructor(private readonly prismaService: PrismaService) {}

  /**
   * The next email that is due and not held by a running claim, or null.
   *
   * Hourly attempts come last. Before that, an email waits longer the more
   * emergencies its tenant raised in the 24 hours before it, so that nobody
   * can hold up the others.
   *
   * `turns` reads the tasks once, and nothing when none is due. It takes the
   * open ones, however old they are, and those completed in two days, which is
   * enough to count a day back from every retry. Both have the index on
   * `completed_at`, which those created in two days would not. MATERIALIZED
   * keeps it to one run: a count per task takes far too long when one tenant
   * has thousands.
   *
   * It only sets the order. The last part checks IS_DUE again, because FOR
   * UPDATE repeats only its own conditions on the newest version of a row.
   * Without them, two workers could claim the same task.
   */
  async claim(): Promise<EmailClaim | null> {
    for (;;) {
      const claimed = await this.claimOne();
      if (!claimed) return null;
      if (claimed !== "OUTDATED") return this.checkLimit(claimed);
    }
  }

  /**
   * Only after the claim is committed: two claims at the same moment do not see
   * each other before, and the 10th email could go out without saying that it is
   * the last. When this fails, nothing is sent, and the task is due again as
   * after a process that died.
   */
  private async checkLimit(claimed: Claimed): Promise<EmailClaim> {
    const { sent, running } = claimed.to
      ? await countEmails(this.prismaService, claimed)
      : { sent: 0, running: 0 };

    return {
      ...claimed,
      isLimitReached: sent >= EMAIL_LIMIT,
      emergency: {
        ...claimed.emergency,
        isLastForNow: sent + running >= EMAIL_LIMIT - 1,
      },
    };
  }

  private claimOne(): Promise<Claimed | "OUTDATED" | null> {
    return this.prismaService.$transaction(async (tx) => {
      const [task] = await tx.$queryRaw<
        {
          id: string;
          requestId: string;
          dedupeKey: string;
          attempts: number;
        }[]
      >`
        WITH turns AS MATERIALIZED (
          SELECT t.id AS task_id, count(*) OVER (
            PARTITION BY r.tenant_user_id ORDER BY t.created_at
            RANGE BETWEEN interval '24 hours' PRECEDING AND CURRENT ROW
          ) AS raised
          FROM scheduled_tasks t
          JOIN maintenance_requests r ON r.id = t.request_id
          WHERE t.type = 'NOTIFY_EMERGENCY'
            AND (t.completed_at IS NULL OR t.completed_at >= now() - interval '48 hours')
            AND EXISTS (SELECT 1 FROM scheduled_tasks t WHERE ${IS_DUE})
        )
        UPDATE scheduled_tasks
        SET attempts = attempts + 1,
            locked_until = now() + ${LOCK_SECONDS}::int * interval '1 second',
            -- Already now, so that the attempts keep their distance when the process dies of them.
            run_at = now() + interval '1 second' * COALESCE(
              (${QUICK_RETRY_SECONDS}::int[])[attempts + 1], ${HOUR_SECONDS}::int
            )
        WHERE id = (
          SELECT t.id
          FROM turns
          JOIN scheduled_tasks t ON t.id = turns.task_id
          WHERE ${IS_DUE}
          ORDER BY t.attempts > ${QUICK_RETRY_SECONDS.length}::int,
            turns.raised, t.attempts, t.run_at
          LIMIT 1
          FOR UPDATE OF t SKIP LOCKED
        )
        RETURNING id, request_id AS "requestId", dedupe_key AS "dedupeKey", attempts`;
      if (!task) return null;

      const { id: taskId, requestId, attempts: attempt } = task;
      const raise = await findRaise(tx, requestId, task.dedupeKey);
      if (!raise) {
        await complete(tx, taskId);

        return "OUTDATED";
      }

      const { tenantUserId, unitId, hazards, unit } =
        await tx.maintenanceRequest.findUniqueOrThrow({
          where: { id: requestId },
          select: {
            tenantUserId: true,
            unitId: true,
            hazards: true,
            unit: {
              select: {
                label: true,
                property: {
                  select: {
                    name: true,
                    address: true,
                    manager: { select: { email: true } },
                  },
                },
              },
            },
          },
        });

      return {
        taskId,
        requestId,
        attempt,
        to: unit.property.manager.email,
        tenantUserId,
        unitId,
        emergency: {
          requestId,
          hazards,
          propertyName: unit.property.name,
          propertyAddress: unit.property.address,
          homeLabel: unit.label,
          raisedAt: raise.createdAt,
        },
      };
    });
  }

  /** Keeps a claim whose end could not be stored yet. Does nothing when it is no longer the latest. */
  async hold({ taskId, attempt }: EmailClaim): Promise<void> {
    await this.prismaService.$executeRaw`
      UPDATE scheduled_tasks
      SET locked_until = now() + ${LOCK_SECONDS}::int * interval '1 second'
      WHERE id = ${taskId}::uuid AND attempts = ${attempt}
        AND completed_at IS NULL AND locked_until IS NOT NULL`;
  }

  /**
   * Stores the end of one claim: sent, the next attempt, held back by the
   * limit, or given up, which is the only case that returns true. Does nothing
   * when a later claim has taken the task over.
   */
  finish(
    { taskId, requestId, attempt }: EmailClaim,
    result: "SENT" | EmailFailure,
  ): Promise<boolean> {
    return this.prismaService.$transaction(async (tx) => {
      // Shorter than Prisma's own limit, which leaves the connection waiting for the row.
      await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;
      await lockRequest(tx, requestId);
      const task = await tx.scheduledTask.findUnique({
        where: { id: taskId },
        select: { attempts: true, completedAt: true, dedupeKey: true },
      });
      if (!task || task.completedAt || task.attempts !== attempt) return false;

      if (result === "SENT") {
        await complete(tx, taskId);
        await record(tx, requestId, ActivityType.EMERGENCY_EMAIL_SENT);

        return false;
      }

      const raise = await findRaise(tx, requestId, task.dedupeKey);
      if (!raise) {
        await complete(tx, taskId);

        return false;
      }

      const isPostponed =
        !FINAL_FAILURES.includes(result) &&
        (await postpone(tx, taskId, attempt, result));
      if (!isPostponed) await complete(tx, taskId);

      const note =
        isPostponed || result === "LIMIT_REACHED" ? result : "GAVE_UP";
      const last = await tx.activityLog.findFirst({
        where: {
          requestId,
          type: ActivityType.EMERGENCY_EMAIL_FAILED,
          createdAt: { gte: raise.createdAt },
        },
        select: { note: true },
        orderBy: { createdAt: "desc" },
      });
      // The hourly attempts would fill the history.
      if (last?.note !== note) {
        await record(tx, requestId, ActivityType.EMERGENCY_EMAIL_FAILED, note);
      }

      return note === "GAVE_UP";
    });
  }
}

/**
 * What went out, and what other claims may be sending. Only the first counts
 * for the limit, so nobody is held back for longer than a day. It is one query,
 * so that an email whose end is being stored is in exactly one of them.
 */
async function countEmails(
  prisma: PrismaService,
  { taskId, tenantUserId, unitId }: Claimed,
): Promise<{ sent: number; running: number }> {
  const [row] = await prisma.$queryRaw<{ sent: number; running: number }[]>`
    SELECT (
      SELECT count(*)::int
      FROM maintenance_requests r
      JOIN activity_logs a ON a.request_id = r.id
      WHERE r.tenant_user_id = ${tenantUserId}::uuid
        AND r.unit_id = ${unitId}::uuid
        AND a.type = 'EMERGENCY_EMAIL_SENT'
        AND a.created_at > now() - interval '24 hours'
    ) AS sent, (
      SELECT count(*)::int
      FROM scheduled_tasks t
      JOIN maintenance_requests r ON r.id = t.request_id
      WHERE r.tenant_user_id = ${tenantUserId}::uuid
        AND r.unit_id = ${unitId}::uuid
        AND t.type = 'NOTIFY_EMERGENCY'
        AND t.completed_at IS NULL
        AND t.locked_until > now()
        AND t.id <> ${taskId}::uuid
    ) AS running`;
  if (!row) throw new Error("The emails could not be counted");

  return row;
}

const complete = (tx: Prisma.TransactionClient, taskId: string) =>
  tx.scheduledTask.update({
    where: { id: taskId },
    data: { completedAt: new Date(), lockedUntil: null },
  });

/** False when the next attempt would come more than a day after the emergency. */
async function postpone(
  tx: Prisma.TransactionClient,
  taskId: string,
  attempt: number,
  failure: EmailFailure,
): Promise<boolean> {
  const seconds = HOURLY_FAILURES.includes(failure)
    ? HOUR_SECONDS
    : (QUICK_RETRY_SECONDS[attempt - 1] ?? HOUR_SECONDS);
  const count = await tx.$executeRaw`
    UPDATE scheduled_tasks
    SET run_at = now() + ${seconds}::int * interval '1 second', locked_until = NULL
    WHERE id = ${taskId}::uuid
      AND now() + ${seconds}::int * interval '1 second'
        <= created_at + ${END_SECONDS}::int * interval '1 second'`;

  return count > 0;
}

/** Writes only the entry. Through the request, Prisma would renew its updatedAt. */
async function record(
  tx: Prisma.TransactionClient,
  requestId: string,
  type: ActivityType,
  note?: EmailFailure,
): Promise<void> {
  const latest = await tx.activityLog.findFirst({
    where: { requestId },
    select: { createdAt: true },
    orderBy: { createdAt: "desc" },
  });

  await tx.activityLog.create({
    data: {
      requestId,
      type,
      note,
      createdAt: latest ? after(latest.createdAt) : new Date(),
    },
  });
}
