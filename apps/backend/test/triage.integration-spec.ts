import "reflect-metadata";

import { randomUUID } from "node:crypto";
import type { HttpAdapterHost } from "@nestjs/core";
import type { Prisma, RequestStatus } from "@prisma/client";
import { NEVER } from "rxjs";

import { AiError } from "@infrastructure/ai";
import { RequestPhotosService } from "../src/modules/maintenance-request/services/request-photos.service";
import { TriageQueue } from "../src/modules/maintenance-request/worker/triage-queue.service";
import { TriageWorker } from "../src/modules/maintenance-request/worker/triage-worker.service";
import {
  aiAnswer,
  aiConfigWith,
  codeOf,
  createFakeAi,
  createHarness,
  inputFor,
  MY_REQUEST,
  splitTasks,
  SUBMIT,
  type PageResult,
  type RequestResult,
} from "./maintenance-request.fixtures";

const MANAGED = `query ($id: ID!) {
  managedMaintenanceRequest(id: $id) {
    status urgency category reviewReason hazards safetyRules
    triage { category urgency hazards suspectedCause safetyConcerns confidence questions createdAt }
    clarifications { id question kind answer }
    activities { type byUser fromStatus toStatus note }
  }
}`;
const LIST = `query ($filter: ManagedRequestFilter, $page: Int! = 1) {
  managedMaintenanceRequests(filter: $filter, page: $page) {
    totalCount items { id reviewReason }
  }
}`;

const AI_TEXT = "zz-cause written by the AI";
const answer = aiAnswer;

type Reply = () => Promise<unknown>;

