import "reflect-metadata";

import { AiError } from "@infrastructure/ai";
import { TriageQueue } from "../src/modules/maintenance-request/worker/triage-queue.service";
import {
  aiAnswer,
  codeOf,
  createTriage,
  type GraphqlBody,
  type PageResult,
} from "./maintenance-request.fixtures";

const FIELDS = `id status urgency category reviewReason reviewable safetyRules updatedAt
  activities { type byUser fromStatus toStatus note }`;
const REVIEW = `mutation ($input: ReviewMaintenanceRequestInput!) {
  reviewMaintenanceRequest(input: $input) { ${FIELDS} }
}`;
const MANAGED = `query ($id: ID!) { managedMaintenanceRequest(id: $id) { ${FIELDS} } }`;
const LIST = `query ($filter: ManagedRequestFilter) {
  managedMaintenanceRequests(filter: $filter) { totalCount items { id } }
}`;
const ANSWER = `mutation ($input: AnswerClarificationsInput!) {
  answerClarifications(input: $input) { status }
}`;

interface Managed {
  status: string;
  updatedAt: string;
  reviewable: boolean;
  activities: object[];
}

const reply = (change?: object) => () => Promise.resolve(aiAnswer(change));
const down = () => Promise.reject(new AiError("REJECTED", 400));
const refuse = () => Promise.reject(new AiError("REFUSED"));
const ask = reply({ questions: ["SMELL_OF_GAS"] });
const unsure = reply({ confidence: "LOW" });
const aiEmergency = reply({ hazards: ["FLOODING"] });

