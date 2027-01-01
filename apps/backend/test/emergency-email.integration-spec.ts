import "reflect-metadata";

import type { ConfigService } from "@nestjs/config";
import type { HttpAdapterHost } from "@nestjs/core";
import { UserRole } from "@prisma/client";
import { NEVER } from "rxjs";

import type { Configuration } from "@config";
import { MailError, type Email, type MailClient } from "@infrastructure/mail";
import type { PrismaService } from "@infrastructure/prisma";
import {
  EmergencyEmailQueue,
  type EmailClaim,
} from "../src/modules/maintenance-request/worker/emergency-email-queue.service";
import { EmergencyEmailWorker } from "../src/modules/maintenance-request/worker/emergency-email-worker.service";
import { TriageQueue } from "../src/modules/maintenance-request/worker/triage-queue.service";
import {
  aiAnswer,
  createTriage,
  type RequestResult,
} from "./maintenance-request.fixtures";

const REVIEW = `mutation ($input: ReviewMaintenanceRequestInput!) {
  reviewMaintenanceRequest(input: $input) { status }
}`;
const ANSWER = `mutation ($input: AnswerClarificationsInput!) {
  answerClarifications(input: $input) { status }
}`;
const MANAGER = "zz-manager@example.test";
const HOUR = 3_600;

const reply = (change?: object) => () => Promise.resolve(aiAnswer(change));
const calm = reply();
const flood = reply({ hazards: ["FLOODING"] });
const askGas = reply({ questions: ["SMELL_OF_GAS"] });
const down = () => Promise.reject(new MailError("UNAVAILABLE", "network"));

