import { Injectable } from "@nestjs/common";
import {
  ActivityType,
  Prisma,
  RequestStatus,
  type ReviewReason,
} from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import { assertTransition, decideTriage, type TriageOutput } from "../domain";
import { emergencyTask } from "../services/emergency-task";
import { after, lockRequest } from "../services/request-row";
import type { TriageSubject } from "../services/triage-prompt";
import { triageKey } from "../services/triage-task";

const QUICK_RETRY_SECONDS = [30, 120];
export const QUICK_ATTEMPTS = QUICK_RETRY_SECONDS.length + 1;
const HOUR_SECONDS = 3_600;
/** 24 hourly attempts follow the quick ones. */
export const LAST_ATTEMPT = QUICK_ATTEMPTS + 24;

/** Longer than the photo downloads, the AI timeout of 45 seconds and both transactions together. */
export const LOCK_SECONDS = 120;

/** No two open claims of a task share an attempt number. */
export interface TriageClaim {
  taskId: string;
  requestId: string;
  attempt: number;
  /** An earlier attempt has told the manager why there is no result. */
  hasReason: boolean;
  subject: TriageSubject;
  /** Where its photos are, in their order. */
  photoKeys: string[];
}

export interface TriageFailure {
  failure: ReviewReason;
  /** Worth the quick attempts, as far as they are not used up. */
  quick: boolean;
  /** Worth an attempt every hour after that. */
  hourly: boolean;
  /** Without a call to the AI, the attempt does not count. */
  called: boolean;
}

/**
 * Only an emergency raised by a rule is assessed, for its category. One raised
 * by the AI or a manager has no rule that would keep a later answer from
 * lowering it.
 */
const awaitsTriage = (request: {
  status: RequestStatus;
  safetyRules: string[];
}): boolean =>
  request.status === RequestStatus.SUBMITTED ||
  request.status === RequestStatus.TRIAGING ||
  (request.status === RequestStatus.EMERGENCY &&
    request.safetyRules.length > 0);

/** The same rule for `maintenance_requests r`. */
const AWAITS_TRIAGE = Prisma.sql`(
  r.status IN ('SUBMITTED', 'TRIAGING')
  OR (r.status = 'EMERGENCY' AND cardinality(r.safety_rules) > 0)
)`;
const CURRENT_KEY = Prisma.sql`'triage:' || r.id || ':' || r.triage_round`;
/** For `scheduled_tasks t` and its request `r`. */
const IS_DUE = Prisma.sql`t.type = 'TRIAGE_REQUEST'
  AND t.completed_at IS NULL
  AND (t.attempts = 0 OR t.run_at <= now())
  AND (t.locked_until IS NULL OR t.locked_until <= now())
  AND ${AWAITS_TRIAGE}`;

/**
 * The triage tasks in PostgreSQL. A result is written with the request row locked.
 *
 * run_at and locked_until are written and compared in SQL, by the database
 * clock, because the clocks of the servers can differ. Only the run_at of a
 * submit comes from a server. That is why a first attempt is always due.
 *
 * `attempts` is also the state of a task: up to QUICK_ATTEMPTS the retries are
 * quick, above it they are hourly.
 */
@Injectable()
export class TriageQueue {
  constructor(private readonly prismaService: PrismaService) {}

  /** Requests without a task for their current round, such as those older than the worker. */
  addMissing(): Promise<number> {
    return this.prismaService.$executeRaw`
      INSERT INTO scheduled_tasks (id, type, request_id, dedupe_key)
      SELECT gen_random_uuid(), 'TRIAGE_REQUEST', r.id, ${CURRENT_KEY}
      FROM maintenance_requests r
      WHERE ${AWAITS_TRIAGE} AND NOT EXISTS (
        SELECT 1 FROM scheduled_tasks t WHERE t.dedupe_key = ${CURRENT_KEY}
      )
      ON CONFLICT (dedupe_key) DO NOTHING`;
  }

