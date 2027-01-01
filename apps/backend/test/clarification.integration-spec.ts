import "reflect-metadata";

import { AiError } from "@infrastructure/ai";
import {
  aiAnswer,
  codeOf,
  createTriage,
  type GraphqlBody,
} from "./maintenance-request.fixtures";

const FIELDS = `id status updatedAt
  safetyGuidance { title steps } openQuestions { id question kind answer }`;
const ANSWER = `mutation ($input: AnswerClarificationsInput!) {
  answerClarifications(input: $input) { ${FIELDS} }
}`;
const REVIEW = `mutation ($input: ReviewMaintenanceRequestInput!) {
  reviewMaintenanceRequest(input: $input) { status }
}`;
const LIST = `{ managedMaintenanceRequests { items { id status urgency } } }`;
const MINE = `query ($id: ID!) { myMaintenanceRequest(id: $id) { ${FIELDS} } }`;

interface Mine {
  id: string;
  status: string;
  updatedAt: string;
  safetyGuidance: { title: string }[];
  openQuestions: { id: string; question: string; kind: string }[];
}
type Answers = [clarificationId: string, answer: string][];

const reply = (change?: object) => () => Promise.resolve(aiAnswer(change));
const ask = (...questions: string[]) => reply({ questions });
const off = () => Promise.reject(new AiError("NOT_CONFIGURED"));