/** The emails about emergencies against PostgreSQL, with stand-ins for Gemini and the mail server. */
describe("emergency emails", () => {
  const triage = createTriage();
  const { household, graphql, stored, submitWith, work } = triage;

  /** What the mail server does, by request, so rows of other runs change nothing. */
  const replies = new Map<string, () => Promise<void>>();
  const mails: Email[] = [];
  const mail = {
    send: async (email: Email) => {
      mails.push(email);
      await [...replies].find(([id]) => email.text.includes(id))?.[1]();
    },
  } as unknown as MailClient;
  const mailsOf = (id: string) => mails.filter(({ text }) => text.includes(id));

  let home: Awaited<ReturnType<typeof household>>;
  let queue: EmergencyEmailQueue;

  const newWorker = (isOn = true) =>
    new EmergencyEmailWorker(
      new EmergencyEmailQueue(triage.prisma()),
      mail,
      { listen$: NEVER } as unknown as HttpAdapterHost,
      {
        get: () => ({ isOn, missing: [], webUrl: "https://app.example.test" }),
      } as unknown as ConfigService<Configuration, true>,
    );
  const sendAll = async (worker = newWorker()) => {
    while (await worker.runNext());
  };
  const setAddress = (firebaseUid: string, email: string | null) =>
    triage.prisma().user.update({ where: { firebaseUid }, data: { email } });

  beforeAll(async () => {
    await triage.start();
    queue = triage.get(EmergencyEmailQueue);
  });
  beforeEach(async () => {
    replies.clear();
    mails.length = 0;
    triage.logged.length = 0;
    home = await household("House A");
    await setAddress(home.manager, MANAGER);
  });
  afterEach(triage.cleanUp);
  afterAll(triage.stop);

  const fire = () => submitWith(home, [calm], "There is a fire.");
  /** From a page that was loaded just now, unless the test names another version. */
  const review = async (requestId: string, urgency: string, seen?: Date) => {
    // The address in the token has to be the one of the account.
    const token = await triage.token(home.manager, {
      claims: { email: MANAGER },
    });
    const { errors } = await triage.graphqlWith(`Bearer ${token}`, REVIEW, {
      input: {
        requestId,
        category: "PLUMBING",
        urgency,
        seenUpdatedAt: seen ?? (await stored(requestId)).updatedAt,
      },
    });
    expect(errors).toBeUndefined();
  };
  const answerAll = async (requestId: string, answer: string) => {
    const { clarifications } = await stored(requestId);
    const body = await graphql(home.tenant, ANSWER, {
      input: {
        requestId,
        answers: clarifications.map(({ id }) => ({
          clarificationId: id,
          answer,
        })),
      },
    });
    expect(body.errors).toBeUndefined();
  };
  const emailTasksOf = async (id: string) => (await stored(id)).emailTasks;
  const emailsInHistoryOf = async (id: string) =>
    (await stored(id)).activities
      .filter(({ type }) => type.startsWith("EMERGENCY_EMAIL"))
      .map(({ type, note }) => (note ? `${type} ${note}` : type));
  const secondsUntilNext = async (id: string) => {
    const [row] = await triage.prisma().$queryRaw<{ seconds: number }[]>`
      SELECT extract(epoch FROM run_at - now())::float AS seconds
      FROM scheduled_tasks
      WHERE request_id = ${id}::uuid AND type = 'NOTIFY_EMERGENCY'`;
    if (!row) throw new Error("No task");

    return row.seconds;
  };
  const claimOf = async (id: string) => {
    for (;;) {
      const claim = await queue.claim();
      if (!claim) throw new Error("Nothing to claim");
      if (claim.requestId === id) return claim;
    }
  };

  describe("sends one email when a request becomes an emergency", () => {
    it.each<[string, () => Promise<string>, string]>([
      ["through a rule", fire, "Possible fire"],
      [
        "through an answer",
        async () => {
          const id = await submitWith(home, [askGas, calm]);
          await work();
          await answerAll(id, "YES");

          return id;
        },
        "Possible gas leak",
      ],
      [
        "through the AI",
        async () => {
          const id = await submitWith(home, [flood]);
          await work();

          return id;
        },
        "Serious water problem",
      ],
    ])("%s", async (_case, raise, danger) => {
      const other = await household("House B");
      await setAddress(other.manager, "zz-other@example.test");
      const id = await raise();

      await sendAll();
      // The assessment that follows changes nothing any more.
      await work();
      await sendAll();

      expect(mailsOf(id)).toEqual([
        expect.objectContaining({
          to: MANAGER,
          subject: `Emergency: ${danger}, House A, Unit 1`,
        }),
      ]);
      expect(mailsOf(id)[0]?.text).toContain(
        `https://app.example.test/manage/${id}`,
      );
      expect(await emailTasksOf(id)).toMatchObject([
        { attempts: 1, completedAt: expect.any(Date) as unknown },
      ]);
      expect(await emailsInHistoryOf(id)).toEqual(["EMERGENCY_EMAIL_SENT"]);
      expect((await stored(id)).activities.at(-1)?.actorUserId).toBeNull();
    });
  });

  it("queues nothing for a request that is no emergency, or that the manager raises", async () => {
    const id = await submitWith(home, [reply({ confidence: "LOW" })]);
    await work();
    expect(await emailTasksOf(id)).toEqual([]);

    await review(id, "EMERGENCY");
    await sendAll();

    expect((await stored(id)).status).toBe("EMERGENCY");
    expect(await emailTasksOf(id)).toEqual([]);
    expect(mailsOf(id)).toEqual([]);
  });

  it("queues no second email for another danger of the same emergency", async () => {
    const id = await submitWith(home, [askGas, flood]);
    await work();
    await answerAll(id, "NO");
    await work();
    expect(await emailTasksOf(id)).toHaveLength(1);

    await answerAll(id, "YES");

    expect((await stored(id)).safetyRules).not.toEqual([]);
    expect(await emailTasksOf(id)).toHaveLength(1);
  });

  it("tries again after 30 seconds, 2 and 10 minutes, then hourly, with one entry", async () => {
    const id = await fire();
    replies.set(id, down);

    for (const seconds of [30, 120, 600, HOUR, HOUR]) {
      await sendAll();
      const next = await secondsUntilNext(id);
      expect(next).toBeGreaterThan(seconds - 5);
      expect(next).toBeLessThanOrEqual(seconds);
      // Not due yet.
      const { length } = mailsOf(id);
      await sendAll();
      expect(mailsOf(id)).toHaveLength(length);
      await triage.makeDue(id);
    }
    expect(mailsOf(id)).toHaveLength(5);
    expect(await emailsInHistoryOf(id)).toEqual([
      "EMERGENCY_EMAIL_FAILED UNAVAILABLE",
    ]);

    replies.delete(id);
    await sendAll();

    expect(await emailsInHistoryOf(id)).toEqual([
      "EMERGENCY_EMAIL_FAILED UNAVAILABLE",
      "EMERGENCY_EMAIL_SENT",
    ]);
  });

  it("gives up a day after the emergency", async () => {
    const id = await fire();
    replies.set(id, down);
    await sendAll();
    await triage.prisma().$executeRaw`
      UPDATE scheduled_tasks
      SET created_at = now() - interval '23 hours 30 minutes', attempts = 20
      WHERE request_id = ${id}::uuid AND type = 'NOTIFY_EMERGENCY'`;
    await triage.makeDue(id);

    await sendAll();

    expect(await emailsInHistoryOf(id)).toEqual([
      "EMERGENCY_EMAIL_FAILED UNAVAILABLE",
      "EMERGENCY_EMAIL_FAILED GAVE_UP",
    ]);
    const [task] = await emailTasksOf(id);
    expect(task?.completedAt).not.toBeNull();
    expect(triage.logged).toContainEqual({
      message: "Gave up on the email about an emergency",
      requestId: id,
      taskId: task?.id,
      attempt: 21,
    });
  });

  it("tries hourly without settings or an address, and sends once both are there", async () => {
    await setAddress(home.manager, null);
    const id = await fire();

    await sendAll(newWorker(false));
    expect(await secondsUntilNext(id)).toBeGreaterThan(HOUR - 5);
    await triage.makeDue(id);
    await sendAll();
    expect(await secondsUntilNext(id)).toBeGreaterThan(HOUR - 5);
    await triage.makeDue(id);
    await setAddress(home.manager, MANAGER);
    await sendAll();

    expect(mailsOf(id)).toHaveLength(1);
    expect(await emailsInHistoryOf(id)).toEqual([
      "EMERGENCY_EMAIL_FAILED NOT_CONFIGURED",
      "EMERGENCY_EMAIL_FAILED NO_ADDRESS",
      "EMERGENCY_EMAIL_SENT",
    ]);
  });

  it("sends an email once although its end cannot be stored at first", async () => {
    const id = await fire();
    const row = triage.prisma().$transaction(
      async (tx) => {
        await tx.$queryRaw`
          SELECT id FROM maintenance_requests WHERE id = ${id}::uuid FOR UPDATE`;
        await new Promise((resolve) => setTimeout(resolve, 6_000));
      },
      { timeout: 15_000 },
    );
    await new Promise((resolve) => setTimeout(resolve, 100));

    await newWorker().runNext();
    await row;
    await triage.makeDue(id);
    await sendAll();

    expect(mailsOf(id)).toHaveLength(1);
    expect(await emailsInHistoryOf(id)).toEqual(["EMERGENCY_EMAIL_SENT"]);
    expect(triage.logged).toContainEqual(
      expect.objectContaining({
        message: "Could not store what became of an email, trying again",
        requestId: id,
      }),
    );
  }, 20_000);

  it("holds a claim for another minute, but only its own", async () => {
    const id = await fire();
    const lost = await claimOf(id);
    const lockOf = async () => (await emailTasksOf(id))[0]?.lockedUntil;
    await triage.prisma().$executeRaw`
      UPDATE scheduled_tasks SET locked_until = now() + interval '1 second'
      WHERE request_id = ${id}::uuid`;

    await queue.hold(lost);
    expect((await lockOf())?.getTime()).toBeGreaterThan(Date.now() + 50_000);

    await triage.makeDue(id);
    const next = await claimOf(id);
    await queue.finish(next, "UNAVAILABLE");
    await queue.hold(lost);
    expect(await lockOf()).toBeNull();
  });

  describe("in turns", () => {
    let other: typeof home;
    const orderOf = (ids: Record<string, string>) =>
      mails.flatMap(({ text }) =>
        Object.keys(ids).filter((name) => text.includes(ids[name] ?? "-")),
      );
    const fireOf = (tenant: typeof home) =>
      submitWith(tenant, [calm], "There is a fire.");

    beforeEach(async () => {
      other = await household("House B");
      await setAddress(other.manager, "zz-other@example.test");
    });

    it("does not let the emergencies of one tenant hold up another's", async () => {
      const first = await fireOf(home);
      const second = await fireOf(home);
      const third = await fireOf(home);
      const others = await fireOf(other);

      await sendAll();

      expect(orderOf({ first, second, third, others })).toEqual([
        "first",
        "others",
        "second",
        "third",
      ]);
    });

    it("sends the retry of one tenant before the many first emails of another", async () => {
      const retry = await fireOf(other);
      replies.set(retry, down);
      await sendAll();
      await triage.makeDue(retry);
      replies.delete(retry);
      mails.length = 0;
      const first = await fireOf(home);
      const second = await fireOf(home);

      await sendAll();

      expect(orderOf({ retry, first, second })).toEqual([
        "first",
        "retry",
        "second",
      ]);
    });

    it("sends hourly attempts last", async () => {
      const hourly = await fireOf(other);
      await triage.prisma().$executeRaw`
        UPDATE scheduled_tasks SET attempts = 4, run_at = now() - interval '1 hour'
        WHERE request_id = ${hourly}::uuid AND type = 'NOTIFY_EMERGENCY'`;
      const first = await fireOf(home);
      const second = await fireOf(home);

      await sendAll();

      expect(orderOf({ hourly, first, second })).toEqual([
        "first",
        "second",
        "hourly",
      ]);
    });

    it("finds the next one fast among thousands of one tenant, also days later", async () => {
      const first = await fireOf(home);
      const count = 5_000;
      await triage.prisma().$executeRaw`
        WITH copies AS (
          INSERT INTO maintenance_requests (
            id, tenant_user_id, unit_id, submission_id, description,
            permission_to_enter, contact_name, contact_phone, status, updated_at
          )
          SELECT gen_random_uuid(), tenant_user_id, unit_id, gen_random_uuid(),
            description, permission_to_enter, contact_name, contact_phone,
            status, now()
          FROM maintenance_requests, generate_series(1, ${count}::int)
          WHERE id = ${first}::uuid
          RETURNING id
        ), raises AS (
          INSERT INTO activity_logs (id, request_id, type, to_status)
          SELECT gen_random_uuid(), id, 'SAFETY_CHECKED', 'EMERGENCY' FROM copies
          RETURNING id, request_id
        )
        INSERT INTO scheduled_tasks (id, type, request_id, dedupe_key)
        SELECT gen_random_uuid(), 'NOTIFY_EMERGENCY', request_id,
          'emergency:' || request_id || ':' || id
        FROM raises`;
      // Older than the 24 hours that count, as after a long outage.
      await triage.prisma().$executeRaw`
        UPDATE scheduled_tasks SET created_at = now() - interval '5 days'
        WHERE request_id = ${first}::uuid`;
      const others = await fireOf(other);

      const startedAt = Date.now();
      const claims = [await queue.claim(), await queue.claim()];

      expect(claims.map((claim) => claim?.requestId)).toContain(others);
      expect(claims.map((claim) => claim?.requestId)).toContain(first);
      expect(Date.now() - startedAt).toBeLessThan(2_000);

      // Without them, removing the requests takes the clean-up long.
      await triage.prisma().scheduledTask.deleteMany({
        where: { request: { tenantUser: { firebaseUid: home.tenant } } },
      });
    }, 30_000);
  });

  describe("with 10 emails for one tenant and home in 24 hours", () => {
    const SENTENCE =
      "Further emergencies from this tenant and home are only in the app for now";
    const HELD_BACK = ["EMERGENCY_EMAIL_FAILED LIMIT_REACHED"];
    const fires = async (count: number, by = home) => {
      const ids: string[] = [];
      for (let number = 1; number <= count; number += 1) {
        ids.push(await submitWith(by, [calm], "There is a fire."));
      }

      return ids;
    };
    /** Moves the entry of a sent email back, by the database clock. */
    const age = (id: string, minutes: number) => triage.prisma().$executeRaw`
      UPDATE activity_logs
      SET created_at = now() - ${minutes}::int * interval '1 minute'
      WHERE request_id = ${id}::uuid AND type = 'EMERGENCY_EMAIL_SENT'`;

    it("says so in the 10th, and sends no 11th, now or later", async () => {
      const sent = await fires(10);
      await sendAll();
      const [over = ""] = await fires(1);

      await sendAll();

      expect(
        sent.map((id) =>
          mailsOf(id).map(({ text }) => text.includes(SENTENCE)),
        ),
      ).toEqual([...Array.from({ length: 9 }, () => [false]), [true]]);
      expect(mailsOf(over)).toEqual([]);
      expect(await emailsInHistoryOf(over)).toEqual(HELD_BACK);
      expect(await emailTasksOf(over)).toMatchObject([
        { completedAt: expect.any(Date) as unknown, lockedUntil: null },
      ]);
      expect(triage.logged).not.toContainEqual(
        expect.objectContaining({
          message: "Gave up on the email about an emergency",
        }),
      );

      // It is final, also when there is room again.
      for (const id of sent) await age(id, 25 * 60);
      await triage.makeDue(over);
      await sendAll();
      expect(mailsOf(over)).toEqual([]);
    });

    it.each<[string, () => Promise<typeof home>]>([
      [
        "another home of the tenant, with another manager",
        async () => {
          const { manager, unit } = await household("House B");
          await setAddress(manager, MANAGER);
          await triage.rent(home.tenant, unit);

          return { manager, unit, tenant: home.tenant };
        },
      ],
      [
        "another home of the tenant, with the same manager",
        async () => {
          const unit = await triage.createUnit(home.manager, "House B");
          await triage.rent(home.tenant, unit);

          return { ...home, unit };
        },
      ],
      [
        "another tenant of the home",
        async () => {
          const tenant = await triage.createUser(UserRole.TENANT);
          await triage.rent(tenant, home.unit);

          return { ...home, tenant };
        },
      ],
    ])("still sends one for %s", async (_case, other) => {
      await fires(10);
      await sendAll();
      const [id = ""] = await fires(1, await other());

      await sendAll();

      expect(mailsOf(id)).toHaveLength(1);
      expect(mailsOf(id)[0]?.text).not.toContain(SENTENCE);
    });

    it("counts only emails that went out", async () => {
      const failed = await fires(10);
      for (const id of failed) replies.set(id, down);
      await sendAll();
      const [id = ""] = await fires(1);

      await sendAll();

      expect(await emailsInHistoryOf(id)).toEqual(["EMERGENCY_EMAIL_SENT"]);
      expect(mailsOf(id)[0]?.text).not.toContain(SENTENCE);
    });

    it.each<[string, () => Promise<(EmailClaim | null)[]>]>([
      [
        "one after the other",
        async () => [await queue.claim(), await queue.claim()],
      ],
      ["at the same moment", () => Promise.all([queue.claim(), queue.claim()])],
    ])(
      "says so in the 9th or 10th when both are claimed %s",
      async (_case, claimBoth) => {
        await fires(8);
        await sendAll();
        const last = await fires(2);

        // Several rounds, because claims at the same moment do not always overlap.
        for (let round = 1; round <= 5; round += 1) {
          const claims = await claimBoth();

          expect(claims.map((claim) => claim?.requestId).sort()).toEqual(
            [...last].sort(),
          );
          expect(
            claims.map((claim) => claim?.emergency.isLastForNow),
          ).toContain(true);
          for (const id of last) await triage.makeDue(id);
        }
      },
    );

    it("holds none back while fewer than 10 went out, however many are being sent", async () => {
      const running = await fires(9);
      for (const id of running) await claimOf(id);
      const next = await fires(2);

      await sendAll();

      expect(next.map((id) => mailsOf(id).length)).toEqual([1, 1]);
      expect(running.flatMap(mailsOf)).toEqual([]);
    });

    it("sends nothing unchecked when the emails cannot be counted, but tries again", async () => {
      const [id = ""] = await fires(1);
      const prisma = triage.prisma();
      const withoutCount = new EmergencyEmailQueue({
        $transaction: prisma.$transaction.bind(prisma),
        $queryRaw: () => Promise.reject(new Error("No connection")),
      } as unknown as PrismaService);

      await expect(withoutCount.claim()).rejects.toThrow("No connection");

      expect(await emailTasksOf(id)).toMatchObject([
        {
          attempts: 1,
          completedAt: null,
          lockedUntil: expect.any(Date) as unknown,
        },
      ]);
      await triage.makeDue(id);
      await sendAll();
      expect(mailsOf(id)).toHaveLength(1);
    });

    it("counts an email for 24 hours", async () => {
      const [first = ""] = await fires(10);
      await sendAll();

      await age(first, 24 * 60 - 1);
      const [early = ""] = await fires(1);
      await sendAll();
      expect(await emailsInHistoryOf(early)).toEqual(HELD_BACK);

      await age(first, 24 * 60);
      const [late = ""] = await fires(1);
      await sendAll();
      expect(mailsOf(late)[0]?.text).toContain(SENTENCE);
    });

    it("answers the tenant as before", async () => {
      const report = () =>
        triage.submit(home.tenant, home.unit, {
          description: "There is a fire.",
        });
      const answerOf = ({ status, safetyGuidance }: RequestResult) => ({
        status,
        safetyGuidance,
      });
      const first = await report();
      await fires(9);
      await sendAll();

      const over = await report();
      await sendAll();

      expect(await emailsInHistoryOf(over.id)).toEqual(HELD_BACK);
      expect(answerOf(over)).toEqual(answerOf(first));
      expect(over.status).toBe("EMERGENCY");
      expect(over.safetyGuidance).toHaveLength(1);
      expect((await stored(over.id)).status).toBe("EMERGENCY");
    });
  });

  it("lets two workers share the emails without sending one twice", async () => {
    const requests = await Promise.all([1, 2, 3, 4, 5, 6].map(fire));

    await Promise.all([sendAll(), sendAll(), sendAll()]);

    expect(requests.map((id) => mailsOf(id).length)).toEqual([
      1, 1, 1, 1, 1, 1,
    ]);
  });

  it("loses no email when the process dies, and ignores its late end", async () => {
    const id = await fire();
    const lost = await claimOf(id);
    // The lock holds, so another process does not send it as well.
    await sendAll();
    expect(mailsOf(id)).toEqual([]);

    await triage.makeDue(id);
    const next = await claimOf(id);
    await queue.finish(lost, "SENT");
    await queue.finish(lost, "UNAVAILABLE");

    expect(await emailsInHistoryOf(id)).toEqual([]);
    expect(await emailTasksOf(id)).toMatchObject([
      {
        attempts: 2,
        completedAt: null,
        lockedUntil: expect.any(Date) as unknown,
      },
    ]);
    await queue.finish(next, "SENT");
    expect(await emailsInHistoryOf(id)).toEqual(["EMERGENCY_EMAIL_SENT"]);
  });

  it("sends nothing when the request was lowered, also when the manager raises it again", async () => {
    const id = await submitWith(home, [flood]);
    await work();
    replies.set(id, down);
    await sendAll();
    await review(id, "ROUTINE");
    await triage.makeDue(id);
    await review(id, "EMERGENCY");
    replies.delete(id);

    await sendAll();

    expect((await stored(id)).status).toBe("EMERGENCY");
    expect(mailsOf(id)).toHaveLength(1);
    expect(await emailsInHistoryOf(id)).toEqual([
      "EMERGENCY_EMAIL_FAILED UNAVAILABLE",
    ]);
    expect((await emailTasksOf(id))[0]?.completedAt).not.toBeNull();
  });

  it("sends a new email when a lowered request becomes an emergency again", async () => {
    const id = await submitWith(home, [askGas, flood]);
    await work();
    await answerAll(id, "NO");
    await work();
    await sendAll();
    await review(id, "ROUTINE");

    await answerAll(id, "YES");
    await sendAll();

    expect(mailsOf(id)).toHaveLength(2);
    expect(await emailsInHistoryOf(id)).toEqual([
      "EMERGENCY_EMAIL_SENT",
      "EMERGENCY_EMAIL_SENT",
    ]);
  });

  it("says nothing about a failed email when the request was lowered during the send", async () => {
    const id = await submitWith(home, [flood]);
    await work();
    const claim = await claimOf(id);
    await review(id, "ROUTINE");

    await queue.finish(claim, "UNAVAILABLE");

    expect(await emailsInHistoryOf(id)).toEqual([]);
    expect((await emailTasksOf(id))[0]?.completedAt).not.toBeNull();
  });

  it("still says that an email went out when the request was lowered during the send", async () => {
    const id = await submitWith(home, [flood]);
    await work();
    const claim = await claimOf(id);
    await review(id, "ROUTINE");

    await queue.finish(claim, "SENT");

    expect(await emailsInHistoryOf(id)).toEqual(["EMERGENCY_EMAIL_SENT"]);
  });

  it("is never a conflict for the manager who decides", async () => {
    const id = await submitWith(home, [flood]);
    await work();
    const { updatedAt } = await stored(id);

    replies.set(id, down);
    await sendAll();
    await triage.makeDue(id);
    replies.delete(id);
    await sendAll();

    expect(await emailsInHistoryOf(id)).toHaveLength(2);
    expect((await stored(id)).updatedAt).toEqual(updatedAt);
    await review(id, "ROUTINE", updatedAt);
  });

  it("takes a repeated decision for one, although an email went out in between", async () => {
    const id = await submitWith(home, [flood]);
    await work();
    const claim = await claimOf(id);
    const { updatedAt } = await stored(id);
    await review(id, "ROUTINE", updatedAt);
    await queue.finish(claim, "SENT");

    await review(id, "ROUTINE", updatedAt);
    expect(
      (await stored(id)).activities.filter(
        ({ type }) => type === "MANAGER_REVIEWED",
      ),
    ).toHaveLength(1);
  });

  it("still sends the email of an emergency that the manager has decided to keep", async () => {
    const id = await submitWith(home, [flood]);
    await work();
    await review(id, "EMERGENCY");

    await sendAll();

    expect(mailsOf(id)).toHaveLength(1);
  });

  it("is ignored by the triage queue", async () => {
    const id = await fire();
    const [before] = await emailTasksOf(id);
    const triageQueue = triage.get(TriageQueue);

    await work();
    await triageQueue.addMissing();
    await triageQueue.addMissing();

    expect(await emailTasksOf(id)).toEqual([before]);
    expect((await stored(id)).tasks).toHaveLength(1);
    for (;;) {
      const claim = await triageQueue.claim();
      if (!claim) break;
      expect(claim.taskId).not.toBe(before?.id);
    }
  });

  it("does not hold up a report while the mail server hangs", async () => {
    const first = await fire();
    let answer: () => void = () => undefined;
    replies.set(
      first,
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const sending = sendAll();
    while (mailsOf(first).length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    const second = await fire();

    expect((await stored(second)).status).toBe("EMERGENCY");
    expect(await emailsInHistoryOf(first)).toEqual([]);
    answer();
    await sending;
    expect(mailsOf(second)).toHaveLength(1);
  });

  it("writes nothing from the tenant or the AI into the email or the logs", async () => {
    const id = await submitWith(
      home,
      [askGas, reply({ hazards: ["FLOODING"], confidence: "LOW" })],
      "zz-description",
      {
        accessInstructions: "zz-access",
        contactName: "zz-name",
        contactPhone: "+1 555 010 7777",
        contactEmail: "zz-tenant@example.test",
      },
    );
    await work();
    await answerAll(id, "NO");
    await work();
    replies.set(id, () =>
      Promise.reject(new Error(`zz-server-text ${MANAGER}`)),
    );
    await sendAll();

    const sent = mailsOf(id);
    expect(sent).toHaveLength(1);
    expect(
      JSON.stringify(
        sent.map(({ subject, text, html }) => [subject, text, html]),
      ),
    ).not.toMatch(/zz-|555 010/);
    expect(triage.logged).not.toEqual([]);
    expect(JSON.stringify(triage.logged)).not.toMatch(/zz-|555 010/);
    expect(JSON.stringify((await stored(id)).activities)).not.toMatch(
      /zz-|555 010/,
    );
  });
});