  /**
   * The next task that is due and not held by a running claim, or null.
   *
   * Hourly attempts come last. Before that, a request waits longer the more
   * requests its tenant sent in the 24 hours before it, so that nobody can
   * hold up the others.
   *
   * `waiting` limits the count to tenants with a due task and to their requests
   * since the day before the oldest one. `turns` counts every request sent, not
   * only the waiting ones, hence the LEFT JOIN. MATERIALIZED keeps both to one
   * run: a count per request, or this join in the last part, takes minutes when
   * one tenant has thousands of requests waiting.
   *
   * Both only set the order. The last part checks the round and IS_DUE again,
   * because FOR UPDATE repeats only its own conditions on the newest version of
   * a row. Without them, two workers could claim the same task.
   */
  claim(): Promise<TriageClaim | null> {
    return this.prismaService.$transaction(async (tx) => {
      // Skips a request that is being changed as well: waiting for it here,
      // while its writer waits for the task, would be a deadlock.
      const [task] = await tx.$queryRaw<
        { id: string; requestId: string; attempts: number }[]
      >`
        WITH waiting AS MATERIALIZED (
          SELECT r.tenant_user_id, min(r.created_at) AS first_at
          FROM scheduled_tasks t
          JOIN maintenance_requests r ON r.id = t.request_id
          WHERE ${IS_DUE}
          GROUP BY r.tenant_user_id
        ), turns AS MATERIALIZED (
          SELECT t.id AS task_id, r.triage_round, count(*) OVER (
            PARTITION BY r.tenant_user_id ORDER BY r.created_at
            RANGE BETWEEN interval '24 hours' PRECEDING AND CURRENT ROW
          ) AS sent
          FROM waiting w
          JOIN maintenance_requests r ON r.tenant_user_id = w.tenant_user_id
            AND r.created_at >= w.first_at - interval '24 hours'
          LEFT JOIN scheduled_tasks t ON t.dedupe_key = ${CURRENT_KEY}
        )
        UPDATE scheduled_tasks
        SET attempts = attempts + 1,
            locked_until = now() + ${LOCK_SECONDS}::int * interval '1 second',
            -- Already now, so that an hourly attempt keeps its distance when the process dies of it.
            run_at = CASE WHEN attempts < ${QUICK_ATTEMPTS}::int THEN run_at
              ELSE now() + ${HOUR_SECONDS}::int * interval '1 second' END
        WHERE id = (
          SELECT t.id
          FROM turns
          JOIN scheduled_tasks t ON t.id = turns.task_id
          JOIN maintenance_requests r ON r.id = t.request_id
            AND r.triage_round = turns.triage_round
          WHERE ${IS_DUE}
          ORDER BY t.attempts >= ${QUICK_ATTEMPTS}::int, turns.sent, t.run_at
          LIMIT 1
          FOR UPDATE OF t, r SKIP LOCKED
        )
        RETURNING id, request_id AS "requestId", attempts`;
      if (!task) return null;

      const { status, updatedAt, reviewReason, photos, ...subject } =
        await tx.maintenanceRequest.findUniqueOrThrow({
          where: { id: task.requestId },
          select: {
            status: true,
            updatedAt: true,
            reviewReason: true,
            description: true,
            safetyRules: true,
            photos: {
              select: { objectKey: true },
              orderBy: { position: "asc" },
            },
            clarifications: {
              select: { key: true, answer: true },
              where: { answer: { not: null } },
              orderBy: [{ round: "asc" }, { key: "asc" }],
            },
          },
        });
      if (status === RequestStatus.SUBMITTED) {
        assertTransition(status, RequestStatus.TRIAGING);
        const startedAt = after(updatedAt);
        await tx.maintenanceRequest.update({
          where: { id: task.requestId },
          data: {
            status: RequestStatus.TRIAGING,
            updatedAt: startedAt,
            activities: {
              create: {
                type: ActivityType.TRIAGE_STARTED,
                createdAt: startedAt,
                fromStatus: status,
                toStatus: RequestStatus.TRIAGING,
              },
            },
          },
        });
      }

      return {
        taskId: task.id,
        requestId: task.requestId,
        attempt: task.attempts,
        hasReason: reviewReason !== null,
        subject,
        photoKeys: photos.map(({ objectKey }) => objectKey),
      };
    });
  }