/** The worker against PostgreSQL, with a fake Gemini. */
describe("triage", () => {
  const { replies, sent, client: ai } = createFakeAi();
  const harness = createHarness(false, ai);
  const { household, read, graphql } = harness;

  let home: Awaited<ReturnType<typeof household>>;
  let queue: TriageQueue;
  let worker: TriageWorker;

  const workers: TriageWorker[] = [];
  const createWorker = () =>
    new TriageWorker(
      new TriageQueue(harness.prisma()),
      ai,
      harness.get(RequestPhotosService),
      { listen$: NEVER } as unknown as HttpAdapterHost,
      aiConfigWith(),
    );
  const newWorker = () => {
    const created = createWorker();
    workers.push(created);

    return created;
  };
  const work = async (by = worker) => {
    while (await by.runNext());
  };

  beforeAll(async () => {
    await harness.start();
    queue = harness.get(TriageQueue);
    worker = createWorker();
  });
  beforeEach(async () => {
    replies.clear();
    sent.length = 0;
    home = await household("House A");
  });
  afterEach(async () => {
    await Promise.all(workers.splice(0).map((each) => each.onModuleDestroy()));
    await harness.cleanUp();
  });
  afterAll(harness.stop);

  const submit = async (
    reply: Reply,
    change: { description?: string } = {},
  ) => {
    const marker = randomUUID();
    replies.set(marker, reply);
    const { id } = await harness.submit(home.tenant, home.unit, {
      ...change,
      description: `${change.description ?? "The kitchen tap drips."} ${marker}`,
    });

    return {
      id,
      calls: () => sent.filter(({ text }) => text.includes(marker)).length,
    };
  };
  const replyWith =
    (change?: object): Reply =>
    () =>
      Promise.resolve(answer(change));
  const failWith =
    (...parameters: ConstructorParameters<typeof AiError>): Reply =>
    () =>
      Promise.reject(new AiError(...parameters));

  /** A reply that the test gives by hand, and the moment it was asked for. */
  const openReply = () => {
    let give: (value: unknown) => void = () => undefined;
    let asked: () => void = () => undefined;
    const value = new Promise((resolve) => {
      give = resolve;
    });
    const isAsked = new Promise<void>((resolve) => {
      asked = resolve;
    });

    return {
      isAsked,
      give: (change?: object) => give(answer(change)),
      reply: () => {
        asked();
        return value;
      },
    };
  };

  const stored = async (id: string) =>
    splitTasks(
      await harness.prisma().maintenanceRequest.findUniqueOrThrow({
        where: { id },
        include: {
          tasks: { orderBy: { createdAt: "asc" } },
          triageResults: true,
          clarifications: true,
          activities: { orderBy: [{ createdAt: "asc" }, { type: "asc" }] },
        },
      }),
    );
  const taskOf = async (id: string) => {
    const [task] = (await stored(id)).tasks;
    if (!task) throw new Error("No task");

    return task;
  };
  const change = (id: string, data: Prisma.MaintenanceRequestUpdateInput) =>
    harness.prisma().maintenanceRequest.update({ where: { id }, data });

  // By the database clock, like the queue.
  const endLock = (requestId: string) => harness.prisma().$executeRaw`
    UPDATE scheduled_tasks SET locked_until = now() - interval '1 second'
    WHERE request_id = ${requestId}::uuid`;
  const makeDue = (requestId: string) => harness.prisma().$executeRaw`
    UPDATE scheduled_tasks SET run_at = now() - interval '1 second'
    WHERE request_id = ${requestId}::uuid`;
  const secondsUntil = async (requestId: string) => {
    const [row] = await harness.prisma().$queryRaw<
      { run: number; unlock: number | null }[]
    >`
      SELECT extract(epoch FROM run_at - now())::float AS run,
             extract(epoch FROM locked_until - now())::float AS unlock
      FROM scheduled_tasks
      WHERE request_id = ${requestId}::uuid AND type = 'TRIAGE_REQUEST'`;
    if (!row) throw new Error("No task");

    return row;
  };
  const HOUR = 3_600;
  const expectHourly = async (requestId: string) => {
    const { run, unlock } = await secondsUntil(requestId);
    expect(run).toBeGreaterThan(HOUR - 5);
    expect(run).toBeLessThanOrEqual(HOUR);
    expect(unlock).toBeNull();
  };
  /** Claims until this request is the claimed one. */
  const claim = async (requestId: string) => {
    for (;;) {
      const claimed = await queue.claim();
      if (!claimed) throw new Error("Nothing to claim");
      if (claimed.requestId === requestId) return claimed;
    }
  };

  it("stores a result and shows the manager all of it", async () => {
    const { id, calls } = await submit(
      replyWith({ questions: ["WATER_ACTIVE", "WHEN_STARTED"] }),
    );

    await work();

    expect(calls()).toBe(1);
    await expect(read(home.manager, MANAGED, { id })).resolves.toEqual({
      status: "NEEDS_INFORMATION",
      urgency: null,
      category: null,
      reviewReason: null,
      hazards: [],
      safetyRules: [],
      triage: {
        category: "PLUMBING",
        urgency: "URGENT",
        hazards: [],
        suspectedCause: AI_TEXT,
        safetyConcerns: ["zz-concern"],
        confidence: "HIGH",
        questions: [
          "Is water still leaking or coming in now?",
          "When did the problem start?",
        ],
        createdAt: expect.any(String) as unknown,
      },
      clarifications: [
        {
          id: expect.any(String) as unknown,
          question: "When did the problem start?",
          kind: "TEXT",
          answer: null,
        },
        {
          id: expect.any(String) as unknown,
          question: "Is water still leaking or coming in now?",
          kind: "YES_NO",
          answer: null,
        },
      ],
      activities: [
        {
          type: "SUBMITTED",
          byUser: true,
          fromStatus: null,
          toStatus: "SUBMITTED",
          note: null,
        },
        {
          type: "TRIAGE_STARTED",
          byUser: false,
          fromStatus: "SUBMITTED",
          toStatus: "TRIAGING",
          note: null,
        },
        {
          type: "TRIAGE_COMPLETED",
          byUser: false,
          fromStatus: "TRIAGING",
          toStatus: "NEEDS_INFORMATION",
          note: null,
        },
      ],
    });
    await expect(stored(id)).resolves.toMatchObject({
      triageResults: [
        {
          round: 1,
          model: "test-model",
          questions: ["WATER_ACTIVE", "WHEN_STARTED"],
        },
      ],
    });
  });

  // The rows of contract C7. "Fire" fires a rule; the default text fires none.
  describe.each<[string, string, Reply, object]>([
    [
      "1: a rule, AI failed",
      "Fire",
      failWith("REFUSED"),
      {
        status: "EMERGENCY",
        urgency: "EMERGENCY",
        category: null,
        reviewReason: "AI_REFUSED",
        hazards: ["FIRE"],
        triageResults: [],
      },
    ],
    [
      "1: a rule, AI unsure",
      "Fire",
      replyWith({ confidence: "LOW", urgency: "ROUTINE" }),
      {
        status: "EMERGENCY",
        urgency: "EMERGENCY",
        category: null,
        reviewReason: "LOW_CONFIDENCE",
        hazards: ["FIRE"],
      },
    ],
    [
      "2: a rule, AI calls it routine",
      "Fire",
      replyWith({ urgency: "ROUTINE", questions: ["WHEN_STARTED"] }),
      {
        status: "EMERGENCY",
        urgency: "EMERGENCY",
        category: "PLUMBING",
        reviewReason: null,
        hazards: ["FIRE"],
        safetyRules: ["FIRE_OR_SMOKE"],
        clarifications: [],
      },
    ],
    [
      "3: AI failed",
      "Drip.",
      failWith("REFUSED"),
      {
        status: "TRIAGING",
        urgency: null,
        category: null,
        reviewReason: "AI_REFUSED",
        triageResults: [],
      },
    ],
    [
      "4: AI emergency",
      "Drip.",
      replyWith({ confidence: "MEDIUM", hazards: ["GAS_LEAK"] }),
      {
        status: "EMERGENCY",
        urgency: "EMERGENCY",
        category: "PLUMBING",
        reviewReason: null,
        hazards: ["GAS_LEAK"],
        safetyRules: [],
      },
    ],
    [
      "5: AI emergency, unsure",
      "Drip.",
      replyWith({ confidence: "LOW", urgency: "EMERGENCY" }),
      {
        status: "EMERGENCY",
        urgency: "EMERGENCY",
        category: null,
        reviewReason: "LOW_CONFIDENCE",
      },
    ],
    [
      "6: questions",
      "Drip.",
      replyWith({ confidence: "LOW", questions: ["WHEN_STARTED"] }),
      {
        status: "NEEDS_INFORMATION",
        urgency: null,
        category: null,
        reviewReason: null,
        clarifications: [
          expect.objectContaining({ key: "WHEN_STARTED", round: 1 }),
        ],
      },
    ],
    [
      "7: unsure",
      "Drip.",
      replyWith({ confidence: "LOW" }),
      {
        status: "TRIAGING",
        urgency: null,
        category: null,
        reviewReason: "LOW_CONFIDENCE",
      },
    ],
    [
      "8: otherwise",
      "Drip.",
      replyWith(),
      {
        status: "READY_FOR_DISPATCH",
        urgency: "URGENT",
        category: "PLUMBING",
        reviewReason: null,
      },
    ],
  ])("decision %s", (_row, description, reply, expected) => {
    it("is stored and ends the task", async () => {
      const { id } = await submit(reply, { description });

      await work();

      const request = await stored(id);
      expect(request).toMatchObject(expected);
      expect(request.tasks).toMatchObject([
        { completedAt: expect.any(Date) as unknown, lockedUntil: null },
      ]);
      // One email, whoever raised it, and none without an emergency.
      expect(request.emailTasks).toHaveLength(
        request.status === "EMERGENCY" ? 1 : 0,
      );
    });
  });

  it("raises an AI emergency for the tenant with the backend's own guidance", async () => {
    const { id } = await submit(replyWith({ hazards: ["GAS_LEAK"] }));
    const before = await read<{ updatedAt: string }>(home.tenant, MY_REQUEST, {
      id,
    });

    await work();

    const after = await read<{ updatedAt: string }>(home.tenant, MY_REQUEST, {
      id,
    });
    expect(after).toMatchObject({
      status: "EMERGENCY",
      safetyGuidance: [{ title: "Possible gas leak" }],
    });
    expect(after.updatedAt > before.updatedAt).toBe(true);
    expect(JSON.stringify(after)).not.toContain("zz-");
  });

  it("raises an emergency whatever its texts and questions look like", async () => {
    const { id, calls } = await submit(
      replyWith({
        hazards: ["GAS_LEAK"],
        suspectedCause: "",
        safetyConcerns: ["x".repeat(201), "a\0b", "c", "d", "e", "f"],
        questions: ["NO_SUCH_QUESTION"],
      }),
    );

    await work();

    expect(calls()).toBe(1);
    await expect(stored(id)).resolves.toMatchObject({
      status: "EMERGENCY",
      hazards: ["GAS_LEAK"],
      reviewReason: null,
      triageResults: [
        {
          suspectedCause: "Not stated.",
          safetyConcerns: [`${"x".repeat(199)}…`, "ab", "c", "d", "e"],
          questions: [],
        },
      ],
    });
  });

  it.each([
    "triage { category }",
    "reviewReason",
    "reviewable",
    "clarifications { id }",
  ])("has no field %s for tenants", async (field) => {
    const { id } = await submit(replyWith());

    const body = await graphql(
      home.tenant,
      `query ($id: ID!) { myMaintenanceRequest(id: $id) { ${field} } }`,
      { id },
    );

    expect(codeOf(body)).toBe("GRAPHQL_VALIDATION_FAILED");
  });

  it("sends no contact details, address or access instructions", async () => {
    await submit(replyWith());
    await work();

    const { contactName, contactPhone, contactEmail, accessInstructions } =
      inputFor(home.unit);
    const everything = JSON.stringify(sent);
    expect(everything).toContain("The kitchen tap drips.");
    for (const secret of [
      contactName,
      contactPhone,
      contactEmail,
      accessInstructions,
      "Secret Street",
      "House A",
      "Unit 1",
    ]) {
      expect(everything).not.toContain(secret);
    }
  });

  it("gives every change and its entry a later time, even when the last one lies ahead", async () => {
    const { id } = await submit(replyWith());
    const ahead = new Date(Date.now() + 60_000);
    await change(id, { updatedAt: ahead });

    await work();

    // One change by the claim and one by the result.
    const { updatedAt, activities } = await stored(id);
    expect(updatedAt.getTime()).toBe(ahead.getTime() + 2);
    expect(
      activities
        .slice(1)
        .map(({ type, createdAt }) => [
          type,
          createdAt.getTime() - ahead.getTime(),
        ]),
    ).toEqual([
      ["TRIAGE_STARTED", 1],
      ["TRIAGE_COMPLETED", 2],
    ]);
  });

  describe("failures", () => {
    const notesOf = async (id: string) =>
      (await stored(id)).activities.map(({ type, note }) => [type, note]);

    it.each([
      ["AI_UNAVAILABLE", failWith("UNAVAILABLE", 429)],
      ["AI_INVALID_OUTPUT", replyWith({ urgency: "SOON" })],
    ])("gives the reason %s after 3 quick attempts", async (reason, reply) => {
      const { id, calls } = await submit(reply);

      for (const [attempt, wait] of [
        [1, 30],
        [2, 120],
      ] as const) {
        await work();

        expect(calls()).toBe(attempt);
        const { attempts, completedAt } = await taskOf(id);
        expect({ attempts, completedAt }).toEqual({
          attempts: attempt,
          completedAt: null,
        });
        const { run, unlock } = await secondsUntil(id);
        expect(run).toBeGreaterThan(wait - 5);
        expect(run).toBeLessThanOrEqual(wait);
        expect(unlock).toBeNull();
        await expect(stored(id)).resolves.toMatchObject({
          status: "TRIAGING",
          reviewReason: null,
        });
        await makeDue(id);
      }
      await work();

      expect(calls()).toBe(3);
      await expect(stored(id)).resolves.toMatchObject({
        status: "TRIAGING",
        urgency: null,
        category: null,
        reviewReason: reason,
        triageResults: [],
      });
      await expect(notesOf(id)).resolves.toEqual([
        ["SUBMITTED", null],
        ["TRIAGE_STARTED", null],
        ["TRIAGE_FAILED", reason],
      ]);
    });

    it.each([
      ["invalid output", 3, replyWith({ urgency: "SOON" })],
      ["a refusal", 1, failWith("REFUSED")],
    ])("ends after %s", async (_failure, attempts, reply) => {
      const { id, calls } = await submit(reply);
      for (let round = 0; round < attempts + 2; round += 1) {
        await work();
        await makeDue(id);
      }

      expect(calls()).toBe(attempts);
      expect((await taskOf(id)).completedAt).not.toBeNull();
    });

    it.each([
      ["UNAVAILABLE", 3],
      ["REJECTED", 1],
    ] as const)(
      "tries %s 24 times more, an hour apart, without a change that a client can see",
      async (failure, quick) => {
        const { id, calls } = await submit(failWith(failure));
        for (let attempt = 1; attempt <= quick; attempt += 1) {
          await work();
          if (attempt < quick) await makeDue(id);
        }
        expect(calls()).toBe(quick);
        const { tasks: _tasks, ...before } = await stored(id);
        expect(before.reviewReason).toBe("AI_UNAVAILABLE");

        for (let hour = 1; hour <= 24; hour += 1) {
          await expectHourly(id);
          await work();
          expect(calls()).toBe(quick + hour - 1);
          await makeDue(id);
          await work();
          expect(calls()).toBe(quick + hour);
        }
        await makeDue(id);
        await work();

        expect(calls()).toBe(quick + 24);
        const { tasks, ...after } = await stored(id);
        expect(after).toEqual(before);
        expect(tasks[0]?.completedAt).not.toBeNull();
      },
    );

    it("waits for a key as long as it takes, and has all attempts left then", async () => {
      let failure: "NOT_CONFIGURED" | "UNAVAILABLE" = "NOT_CONFIGURED";
      const { id, calls } = await submit(() =>
        Promise.reject(new AiError(failure)),
      );
      await work();
      const { tasks: _tasks, ...before } = await stored(id);
      expect(before.reviewReason).toBe("AI_NOT_CONFIGURED");

      for (let hour = 1; hour <= 30; hour += 1) {
        await expectHourly(id);
        await makeDue(id);
        await work();
      }
      const { tasks, ...after } = await stored(id);
      expect(after).toEqual(before);
      expect(tasks[0]?.completedAt).toBeNull();

      failure = "UNAVAILABLE";
      const asked = calls();
      for (let hour = 1; hour <= 26; hour += 1) {
        await makeDue(id);
        await work();
      }
      expect(calls() - asked).toBe(24);
      await expect(notesOf(id)).resolves.toEqual([
        ["SUBMITTED", null],
        ["TRIAGE_STARTED", null],
        ["TRIAGE_FAILED", "AI_NOT_CONFIGURED"],
        ["TRIAGE_FAILED", "AI_UNAVAILABLE"],
      ]);
    });

    it.each<[string, string, object, object]>([
      [
        "a result",
        "Drip.",
        {},
        { status: "READY_FOR_DISPATCH", category: "PLUMBING", hazards: [] },
      ],
      [
        "an emergency",
        "Drip.",
        { hazards: ["GAS_LEAK"] },
        { status: "EMERGENCY", urgency: "EMERGENCY", hazards: ["GAS_LEAK"] },
      ],
      [
        "the category of a rule's emergency",
        "Fire",
        { urgency: "ROUTINE" },
        { status: "EMERGENCY", category: "PLUMBING", hazards: ["FIRE"] },
      ],
    ])(
      "stores %s in an hourly attempt and clears the reason",
      async (_case, description, reply, expected) => {
        let isDown = true;
        const { id } = await submit(
          () =>
            isDown
              ? Promise.reject(new AiError("REJECTED"))
              : Promise.resolve(answer(reply)),
          { description },
        );
        await work();
        const before = await stored(id);
        expect(before.reviewReason).toBe("AI_UNAVAILABLE");

        isDown = false;
        await makeDue(id);
        await work();

        const after = await stored(id);
        expect(after).toMatchObject({ ...expected, reviewReason: null });
        expect(after.triageResults).toHaveLength(1);
        expect(after.updatedAt.getTime()).toBeGreaterThan(
          before.updatedAt.getTime(),
        );
        expect(after.tasks[0]?.completedAt).not.toBeNull();
      },
    );

    it("makes no hourly attempt for a request that no longer waits", async () => {
      const { id, calls } = await submit(failWith("REJECTED"));
      await work();
      await change(id, { status: "READY_FOR_DISPATCH" });

      await makeDue(id);
      await work();

      expect(calls()).toBe(1);
    });

    it("stores the result of a later attempt", async () => {
      let isFirst = true;
      const { id } = await submit(() => {
        if (!isFirst) return Promise.resolve(answer());
        isFirst = false;
        return Promise.reject(new AiError("UNAVAILABLE"));
      });

      await work();
      await makeDue(id);
      await work();

      await expect(stored(id)).resolves.toMatchObject({
        status: "READY_FOR_DISPATCH",
        reviewReason: null,
        triageResults: [{ round: 1 }],
      });
    });

    it("filters the requests that need a review", async () => {
      const failed = await submit(failWith("REFUSED"));
      const fine = await submit(replyWith());
      await work();
      const list = async (needsReview: boolean | null) =>
        read<PageResult>(home.manager, LIST, { filter: { needsReview } });

      await expect(list(true)).resolves.toEqual({
        totalCount: 1,
        items: [{ id: failed.id, reviewReason: "AI_REFUSED" }],
      });
      await expect(list(false)).resolves.toEqual({
        totalCount: 1,
        items: [{ id: fine.id, reviewReason: null }],
      });
      await expect(list(null)).resolves.toMatchObject({ totalCount: 2 });
    });
  });

  describe("concurrency", () => {
    it("claims a task again after its worker died, but not before the lock ends", async () => {
      const { id, calls } = await submit(replyWith());
      await claim(id);

      await work();
      expect(calls()).toBe(0);
      const { unlock } = await secondsUntil(id);
      // The AI timeout is 45 seconds.
      expect(unlock).toBeGreaterThan(60);
      expect(unlock).toBeLessThanOrEqual(120);

      await endLock(id);
      await work();

      expect(calls()).toBe(1);
      const request = await stored(id);
      expect(request).toMatchObject({
        status: "READY_FOR_DISPATCH",
        tasks: [{ attempts: 2 }],
      });
      expect(request.triageResults).toHaveLength(1);
      expect(request.activities.map(({ type }) => type)).toEqual([
        "SUBMITTED",
        "TRIAGE_STARTED",
        "TRIAGE_COMPLETED",
      ]);
    });

    it.each<[string, RequestStatus]>([
      ["Drip.", "TRIAGING"],
      ["Fire", "EMERGENCY"],
    ])(
      "gives a reason after 3 crashes and keeps an hour's distance from then on: %s",
      async (description, status) => {
        const { id, calls } = await submit(replyWith(), { description });
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          await expect(claim(id)).resolves.toMatchObject({ attempt });
          await endLock(id);
        }

        await work();
        expect(calls()).toBe(0);
        await expect(stored(id)).resolves.toMatchObject({
          status,
          reviewReason: "AI_UNAVAILABLE",
          tasks: [{ completedAt: null }],
        });
        await expectHourly(id);

        // An hourly attempt that crashes as well: not again when its lock ends.
        await makeDue(id);
        await expect(claim(id)).resolves.toMatchObject({ hasReason: true });
        await endLock(id);
        await expect(claim(id)).rejects.toThrow("Nothing to claim");
        expect((await secondsUntil(id)).run).toBeGreaterThan(HOUR - 5);

        await makeDue(id);
        await work();
        expect(calls()).toBe(1);
        await expect(stored(id)).resolves.toMatchObject({
          reviewReason: null,
          category: "PLUMBING",
        });
      },
    );

    it("releases only a claim that is still its own", async () => {
      const { id } = await submit(replyWith());
      const first = await claim(id);
      await endLock(id);
      const second = await claim(id);

      await queue.release(first);
      expect((await secondsUntil(id)).unlock).toBeGreaterThan(60);

      await queue.release(second);
      await expect(claim(id)).resolves.toMatchObject({ attempt: 3 });
    });

    it("takes turns between tenants", async () => {
      const other = await household("House B");
      const order: string[] = [];
      const send = async (tenant: string, unit: string, name: string) => {
        const marker = randomUUID();
        replies.set(marker, () => {
          order.push(name);
          return Promise.resolve(answer());
        });
        return harness.submit(tenant, unit, { description: `Drip. ${marker}` });
      };
      // Those of the last 24 hours count, also when they are assessed.
      await send(home.tenant, home.unit, "assessed");
      await send(home.tenant, home.unit, "assessed");
      const yesterday = new Date(Date.now() - 25 * 3_600_000);
      for (let n = 0; n < 4; n += 1) {
        const { id } = await send(other.tenant, other.unit, "assessed");
        await change(id, { createdAt: yesterday });
      }
      await work();
      order.length = 0;
      const old = await send(other.tenant, other.unit, "other, yesterday");
      await change(old.id, { createdAt: yesterday });
      await send(home.tenant, home.unit, "many 3");
      await send(home.tenant, home.unit, "many 4");
      await send(other.tenant, other.unit, "other 1");
      await send(other.tenant, other.unit, "other 2");

      await work();

      expect(order).toEqual([
        "other 1",
        "other 2",
        "many 3",
        "many 4",
        "other, yesterday",
      ]);
    });

    it("takes first attempts and quick retries before hourly ones", async () => {
      const other = await household("House B");
      let isDown = true;
      const hourly = await submit(() =>
        isDown
          ? Promise.reject(new AiError("REJECTED"))
          : Promise.resolve(answer()),
      );
      await work();
      isDown = false;
      await makeDue(hourly.id);
      // These wait longer by their tenant's count, and still come first.
      const quick: string[] = [];
      for (let n = 0; n < 3; n += 1) {
        await harness.submit(other.tenant, other.unit);
        quick.push((await submit(replyWith())).id);
      }

      const claimed: string[] = [];
      for (let next = await queue.claim(); next; next = await queue.claim()) {
        claimed.push(next.requestId);
      }

      expect(claimed.at(-1)).toBe(hourly.id);
      expect(claimed).toEqual(expect.arrayContaining(quick));
    });

    it("drops a late answer when another worker has stored one", async () => {
      const late = openReply();
      let isFirst = true;
      const { id } = await submit(() => {
        if (!isFirst) return Promise.resolve(answer({ category: "APPLIANCE" }));
        isFirst = false;
        return late.reply();
      });

      const slow = worker.runNext();
      await late.isAsked;
      await endLock(id);
      await work(newWorker());
      const before = await stored(id);

      late.give({ category: "ELECTRICAL", hazards: ["ELECTRICAL"] });
      await slow;

      expect(before).toMatchObject({
        status: "READY_FOR_DISPATCH",
        category: "APPLIANCE",
      });
      await expect(stored(id)).resolves.toEqual(before);
    });

    it("drops a late answer while another worker still waits for its own", async () => {
      const [first, second] = [openReply(), openReply()];
      const open = [first, second];
      const { id } = await submit(
        () => open.shift()?.reply() ?? Promise.reject(new Error("Too many")),
      );

      const slow = worker.runNext();
      await first.isAsked;
      await endLock(id);
      const takeover = newWorker().runNext();
      await second.isAsked;

      first.give({ category: "ELECTRICAL" });
      await slow;
      await expect(stored(id)).resolves.toMatchObject({
        status: "TRIAGING",
        triageResults: [],
        tasks: [{ attempts: 2, completedAt: null }],
      });

      second.give({ category: "APPLIANCE" });
      await takeover;
      await expect(stored(id)).resolves.toMatchObject({
        category: "APPLIANCE",
        triageResults: [{ category: "APPLIANCE" }],
      });
    });

    it("keeps a late failure from postponing the worker that took over", async () => {
      const { id } = await submit(replyWith());
      const first = await claim(id);
      await endLock(id);
      await claim(id);
      const before = await stored(id);

      await queue.finish(
        first,
        {
          failure: "AI_UNAVAILABLE",
          quick: true,
          hourly: true,
          called: true,
        },
        "test-model",
      );

      await expect(stored(id)).resolves.toEqual(before);
    });

    it("drops an answer to an earlier round, and assesses the new one", async () => {
      const late = openReply();
      let isFirst = true;
      const { id } = await submit(() => {
        if (!isFirst) return Promise.resolve(answer({ category: "APPLIANCE" }));
        isFirst = false;
        return late.reply();
      });
      const slow = worker.runNext();
      await late.isAsked;

      await change(id, {
        triageRound: 2,
        tasks: {
          create: { type: "TRIAGE_REQUEST", dedupeKey: `triage:${id}:2` },
        },
      });
      late.give({ category: "ELECTRICAL", hazards: ["ELECTRICAL"] });
      await slow;
      await expect(stored(id)).resolves.toMatchObject({
        status: "TRIAGING",
        hazards: [],
        triageResults: [],
      });

      await work();
      const request = await stored(id);
      expect(request).toMatchObject({
        category: "APPLIANCE",
        triageResults: [{ round: 2, category: "APPLIANCE" }],
      });
      expect(request.tasks.every(({ completedAt }) => completedAt)).toBe(true);
    });

    it.each<[RequestStatus, "ROUTINE" | "EMERGENCY"]>([
      ["READY_FOR_DISPATCH", "ROUTINE"],
      ["EMERGENCY", "EMERGENCY"],
    ])(
      "leaves a request alone that a person made %s meanwhile",
      async (status, urgency) => {
        const late = openReply();
        const { id } = await submit(late.reply);
        const slow = worker.runNext();
        await late.isAsked;

        await change(id, { status, urgency, category: "GENERAL" });
        late.give();
        await slow;

        await expect(stored(id)).resolves.toMatchObject({
          status,
          urgency,
          category: "GENERAL",
          triageResults: [],
          tasks: [{ completedAt: expect.any(Date) as unknown }],
        });
      },
    );

    it("gives one task to one of many claims at the same moment", async () => {
      const { id } = await submit(replyWith());

      const claims = await Promise.all(
        Array.from({ length: 8 }, () => queue.claim()),
      );

      expect(
        claims.filter((claimed) => claimed?.requestId === id),
      ).toHaveLength(1);
      await expect(taskOf(id)).resolves.toMatchObject({ attempts: 1 });
    });

    it("lets two workers share the tasks, while new ones are submitted", async () => {
      const first = await Promise.all(
        Array.from({ length: 6 }, () => submit(replyWith())),
      );
      const [, , ...later] = await Promise.all([
        work(),
        work(newWorker()),
        ...Array.from({ length: 6 }, () => submit(replyWith())),
      ]);
      await Promise.all([work(), work(newWorker())]);

      for (const { id, calls } of [...first, ...later]) {
        expect(calls()).toBe(1);
        const request = await stored(id);
        expect(request).toMatchObject({ status: "READY_FOR_DISPATCH" });
        expect(request.triageResults).toHaveLength(1);
        expect(request.activities).toHaveLength(3);
      }
    });

    it("claims a new request at once when the clock of its server is ahead", async () => {
      const { id, calls } = await submit(replyWith());
      await harness.prisma().$executeRaw`
        UPDATE scheduled_tasks SET run_at = now() + interval '5 hours'
        WHERE request_id = ${id}::uuid`;

      await work();

      expect(calls()).toBe(1);
    });

    it("skips a request that is being changed instead of waiting for it", async () => {
      const { id } = await submit(replyWith());

      await harness.prisma().$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT id FROM maintenance_requests
          WHERE id = ${id}::uuid FOR UPDATE`;
        for (;;) {
          const claimed = await queue.claim();
          expect(claimed?.requestId).not.toBe(id);
          if (!claimed) break;
        }
        // A deadlock if the claim held the task while it waited.
        await tx.scheduledTask.updateMany({
          where: { requestId: id },
          data: { attempts: 0 },
        });
      });

      await expect(claim(id)).resolves.toMatchObject({ attempt: 1 });
    });

    it("answers a repeated submit during an AI call with the same request", async () => {
      const open = openReply();
      const marker = randomUUID();
      replies.set(marker, open.reply);
      const input = inputFor(home.unit, { description: `Drip. ${marker}` });
      const first = await read<RequestResult>(home.tenant, SUBMIT, { input });
      const running = worker.runNext();
      await open.isAsked;

      const again = await read<RequestResult>(home.tenant, SUBMIT, { input });
      open.give();
      await running;

      expect(again).toMatchObject({ id: first.id, status: "TRIAGING" });
      await expect(stored(first.id)).resolves.toMatchObject({
        status: "READY_FOR_DISPATCH",
        tasks: [{ attempts: 1 }],
      });
    });
  });

  describe("requests without a task", () => {
    const dropTask = (requestId: string) =>
      harness.prisma().scheduledTask.deleteMany({ where: { requestId } });

    it("get one, once, and are assessed", async () => {
      const plain = await submit(replyWith());
      const emergency = await submit(replyWith(), { description: "Fire" });
      await dropTask(plain.id);
      await dropTask(emergency.id);

      await Promise.all(Array.from({ length: 5 }, () => queue.addMissing()));

      for (const { id } of [plain, emergency]) {
        const { tasks } = await stored(id);
        expect(tasks).toMatchObject([
          { dedupeKey: `triage:${id}:1`, attempts: 0 },
        ]);
      }
      await work();
      await expect(stored(plain.id)).resolves.toMatchObject({
        status: "READY_FOR_DISPATCH",
      });
      await expect(stored(emergency.id)).resolves.toMatchObject({
        status: "EMERGENCY",
        category: "PLUMBING",
      });
    });

    it("get none when the round has one, done or not, or nothing is to assess", async () => {
      const done = await submit(replyWith());
      await work();
      const waiting = await submit(replyWith());
      const dispatched = await submit(replyWith());
      await dropTask(dispatched.id);
      await change(dispatched.id, { status: "READY_FOR_DISPATCH" });

      await queue.addMissing();

      expect((await stored(done.id)).tasks).toHaveLength(1);
      expect((await stored(waiting.id)).tasks).toHaveLength(1);
      expect((await stored(dispatched.id)).tasks).toHaveLength(0);
    });
  });

  describe("running", () => {
    const until = async (isDone: () => Promise<boolean>) => {
      const end = Date.now() + 10_000;
      while (!(await isDone())) {
        if (Date.now() > end) throw new Error("Too late");
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    };

    it("does not run in an app that does not listen", async () => {
      const { id, calls } = await submit(replyWith());
      await new Promise((resolve) => setTimeout(resolve, 2_500));

      expect(calls()).toBe(0);
      await expect(stored(id)).resolves.toMatchObject({ status: "SUBMITTED" });
    });

    it("stops during a call at once, and another process goes on", async () => {
      const open = openReply();
      let isFirst = true;
      const { id } = await submit(() => {
        if (!isFirst) return Promise.resolve(answer());
        isFirst = false;
        return open.reply();
      });
      const stopping = newWorker();
      stopping.start();
      await open.isAsked;

      const startedAt = Date.now();
      await stopping.onModuleDestroy();
      expect(Date.now() - startedAt).toBeLessThan(1_000);
      open.give({ category: "ELECTRICAL" });

      // No wait for the lock: the stop has released it.
      const next = newWorker();
      next.start();
      await until(
        async () => (await stored(id)).status === "READY_FOR_DISPATCH",
      );
      await next.onModuleDestroy();

      await expect(stored(id)).resolves.toMatchObject({
        category: "PLUMBING",
        triageResults: [{ category: "PLUMBING" }],
        tasks: [{ attempts: 2 }],
      });
    });
  });
});