/** Decisions of the manager against PostgreSQL, with a stand-in for Gemini. */
describe("reviewMaintenanceRequest", () => {
  const triage = createTriage();
  const { graphql, read, stored, work, household, atOnce, makeDue } = triage;

  let home: Awaited<ReturnType<typeof household>>;

  beforeAll(triage.start);
  beforeEach(async () => {
    triage.sent.length = 0;
    home = await household("House A");
  });
  afterEach(triage.cleanUp);
  afterAll(triage.stop);

  const managed = (id: string) => read<Managed>(home.manager, MANAGED, { id });
  /** From a page that was loaded just now, unless the test names another version. */
  const review = async (
    requestId: string,
    urgency: string,
    category = "ELECTRICAL",
    uid = home.manager,
    seen?: string,
  ) => {
    const seenUpdatedAt = seen ?? (await stored(requestId)).updatedAt;

    return graphql(uid, REVIEW, {
      input: { requestId, category, urgency, seenUpdatedAt },
    });
  };
  const reviewSeen = (requestId: string, urgency: string, seen: string) =>
    review(requestId, urgency, undefined, undefined, seen);
  const resultOf = ({ data, errors }: GraphqlBody) => {
    expect(errors).toBeUndefined();

    return data?.reviewMaintenanceRequest as Managed;
  };
  /** A request after its first attempt. */
  const assessed = async (
    first: () => Promise<unknown>,
    description?: string,
    ...later: (() => Promise<unknown>)[]
  ) => {
    const id = await triage.submitWith(home, [first, ...later], description);
    await work();

    return id;
  };
  const answerAll = async (requestId: string, answer: string) => {
    const { clarifications } = await stored(requestId);
    const answers = clarifications.map(({ id }) => ({
      clarificationId: id,
      answer,
    }));

    return graphql(home.tenant, ANSWER, { input: { requestId, answers } });
  };

  it.each([
    ["the AI failed", refuse, "TRIAGING"],
    ["the AI was unsure", unsure, "TRIAGING"],
    ["the tenant does not answer", ask, "NEEDS_INFORMATION"],
    ["only the AI raised an emergency", aiEmergency, "EMERGENCY"],
  ])("decides when %s", async (_case, first, fromStatus) => {
    const id = await assessed(first);
    const before = await managed(id);
    expect(before).toMatchObject({ status: fromStatus, reviewable: true });

    const after = resultOf(await reviewSeen(id, "ROUTINE", before.updatedAt));

    expect(after).toMatchObject({
      status: "READY_FOR_DISPATCH",
      urgency: "ROUTINE",
      category: "ELECTRICAL",
      reviewReason: null,
      reviewable: false,
    });
    expect(after.activities.at(-1)).toEqual({
      type: "MANAGER_REVIEWED",
      byUser: true,
      fromStatus,
      toStatus: "READY_FOR_DISPATCH",
      note: "ELECTRICAL, ROUTINE",
    });
    expect(Date.parse(after.updatedAt)).toBeGreaterThan(
      Date.parse(before.updatedAt),
    );
    expect(after).toEqual(await managed(id));
  });

  it.each([
    ["TRIAGING", refuse],
    ["NEEDS_INFORMATION", ask],
  ])(
    "can raise %s to an emergency, and correct that",
    async (fromStatus, first) => {
      const id = await assessed(first);

      const raised = resultOf(await review(id, "EMERGENCY"));
      expect(raised).toMatchObject({
        status: "EMERGENCY",
        urgency: "EMERGENCY",
        reviewable: true,
      });
      expect(raised.activities.at(-1)).toMatchObject({ fromStatus });

      expect(resultOf(await review(id, "URGENT"))).toMatchObject({
        status: "READY_FOR_DISPATCH",
        urgency: "URGENT",
      });
    },
  );

  it("corrects only the category of an emergency", async () => {
    const id = await assessed(aiEmergency);

    const after = resultOf(await review(id, "EMERGENCY", "APPLIANCE"));

    expect(after).toMatchObject({ status: "EMERGENCY", category: "APPLIANCE" });
    expect(after.activities.at(-1)).toEqual({
      type: "MANAGER_REVIEWED",
      byUser: true,
      fromStatus: null,
      toStatus: null,
      note: "APPLIANCE, EMERGENCY",
    });
  });

  describe("an emergency raised by a rule", () => {
    it.each(["ROUTINE", "URGENT"])(
      "cannot be lowered to %s, but gets its category",
      async (urgency) => {
        const id = await assessed(refuse, "There is a fire");
        const before = await stored(id);

        expect(codeOf(await review(id, urgency))).toBe("CONFLICT");
        await expect(stored(id)).resolves.toEqual(before);

        expect(resultOf(await review(id, "EMERGENCY"))).toMatchObject({
          status: "EMERGENCY",
          category: "ELECTRICAL",
          reviewReason: null,
          reviewable: false,
          safetyRules: ["FIRE_OR_SMOKE"],
        });
        expect(codeOf(await review(id, urgency))).toBe("CONFLICT");
      },
    );

    it("cannot be lowered either when an answer of the tenant raised it", async () => {
      const id = await assessed(ask, undefined, refuse);
      await answerAll(id, "YES");
      await work();

      expect(codeOf(await review(id, "URGENT"))).toBe("CONFLICT");
      await expect(managed(id)).resolves.toMatchObject({
        status: "EMERGENCY",
        reviewReason: "AI_REFUSED",
      });
    });
  });

  it("refuses requests that nobody has to decide", async () => {
    const done = await assessed(reply());
    const emergency = await assessed(reply(), "There is a fire");
    const submitted = await triage.submitWith(home, [reply()]);

    for (const [id, urgency] of [
      [done, "ROUTINE"],
      [emergency, "EMERGENCY"],
      [submitted, "EMERGENCY"],
    ] as const) {
      const before = await stored(id);
      expect((await managed(id)).reviewable).toBe(false);
      expect(codeOf(await review(id, urgency))).toBe("CONFLICT");
      await expect(stored(id)).resolves.toEqual(before);
    }
  });

  it("belongs to the manager of the property", async () => {
    const id = await assessed(refuse);
    const other = await household("House B");
    const before = await stored(id);

    const byOther = await review(id, "ROUTINE", "GENERAL", other.manager);
    const byTenant = await review(id, "ROUTINE", "GENERAL", home.tenant);

    expect(codeOf(byOther)).toBe("NOT_FOUND");
    expect(codeOf(byTenant)).toBe("FORBIDDEN");
    await expect(stored(id)).resolves.toEqual(before);
  });

  it("lists what waits for a person as needing a review", async () => {
    const failed = await assessed(refuse);
    const waiting = await assessed(ask);
    const fine = await assessed(reply());
    const list = async (filter: object) => {
      const page = await read<PageResult>(home.manager, LIST, { filter });
      expect(page.totalCount).toBe(page.items.length);

      return page.items.map(({ id }) => id).sort();
    };
    const status = "NEEDS_INFORMATION";

    await expect(list({ needsReview: true })).resolves.toEqual(
      [failed, waiting].sort(),
    );
    await expect(list({ needsReview: false })).resolves.toEqual([fine]);
    await expect(list({ needsReview: true, status })).resolves.toEqual([
      waiting,
    ]);
    await expect(list({ needsReview: false, status })).resolves.toEqual([]);

    resultOf(await review(waiting, "ROUTINE"));
    await expect(list({ needsReview: true })).resolves.toEqual([failed]);
  });

  // A rule emergency keeps its status, so it still looks as if it waited for triage.
  describe.each([
    ["The kitchen tap drips.", "ROUTINE", "READY_FOR_DISPATCH"],
    ["There is a fire", "EMERGENCY", "EMERGENCY"],
  ])("is never overwritten: %s", (description, urgency, status) => {
    const decided = {
      status,
      urgency,
      category: "ELECTRICAL",
      reviewReason: null,
      triageResults: [],
    };

    it("by an attempt that is running", async () => {
      let give: (value: unknown) => void = () => undefined;
      let asked: () => void = () => undefined;
      const isAsked = new Promise<void>((resolve) => {
        asked = resolve;
      });
      const id = await assessed(down, description, () => {
        asked();

        return new Promise((resolve) => {
          give = resolve;
        });
      });
      await makeDue(id);
      const running = triage.worker().runNext();
      await isAsked;

      resultOf(await review(id, urgency));
      const after = await stored(id);
      expect(after).toMatchObject(decided);
      give(aiAnswer({ hazards: ["GAS_LEAK"] }));
      await running;

      await expect(stored(id)).resolves.toEqual(after);
    });

    it("by a later attempt, or by a new task", async () => {
      const id = await assessed(down, description, reply());
      const calls = triage.sent.length;

      const { updatedAt } = resultOf(await review(id, urgency));
      await makeDue(id);
      await new TriageQueue(triage.prisma()).addMissing();
      await work();

      expect(triage.sent).toHaveLength(calls);
      const request = await stored(id);
      expect(request).toMatchObject({
        ...decided,
        tasks: [{ completedAt: expect.any(Date) as unknown }],
      });
      expect(request.updatedAt.toISOString()).toBe(updatedAt);
    });
  });

  describe("at the same moment as the answers", () => {
    it.each([
      ["NO", "TRIAGING", null, []],
      ["YES", "EMERGENCY", "EMERGENCY", ["ANSWER_SMELL_OF_GAS"]],
    ])(
      "is refused when the answer %s came first",
      async (answer, status, urgency, safetyRules) => {
        const id = await assessed(ask);

        const codes = (
          await atOnce(id, [
            () => answerAll(id, answer),
            () => review(id, "ROUTINE"),
          ])
        ).map(codeOf);

        expect(codes).toEqual([undefined, "CONFLICT"]);
        await expect(stored(id)).resolves.toMatchObject({
          status,
          urgency,
          safetyRules,
          category: null,
          triageRound: 2,
        });
      },
    );

    it("wins over the answer NO when it came first", async () => {
      const id = await assessed(ask);

      const codes = (
        await atOnce(id, [
          () => review(id, "ROUTINE"),
          () => answerAll(id, "NO"),
        ])
      ).map(codeOf);

      expect(codes).toEqual([undefined, "CONFLICT"]);
      const request = await stored(id);
      expect(request).toMatchObject({
        status: "READY_FOR_DISPATCH",
        urgency: "ROUTINE",
        triageRound: 1,
        clarifications: [{ answer: null }],
      });
      expect(request.tasks).toHaveLength(1);
    });

    it.each(["ROUTINE", "EMERGENCY"])(
      "gives way to a danger, also when the decision %s came first",
      async (urgency) => {
        const id = await assessed(ask);

        const codes = (
          await atOnce(id, [
            () => review(id, urgency),
            () => answerAll(id, "YES"),
          ])
        ).map(codeOf);

        expect(codes).toEqual([undefined, undefined]);
        await expect(stored(id)).resolves.toMatchObject({
          status: "EMERGENCY",
          urgency: "EMERGENCY",
          category: "ELECTRICAL",
          safetyRules: ["ANSWER_SMELL_OF_GAS"],
          triageRound: 1,
          clarifications: [{ answer: "YES" }],
        });
      },
    );
  });

  describe("after the decision", () => {
    it.each([
      ["the AI", reply()],
      ["the manager", refuse],
    ])(
      "can raise what %s made ready for dispatch, and lower it again",
      async (_case, first) => {
        const id = await assessed(first);
        if (first === refuse) resultOf(await review(id, "ROUTINE", "GENERAL"));
        const ready = await stored(id);
        expect(ready.status).toBe("READY_FOR_DISPATCH");
        await expect(managed(id)).resolves.toMatchObject({ reviewable: false });

        expect(codeOf(await review(id, "URGENT"))).toBe("CONFLICT");
        await expect(stored(id)).resolves.toEqual(ready);

        const raised = resultOf(await review(id, "EMERGENCY"));
        expect(raised).toMatchObject({
          status: "EMERGENCY",
          urgency: "EMERGENCY",
          category: "ELECTRICAL",
          reviewable: true,
        });
        expect(raised.activities.at(-1)).toMatchObject({
          type: "MANAGER_REVIEWED",
          fromStatus: "READY_FOR_DISPATCH",
          toStatus: "EMERGENCY",
        });

        expect(resultOf(await review(id, "ROUTINE"))).toMatchObject({
          status: "READY_FOR_DISPATCH",
        });
      },
    );

    it.each(["ROUTINE", "EMERGENCY"])(
      "returns the request when %s is sent twice at once",
      async (urgency) => {
        const id = await assessed(refuse);

        const [first, second] = (
          await atOnce(id, [
            () => review(id, urgency),
            () => review(id, urgency),
          ])
        ).map(resultOf);

        expect(second).toEqual(first);
        expect(
          (await stored(id)).activities.filter(
            ({ type }) => type === "MANAGER_REVIEWED",
          ),
        ).toHaveLength(1);
      },
    );

    it("does not take the decision of another manager for a repeat", async () => {
      const id = await assessed(refuse);
      resultOf(await review(id, "ROUTINE"));
      const other = await household("House B");
      await triage.prisma().property.updateMany({
        where: { units: { some: { id: home.unit } } },
        data: { managerId: await triage.userIdOf(other.manager) },
      });

      const again = await review(id, "ROUTINE", "ELECTRICAL", other.manager);

      expect(codeOf(again)).toBe("CONFLICT");
    });
  });

  describe("from a page that was loaded earlier", () => {
    const CHANGED = "This request has changed since the page was loaded.";

    it.each<
      [string, () => Promise<unknown>, (id: string) => Promise<unknown>, object]
    >([
      [
        "the AI",
        down,
        async (id) => {
          await makeDue(id);
          await work();
        },
        { safetyRules: [], hazards: ["FLOODING"] },
      ],
      [
        "an answer of the tenant",
        ask,
        (id) => answerAll(id, "YES"),
        { safetyRules: ["ANSWER_SMELL_OF_GAS"], hazards: ["GAS_LEAK"] },
      ],
    ])(
      "changes nothing when %s has raised an emergency since",
      async (_who, first, raise, expected) => {
        const id = await assessed(first, undefined, aiEmergency);
        const { updatedAt } = await managed(id);
        await raise(id);
        const before = await stored(id);
        expect(before).toMatchObject({ status: "EMERGENCY", ...expected });

        for (const urgency of ["ROUTINE", "EMERGENCY"]) {
          const body = await reviewSeen(id, urgency, updatedAt);

          expect(codeOf(body)).toBe("CONFLICT");
          expect(body.errors?.[0]?.message).toBe(CHANGED);
        }
        await expect(stored(id)).resolves.toEqual(before);
      },
    );

    it("still repeats the manager's own last decision", async () => {
      const id = await assessed(refuse);
      const { updatedAt } = await managed(id);
      const first = resultOf(await reviewSeen(id, "EMERGENCY", updatedAt));

      expect(resultOf(await reviewSeen(id, "EMERGENCY", updatedAt))).toEqual(
        first,
      );
    });

    it("decides when only hourly attempts have failed since", async () => {
      const id = await assessed(down);
      const { updatedAt } = await managed(id);
      const calls = triage.sent.length;
      for (const _hour of [1, 2]) {
        await makeDue(id);
        await work();
      }
      expect(triage.sent).toHaveLength(calls + 2);

      expect(
        resultOf(await reviewSeen(id, "ROUTINE", updatedAt)),
      ).toMatchObject({ status: "READY_FOR_DISPATCH" });
    });

    it("needs a time with an offset", async () => {
      const id = await assessed(refuse);

      const body = await reviewSeen(id, "ROUTINE", "2026-12-28T10:00:00.000");

      expect(codeOf(body)).toBe("UNPROCESSABLE_ENTITY");
      expect(body.errors?.[0]?.extensions.errors).toHaveProperty(
        "seenUpdatedAt",
      );
    });
  });

  it("takes one of two decisions at the same moment", async () => {
    const id = await assessed(refuse);

    const codes = (
      await atOnce(id, [
        () => review(id, "ROUTINE", "PLUMBING"),
        () => review(id, "URGENT", "ELECTRICAL"),
      ])
    ).map(codeOf);

    expect(codes).toEqual([undefined, "CONFLICT"]);
    const request = await stored(id);
    expect(request).toMatchObject({ urgency: "ROUTINE", category: "PLUMBING" });
    expect(
      request.activities.filter(({ type }) => type === "MANAGER_REVIEWED"),
    ).toHaveLength(1);
  });
});