  /** Lets another process claim the task at once. The attempt number stays: it tells claims apart. */
  async release({ taskId, attempt }: TriageClaim): Promise<void> {
    // Cut off, because the column would round now() up as well, to a time still to come.
    await this.prismaService.$executeRaw`
      UPDATE scheduled_tasks
      SET locked_until = NULL, run_at = date_trunc('milliseconds', now())
      WHERE id = ${taskId}::uuid AND attempts = ${attempt}
        AND completed_at IS NULL`;
  }

  /**
   * Stores the end of one claim: the result, the reason why there is none, or
   * the next attempt. Does nothing when a later claim has taken the task over.
   */
  finish(
    { taskId, requestId, attempt }: TriageClaim,
    result: TriageOutput | TriageFailure,
    model: string,
  ): Promise<void> {
    return this.prismaService.$transaction(async (tx) => {
      await lockRequest(tx, requestId);
      const task = await tx.scheduledTask.findUnique({
        where: { id: taskId },
        select: {
          attempts: true,
          completedAt: true,
          dedupeKey: true,
          request: {
            select: {
              status: true,
              updatedAt: true,
              reviewReason: true,
              triageRound: true,
              hazards: true,
              safetyRules: true,
              clarifications: { select: { key: true } },
            },
          },
        },
      });
      if (!task || task.completedAt || task.attempts !== attempt) return;

      const { request } = task;
      const round = request.triageRound;
      const isCurrent =
        task.dedupeKey === triageKey(requestId, round) && awaitsTriage(request);
      const failed = "failure" in result;
      const postpone = (seconds: number, attempts: number) => tx.$executeRaw`
        UPDATE scheduled_tasks
        SET run_at = now() + ${seconds}::int * interval '1 second',
            locked_until = NULL, attempts = ${attempts}
        WHERE id = ${taskId}::uuid`;

      if (isCurrent && failed && result.quick) {
        const seconds = QUICK_RETRY_SECONDS[attempt - 1];
        if (seconds !== undefined) {
          await postpone(seconds, attempt);
          return;
        }
      }

      if (
        isCurrent &&
        failed &&
        result.hourly &&
        !(result.called && attempt >= LAST_ATTEMPT)
      ) {
        // The number of this claim is free again, because the claim ends here.
        const counted = result.called ? attempt : attempt - 1;
        await postpone(HOUR_SECONDS, Math.max(counted, QUICK_ATTEMPTS));
      } else {
        await tx.scheduledTask.update({
          where: { id: taskId },
          data: { completedAt: new Date(), lockedUntil: null },
        });
      }
      if (!isCurrent) return;
      // The manager knows already: no new entry, and no new updatedAt.
      if (failed && result.failure === request.reviewReason) return;

      const decision = decideTriage(
        {
          safetyRules: request.safetyRules,
          round,
          askedKeys: request.clarifications.map(({ key }) => key),
        },
        result,
      );
      // TRIAGING is the decision's word for "unchanged".
      const status =
        decision.status === RequestStatus.TRIAGING
          ? request.status
          : decision.status;
      const isChanged = status !== request.status;
      if (isChanged) assertTransition(request.status, status);
      const updatedAt = after(request.updatedAt);
      const email =
        isChanged && status === RequestStatus.EMERGENCY
          ? emergencyTask(requestId)
          : undefined;

      await tx.maintenanceRequest.update({
        where: { id: requestId },
        data: {
          status,
          urgency: decision.urgency,
          category: decision.category,
          reviewReason: decision.reviewReason,
          hazards: [...new Set([...request.hazards, ...decision.hazards])],
          updatedAt,
          ...(email && { tasks: { create: email.task } }),
          ...(!failed && {
            triageResults: { create: { ...result, round, model } },
          }),
          clarifications: {
            create: decision.questions.map((key) => ({ key, round })),
          },
          activities: {
            create: {
              id: email?.activityId,
              type: failed
                ? ActivityType.TRIAGE_FAILED
                : ActivityType.TRIAGE_COMPLETED,
              createdAt: updatedAt,
              ...(isChanged && {
                fromStatus: request.status,
                toStatus: status,
              }),
              note: decision.reviewReason,
            },
          },
        },
      });
    });
  }
}