/** Answers of the tenant against PostgreSQL, with a stand-in for Gemini. */
describe("answerClarifications", () => {
  const triage = createTriage();
  const { graphql, read, stored, work, household, atOnce } = triage;

  let home: Awaited<ReturnType<typeof household>>;

  beforeAll(triage.start);
  beforeEach(async () => {
    triage.sent.length = 0;
    triage.logged.length = 0;
    home = await household("House A");
  });
  afterEach(triage.cleanUp);
  afterAll(triage.stop);

  const mine = (id: string) => read<Mine>(home.tenant, MINE, { id });
  const send = (requestId: string, answers: Answers, uid = home.tenant) =>
    graphql(uid, ANSWER, {
      input: {
        requestId,
        answers: answers.map(([clarificationId, answer]) => ({
          clarificationId,
          answer,
        })),
      },
    });
  const resultOf = ({ data, errors }: GraphqlBody) => {
    expect(errors).toBeUndefined();

    return data?.answerClarifications as Mine;
  };
  /** A request that waits for answers, with the ids of its questions by key. */
  const asking = async (
    keys: string[],
    ...later: (() => Promise<unknown>)[]
  ) => {
    const id = await triage.submitWith(home, [
      ask(...keys),
      ...(later.length > 0 ? later : [reply()]),
    ]);
    await work();
    const { clarifications } = await stored(id);

    return {
      id,
      idOf: (key: string) =>
        clarifications.find((asked) => asked.key === key)?.id ?? "",
    };
  };
  const historyOf = async (id: string) =>
    (await stored(id)).activities.map((entry) => [
      entry.type,
      entry.fromStatus,
      entry.toStatus,
      entry.note,
      entry.actorUserId !== null,
    ]);

  it("shows the questions, takes the answers and assesses the request again", async () => {
    const { id, idOf } = await asking(["WHERE_EXACTLY", "WATER_ACTIVE"]);
    const before = await mine(id);
    expect(before).toMatchObject({
      status: "NEEDS_INFORMATION",
      openQuestions: [
        {
          id: idOf("WHERE_EXACTLY"),
          question: "Which room is the problem in, and where in that room?",
          kind: "TEXT",
          answer: null,
        },
        {
          id: idOf("WATER_ACTIVE"),
          question: "Is water still leaking or coming in now?",
          kind: "YES_NO",
          answer: null,
        },
      ],
    });

    const after = resultOf(
      await send(id, [
        [idOf("WHERE_EXACTLY"), "  The kitchen, under the sink "],
        [idOf("WATER_ACTIVE"), "NO"],
      ]),
    );

    expect(after).toMatchObject({
      status: "TRIAGING",
      openQuestions: [],
      safetyGuidance: [],
    });
    expect(Date.parse(after.updatedAt)).toBeGreaterThan(
      Date.parse(before.updatedAt),
    );
    await work();
    expect(triage.sent.at(-1)?.text).toContain('"The kitchen, under the sink"');
    await expect(stored(id)).resolves.toMatchObject({
      status: "READY_FOR_DISPATCH",
      triageRound: 2,
      triageResults: [{ round: 1 }, { round: 2 }],
    });
    await expect(historyOf(id)).resolves.toEqual([
      ["SUBMITTED", null, "SUBMITTED", null, true],
      ["TRIAGE_STARTED", "SUBMITTED", "TRIAGING", null, false],
      ["TRIAGE_COMPLETED", "TRIAGING", "NEEDS_INFORMATION", null, false],
      ["ANSWERED", "NEEDS_INFORMATION", "TRIAGING", null, true],
      ["TRIAGE_COMPLETED", "TRIAGING", "READY_FOR_DISPATCH", null, false],
    ]);
  });

  it("asks no more questions after two rounds", async () => {
    const { id, idOf } = await asking(
      ["WHEN_STARTED"],
      ask("WHERE_EXACTLY"),
      ask("WATER_AMOUNT"),
    );
    resultOf(await send(id, [[idOf("WHEN_STARTED"), "Today"]]));
    await work();
    const { openQuestions } = await mine(id);
    expect(openQuestions).toMatchObject([
      { question: expect.stringContaining("Which room") as unknown },
    ]);

    resultOf(
      await send(
        id,
        openQuestions.map((question) => [question.id, "The kitchen"]),
      ),
    );
    await work();

    await expect(mine(id)).resolves.toMatchObject({
      status: "READY_FOR_DISPATCH",
      openQuestions: [],
    });
    expect((await stored(id)).clarifications).toHaveLength(2);
  });

  describe("with a danger", () => {
    it.each([
      {
        key: "SMELL_OF_GAS",
        answer: "YES",
        title: "Possible gas leak",
        hazard: "GAS_LEAK",
        rule: "ANSWER_SMELL_OF_GAS",
      },
      {
        key: "SMOKE_OR_BURNING",
        answer: "NOT_SURE",
        title: "Possible fire",
        hazard: "FIRE",
        rule: "ANSWER_SMOKE_OR_BURNING",
      },
      {
        key: "WHERE_EXACTLY",
        answer: "In the kitchen, there is a fire",
        title: "Possible fire",
        hazard: "FIRE",
        rule: "FIRE_OR_SMOKE",
      },
    ])(
      "makes $key answered with $answer an emergency at once",
      async ({ key, answer, title, hazard, rule }) => {
        const { id, idOf } = await asking([key]);

        const after = resultOf(await send(id, [[idOf(key), answer]]));

        expect(after).toMatchObject({
          status: "EMERGENCY",
          safetyGuidance: [{ title }],
          openQuestions: [],
        });
        const request = await stored(id);
        expect(request).toMatchObject({
          urgency: "EMERGENCY",
          hazards: [hazard],
          safetyRules: [rule],
          triageRound: 2,
          clarifications: [{ answer }],
        });
        expect((await historyOf(id)).slice(3)).toEqual([
          ["ANSWERED", null, null, null, true],
          ["SAFETY_CHECKED", "NEEDS_INFORMATION", "EMERGENCY", rule, false],
        ]);
        const [answered, checked] = request.activities.slice(3);
        expect(checked?.createdAt.getTime()).toBeGreaterThan(
          answered?.createdAt.getTime() ?? NaN,
        );
      },
    );

    it("stays an emergency, with the AI's category, whatever the AI says", async () => {
      const { id, idOf } = await asking(
        ["SMELL_OF_GAS"],
        reply({ urgency: "ROUTINE", category: "HEATING_COOLING" }),
      );
      resultOf(await send(id, [[idOf("SMELL_OF_GAS"), "YES"]]));

      await work();

      await expect(stored(id)).resolves.toMatchObject({
        status: "EMERGENCY",
        urgency: "EMERGENCY",
        category: "HEATING_COOLING",
        safetyRules: ["ANSWER_SMELL_OF_GAS"],
      });
    });

    it("needs no AI", async () => {
      const { id, idOf } = await asking(["SMELL_OF_GAS"], off);

      const after = resultOf(await send(id, [[idOf("SMELL_OF_GAS"), "YES"]]));
      expect(after.safetyGuidance).toHaveLength(1);

      await work();
      await expect(stored(id)).resolves.toMatchObject({
        status: "EMERGENCY",
        reviewReason: "AI_NOT_CONFIGURED",
      });
    });

    it.each<[string, (text: string) => Answers]>([
      ["a missing answer", () => []],
      ["an empty answer", (text) => [[text, " "]]],
      ["a long answer", (text) => [[text, "x".repeat(501)]]],
      ["an unknown question", () => [["no-id", "NO"]]],
      [
        "more answers than questions",
        (text) => [
          [text, "a"],
          [text, "b"],
        ],
      ],
    ])(
      "is not held back by %s, and can be sent again",
      async (_case, others) => {
        const { id, idOf } = await asking(["WHERE_EXACTLY", "SMELL_OF_GAS"]);
        const sent: Answers = [
          ...others(idOf("WHERE_EXACTLY")),
          [idOf("SMELL_OF_GAS"), "YES"],
        ];

        const first = resultOf(await send(id, sent));

        expect(first).toMatchObject({
          status: "EMERGENCY",
          safetyGuidance: [{ title: "Possible gas leak" }],
        });
        await expect(stored(id)).resolves.toMatchObject({
          clarifications: [
            { key: "WHERE_EXACTLY", answer: null },
            { key: "SMELL_OF_GAS", answer: "YES" },
          ],
        });
        expect(resultOf(await send(id, sent))).toEqual(first);
      },
    );

    it.each([
      ["a text that is too long", "WHERE_EXACTLY", `Fire! ${"x".repeat(600)}`],
      ["a text where YES belongs", "HOME_SECURE", "No, there is a fire"],
    ])("counts in %s, and can be sent again", async (_case, key, answer) => {
      const { id, idOf } = await asking([key]);

      const first = resultOf(await send(id, [[idOf(key), answer]]));

      expect(first).toMatchObject({
        status: "EMERGENCY",
        safetyGuidance: [{ title: "Possible fire" }],
      });
      expect(resultOf(await send(id, [[idOf(key), answer]]))).toEqual(first);
    });
  });

  describe("with a danger that comes late", () => {
    const review = async (requestId: string, urgency: string) => {
      const { updatedAt: seenUpdatedAt } = await stored(requestId);

      return graphql(home.manager, REVIEW, {
        input: { requestId, category: "APPLIANCE", urgency, seenUpdatedAt },
      });
    };
    const answerNo = async ({ id, idOf }: Awaited<ReturnType<typeof asking>>) =>
      resultOf(
        await send(id, [
          [idOf("WHERE_EXACTLY"), "The hall"],
          [idOf("SMELL_OF_GAS"), "NO"],
        ]),
      );
    const KEYS = ["WHERE_EXACTLY", "SMELL_OF_GAS"];
    type Asked = Awaited<ReturnType<typeof asking>>;

    /** How a request gets out of NEEDS_INFORMATION before the danger arrives. */
    const STATES: [
      string,
      {
        ai?: object;
        reach: (asked: Asked) => Promise<unknown>;
        status: string;
        category: string | null;
        hazards?: string[];
        kitchen: string;
      },
    ][] = [
      [
        "it is assessed again",
        {
          reach: answerNo,
          status: "TRIAGING",
          category: null,
          kitchen: "The hall",
        },
      ],
      [
        "the AI has decided",
        {
          reach: async (asked) => {
            await answerNo(asked);
            await work();
          },
          status: "READY_FOR_DISPATCH",
          category: "PLUMBING",
          kitchen: "The hall",
        },
      ],
      [
        "the AI has raised an emergency",
        {
          ai: { hazards: ["FLOODING"] },
          reach: async (asked) => {
            await answerNo(asked);
            await work();
          },
          status: "EMERGENCY",
          category: "PLUMBING",
          hazards: ["FLOODING"],
          kitchen: "The hall",
        },
      ],
      [
        "the manager has decided",
        {
          reach: ({ id }) => review(id, "ROUTINE"),
          status: "READY_FOR_DISPATCH",
          category: "APPLIANCE",
          kitchen: "The kitchen",
        },
      ],
      [
        "the manager has raised an emergency",
        {
          reach: ({ id }) => review(id, "EMERGENCY"),
          status: "EMERGENCY",
          category: "APPLIANCE",
          kitchen: "The kitchen",
        },
      ],
    ];

    it.each(STATES)(
      "raises the request for good when %s",
      async (_case, { ai, reach, status, category, hazards, kitchen }) => {
        const asked = await asking(KEYS, reply(ai));
        const { id, idOf } = asked;
        await reach(asked);
        const before = await stored(id);
        expect(before).toMatchObject({ status, category, safetyRules: [] });
        const late: Answers = [
          [idOf("WHERE_EXACTLY"), "The kitchen"],
          [idOf("SMELL_OF_GAS"), "YES"],
        ];

        const first = resultOf(await send(id, late));

        expect(first.status).toBe("EMERGENCY");
        expect(first.safetyGuidance[0]?.title).toBe("Possible gas leak");
        const after = await stored(id);
        expect(after).toMatchObject({
          status: "EMERGENCY",
          urgency: "EMERGENCY",
          category,
          reviewReason: null,
          safetyRules: ["ANSWER_SMELL_OF_GAS"],
          hazards: [...(hazards ?? []), "GAS_LEAK"],
          triageRound: before.triageRound,
          tasks: before.tasks,
        });
        // Only what was still open is stored.
        expect(after.clarifications[0]?.answer).toBe(kitchen);
        const isChanged = status !== "EMERGENCY";
        expect(after.emailTasks).toHaveLength(
          before.emailTasks.length + (isChanged ? 1 : 0),
        );
        expect((await historyOf(id)).slice(before.activities.length)).toEqual([
          ["ANSWERED", null, null, null, true],
          [
            "SAFETY_CHECKED",
            isChanged ? status : null,
            isChanged ? "EMERGENCY" : null,
            "ANSWER_SMELL_OF_GAS",
            false,
          ],
        ]);

        // The repeat changes nothing, and nobody lowers it any more.
        expect(resultOf(await send(id, late))).toEqual(first);
        expect(codeOf(await review(id, "ROUTINE"))).toBe("CONFLICT");
        await work();
        await expect(stored(id)).resolves.toMatchObject({
          status: "EMERGENCY",
          urgency: "EMERGENCY",
          category: category ?? "PLUMBING",
        });
      },
    );

    it("stands first in the manager's list", async () => {
      const { id, idOf } = await asking(["SMELL_OF_GAS"]);
      await review(id, "ROUTINE");
      await triage.submitWith(home, [reply({ urgency: "URGENT" })]);
      await work();

      resultOf(await send(id, [[idOf("SMELL_OF_GAS"), "YES"]]));

      const { items } = await read<{ items: object[] }>(home.manager, LIST);
      expect(items).toHaveLength(2);
      expect(items[0]).toEqual({
        id,
        status: "EMERGENCY",
        urgency: "EMERGENCY",
      });
    });

    it("keeps the reason why the AI has no result, and the attempts", async () => {
      let isOff = true;
      const { id, idOf } = await asking(["SMELL_OF_GAS"], () =>
        isOff ? off() : reply()(),
      );
      resultOf(await send(id, [[idOf("SMELL_OF_GAS"), "NO"]]));
      await work();

      resultOf(await send(id, [[idOf("SMELL_OF_GAS"), "YES"]]));

      await expect(stored(id)).resolves.toMatchObject({
        status: "EMERGENCY",
        reviewReason: "AI_NOT_CONFIGURED",
      });
      isOff = false;
      await triage.makeDue(id);
      await work();
      await expect(stored(id)).resolves.toMatchObject({
        status: "EMERGENCY",
        category: "PLUMBING",
        reviewReason: null,
      });
    });

    describe("during an attempt of the AI", () => {
      const OUTCOMES: [string, () => Promise<unknown>][] = [
        ["a routine result", reply({ urgency: "ROUTINE" })],
        ["new questions", ask("WHEN_STARTED")],
        ["a refusal", () => Promise.reject(new AiError("REFUSED"))],
      ];
      /** A running attempt on a request whose danger was answered with NO. */
      const running = async (outcome: () => Promise<unknown>) => {
        let end: () => void = () => undefined;
        let start: () => void = () => undefined;
        const isStarted = new Promise<void>((resolve) => {
          start = resolve;
        });
        const isEnded = new Promise<void>((resolve) => {
          end = resolve;
        });
        const { id, idOf } = await asking(["SMELL_OF_GAS"], async () => {
          start();
          await isEnded;

          return outcome();
        });
        resultOf(await send(id, [[idOf("SMELL_OF_GAS"), "NO"]]));
        const attempt = triage.worker().runNext();
        await isStarted;

        return {
          id,
          finish: async () => {
            end();
            await attempt;
          },
          answer: async () => {
            resultOf(await send(id, [[idOf("SMELL_OF_GAS"), "YES"]]));
          },
        };
      };

      it.each(OUTCOMES)(
        "stays when it ends with %s",
        async (_case, outcome) => {
          const { id, finish, answer } = await running(outcome);

          await answer();
          await finish();

          await expect(stored(id)).resolves.toMatchObject({
            status: "EMERGENCY",
            urgency: "EMERGENCY",
            safetyRules: ["ANSWER_SMELL_OF_GAS"],
            hazards: ["GAS_LEAK"],
          });
        },
      );

      it.each(
        OUTCOMES.flatMap(([name, outcome]) =>
          [true, false].map((aiFirst) => ({ name, outcome, aiFirst })),
        ),
      )(
        "wins at the same moment as $name, with the AI first: $aiFirst",
        async ({ outcome, aiFirst }) => {
          const { id, finish, answer } = await running(outcome);

          await atOnce(id, aiFirst ? [finish, answer] : [answer, finish]);

          await expect(stored(id)).resolves.toMatchObject({
            status: "EMERGENCY",
            urgency: "EMERGENCY",
            safetyRules: ["ANSWER_SMELL_OF_GAS"],
          });
        },
      );
    });
  });

  it.each<[string, (text: string, yes: string) => Answers, string[]]>([
    ["no answers", () => [], ["answers"]],
    ["a missing answer", (text) => [[text, "Here"]], ["answers"]],
    [
      "wrong values",
      (text, yes) => [
        [text, ""],
        [yes, "yes"],
      ],
      ["answers.0.answer", "answers.1.answer"],
    ],
    [
      "a question it does not have",
      (text, yes) => [
        [text, "Here"],
        [yes, "NO"],
        ["no-id", "Here"],
      ],
      ["answers.2.clarificationId"],
    ],
  ])("refuses %s and stores nothing", async (_case, answers, fields) => {
    const { id, idOf } = await asking(["WHERE_EXACTLY", "WATER_ACTIVE"]);
    const before = await stored(id);

    const body = await send(
      id,
      answers(idOf("WHERE_EXACTLY"), idOf("WATER_ACTIVE")),
    );

    expect(codeOf(body)).toBe("UNPROCESSABLE_ENTITY");
    expect(Object.keys(body.errors?.[0]?.extensions.errors ?? {})).toEqual(
      fields,
    );
    await expect(stored(id)).resolves.toEqual(before);
  });

  describe("at the limits", () => {
    const FIRE = "There is a fire";
    const filled = (length: number) =>
      `${"x".repeat(length - FIRE.length - 1)} ${FIRE}`;

    it.each<[string, (text: string) => Answers, string]>([
      [
        "4 answers",
        (text) => [
          [text, "a"],
          [text, "b"],
          [text, "c"],
          [text, FIRE],
        ],
        "answers",
      ],
      [
        "2,001 characters",
        (text) => [[text, filled(2001)]],
        "answers.0.answer",
      ],
      [
        "2,001 characters with the spaces around them",
        (text) => [[text, FIRE.padEnd(2001)]],
        "answers.0.answer",
      ],
    ])(
      "refuses %s before anything is read, also with a danger",
      async (_case, answers, field) => {
        const { id, idOf } = await asking(["WHERE_EXACTLY"]);
        const before = await stored(id);
        const reads = [
          jest.spyOn(triage.prisma(), "$transaction"),
          jest.spyOn(triage.prisma().user, "findUnique"),
        ];

        const body = await send(id, answers(idOf("WHERE_EXACTLY")));

        const calls = reads.map((read) => read.mock.calls.length);
        reads.forEach((read) => read.mockRestore());
        expect(codeOf(body)).toBe("UNPROCESSABLE_ENTITY");
        expect(Object.keys(body.errors?.[0]?.extensions.errors ?? {})).toEqual([
          field,
        ]);
        expect(calls).toEqual([0, 0]);
        await expect(stored(id)).resolves.toEqual(before);
      },
    );

    it("reads 2,000 characters for a danger, up to the end", async () => {
      const { id, idOf } = await asking(["WHERE_EXACTLY"]);

      const body = await send(id, [[idOf("WHERE_EXACTLY"), filled(2000)]]);

      expect(resultOf(body)).toMatchObject({
        status: "EMERGENCY",
        safetyGuidance: [{ title: "Possible fire" }],
      });
    });

    it("refuses 600 characters without a danger", async () => {
      const { id, idOf } = await asking(["WHERE_EXACTLY"]);
      const before = await stored(id);

      const body = await send(id, [[idOf("WHERE_EXACTLY"), "x".repeat(600)]]);

      expect(codeOf(body)).toBe("UNPROCESSABLE_ENTITY");
      expect(body.errors?.[0]?.extensions.errors).toEqual({
        "answers.0.answer": ["Answer with 1 to 500 characters."],
      });
      await expect(stored(id)).resolves.toEqual(before);
    });
  });

  describe("sent again", () => {
    it.each(["NO", "YES"])(
      "stores one round when %s arrives five times at once",
      async (answer) => {
        const { id, idOf } = await asking(["SMELL_OF_GAS"]);
        const call = () => send(id, [[idOf("SMELL_OF_GAS"), answer]]);

        const results = await atOnce(id, [call, call, call, call, call]);

        const [first, ...others] = results.map(resultOf);
        for (const other of others) expect(other).toEqual(first);
        const request = await stored(id);
        expect(request.triageRound).toBe(2);
        expect(request.tasks).toHaveLength(2);
        expect(request.emailTasks).toHaveLength(answer === "YES" ? 1 : 0);
        expect(
          request.activities.filter(({ type }) => type === "ANSWERED"),
        ).toHaveLength(1);
      },
    );

    it("returns the next questions when the AI has asked again meanwhile", async () => {
      const { id, idOf } = await asking(["WHEN_STARTED"], ask("WHERE_EXACTLY"));
      const answers: Answers = [[idOf("WHEN_STARTED"), "Today"]];
      resultOf(await send(id, answers));
      await work();

      const again = resultOf(await send(id, answers));

      expect(again).toEqual(await mine(id));
      expect(again.openQuestions).toHaveLength(1);
      expect((await stored(id)).triageRound).toBe(2);
    });

    it("refuses other answers than the first", async () => {
      const { id, idOf } = await asking(["WHEN_STARTED"]);
      resultOf(await send(id, [[idOf("WHEN_STARTED"), "Today"]]));

      const body = await send(id, [[idOf("WHEN_STARTED"), "Yesterday"]]);

      expect(codeOf(body)).toBe("CONFLICT");
      expect((await stored(id)).clarifications).toMatchObject([
        { answer: "Today" },
      ]);
    });
  });

  it("belongs to the tenant of the request, while they rent the unit", async () => {
    const { id, idOf } = await asking(["SMELL_OF_GAS"]);
    const other = await household("House B");
    const before = await stored(id);
    const answers: Answers = [[idOf("SMELL_OF_GAS"), "YES"]];

    expect(codeOf(await send(id, answers, other.tenant))).toBe("NOT_FOUND");
    expect(codeOf(await send(id, answers, home.manager))).toBe("FORBIDDEN");
    await triage.moveOut(home.tenant, home.unit);
    expect(codeOf(await send(id, answers))).toBe("NOT_FOUND");

    await expect(stored(id)).resolves.toEqual(before);
  });

  it("does not wait for the row of another tenant's request", async () => {
    const { id, idOf } = await asking(["SMELL_OF_GAS"]);
    const other = await household("House B");

    const body = await triage.prisma().$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM maintenance_requests WHERE id = ${id}::uuid FOR UPDATE`;

      return Promise.race([
        send(id, [[idOf("SMELL_OF_GAS"), "YES"]], other.tenant),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
      ]);
    });

    expect(body && codeOf(body)).toBe("NOT_FOUND");
  });

  it.each([
    ["no danger", "WHERE_EXACTLY", "zz-my-answer", false],
    ["a danger", "WHERE_EXACTLY", "A fire, zz-my-answer", true],
    ["a confirmed danger", "SMELL_OF_GAS", "YES", true],
  ])(
    "stores nothing and logs only that there was %s when the database refuses the write",
    async (_case, key, answer, danger) => {
      const { id, idOf } = await asking([key]);
      // The task of the next round exists already, so its unique key is taken.
      await triage.prisma().scheduledTask.create({
        data: {
          type: "TRIAGE_REQUEST",
          requestId: id,
          dedupeKey: `triage:${id}:2`,
          completedAt: new Date(),
        },
      });
      const before = await stored(id);

      const body = await send(id, [[idOf(key), answer]]);

      expect(body.errors).toBeDefined();
      await expect(stored(id)).resolves.toEqual(before);
      expect(triage.logged).toContainEqual({
        message: "Could not store the answers of a tenant",
        requestId: id,
        danger,
        error: "PrismaClientKnownRequestError",
        code: "P2002",
      });
      const output = JSON.stringify([triage.logged, body]);
      for (const secret of ["zz-my-answer", "FIRE_OR_SMOKE", "ANSWER_SMELL"]) {
        expect(output).not.toContain(secret);
      }
    },
  );

  // A bare YES says nothing as long as its question could not be read.
  it.each([
    ["There is a fire", true],
    ["YES", "unknown"],
  ])(
    "logs the danger of %s without a database as %s",
    async (answer, danger) => {
      const { id, idOf } = await asking(["SMELL_OF_GAS"]);
      const transaction = jest
        .spyOn(triage.prisma(), "$transaction")
        .mockRejectedValueOnce(new Error("unreachable"));

      const body = await send(id, [[idOf("SMELL_OF_GAS"), answer]]);

      transaction.mockRestore();
      expect(body.errors).toBeDefined();
      expect(triage.logged).toContainEqual({
        message: "Could not store the answers of a tenant",
        requestId: id,
        danger,
        error: "Error",
      });
    },
  );
});
