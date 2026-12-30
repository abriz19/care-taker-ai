import "reflect-metadata";

import { randomUUID } from "node:crypto";

import {
  codeOf,
  createHarness,
  HOUR,
  inputFor,
  MANAGED_REQUEST,
  MANAGED_REQUESTS,
  MY_REQUEST,
  MY_REQUESTS,
  SUBMIT,
  type PageResult,
  type RequestResult,
} from "./maintenance-request.fixtures";

const DAY = 24 * HOUR;
const MINUTE = 60 * 1000;

/** AC1, AC3, AC4, AC5, AC9 and the field limits of contract C2, over GraphQL. */
describe("maintenance request contract", () => {
  const harness = createHarness();
  const { createUnit, rent, household, graphql, read, submit } = harness;

  let manager: string;
  let tenant: string;
  let unit: string;

  beforeAll(harness.start);
  beforeEach(async () => {
    ({ manager, tenant, unit } = await household("House A"));
  });
  afterEach(harness.cleanUp);
  afterAll(harness.stop);

  const send = (change: object) =>
    graphql(tenant, SUBMIT, { input: inputFor(unit, change) });

  const stored = () =>
    harness.prisma().maintenanceRequest.count({ where: { unitId: unit } });

  const at = (offset: number) => new Date(Date.now() + offset).toISOString();

  /** The same instant written with a UTC offset, as a client in that zone would. */
  const inZone = (time: number, hours: number) => {
    const shifted = new Date(time + hours * HOUR).toISOString().slice(0, -1);
    const sign = hours < 0 ? "-" : "+";

    return `${shifted}${sign}${String(Math.abs(hours)).padStart(2, "0")}:00`;
  };

  describe("reading back", () => {
    it("returns null for the optional fields that were left out", async () => {
      const {
        accessInstructions: _access,
        contactEmail: _email,
        ...input
      } = inputFor(unit, { permissionToEnter: false });

      const submitted = await read<RequestResult>(tenant, SUBMIT, { input });

      expect(submitted).toMatchObject({
        accessInstructions: null,
        contactEmail: null,
        permissionToEnter: false,
      });
      await expect(
        read(tenant, MY_REQUEST, { id: submitted.id }),
      ).resolves.toEqual(submitted);
    });

    it("keeps line breaks and non-Latin text, for the tenant and the manager", async () => {
      const content = {
        description:
          "Tap drips.\nSeit gestern — 水漏れ 🚰 <b>'; DROP TABLE x;--",
        accessInstructions: "Code 1234#\nSecond door",
        contactName: "Zoë Ñúñez-O'Brien",
        contactPhone: "(555) 010-0199",
      };

      const { id } = await submit(tenant, unit, content);

      await expect(read(tenant, MY_REQUEST, { id })).resolves.toMatchObject(
        content,
      );
      await expect(
        read(manager, MANAGED_REQUEST, { id }),
      ).resolves.toMatchObject({
        ...content,
        permissionToEnter: true,
        contactEmail: "alexandra@example.test",
        unit: {
          id: unit,
          propertyName: "House A",
          propertyAddress: "1 Secret Street, House A",
        },
      });
    });

    it("returns windows from other time zones as the same instants, earliest first", async () => {
      const early = Date.now() + 2 * DAY;
      const late = Date.now() + 3 * DAY;

      const { visitWindows } = await submit(tenant, unit, {
        visitWindows: [
          { startsAt: inZone(late, -11), endsAt: inZone(late + HOUR, -11) },
          // Different zones at both ends, as across a clock change.
          { startsAt: inZone(early, 14), endsAt: inZone(early + HOUR, 2) },
        ],
      });

      expect(visitWindows).toEqual(
        [early, late].map((start) => ({
          startsAt: new Date(start).toISOString(),
          endsAt: new Date(start + HOUR).toISOString(),
        })),
      );
    });
  });

  describe("field limits", () => {
    const email254 = `${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(57)}.com`;
    const email255 = email254.replace("@", "@b");

    it.each<[string, object]>([
      ["a 3 character description", { description: "abc" }],
      ["a 2000 character description", { description: "x".repeat(2000) }],
      [
        "2000 characters plus surrounding space",
        { description: `  ${"x".repeat(2000)}\n ` },
      ],
      [
        "500 characters of access instructions",
        { accessInstructions: "x".repeat(500) },
      ],
      ["empty access instructions", { accessInstructions: "" }],
      ["a 1 character name", { contactName: "A" }],
      ["a 100 character name", { contactName: "x".repeat(100) }],
      ["a 5 character phone", { contactPhone: "12345" }],
      ["a 30 character phone", { contactPhone: "1".repeat(30) }],
      ["a 254 character email", { contactEmail: email254 }],
      [
        "all seven hazard boxes",
        {
          reportedHazards: [
            "GAS_LEAK",
            "CARBON_MONOXIDE",
            "FIRE",
            "ELECTRICAL",
            "FLOODING",
            "SEWAGE",
            "STRUCTURAL",
          ],
        },
      ],
    ])("accepts %s", async (_name, change) => {
      const { errors } = await send(change);

      expect(errors).toBeUndefined();
      await expect(stored()).resolves.toBe(1);
    });

    it.each<[string, object, string]>([
      ["a 2 character description", { description: "ab" }, "description"],
      ["a description of spaces", { description: "      " }, "description"],
      ["2 characters inside spaces", { description: "  ab  " }, "description"],
      [
        "a 2001 character description",
        { description: "x".repeat(2001) },
        "description",
      ],
      [
        "a description far over the limit",
        { description: "x".repeat(95_000) },
        "description",
      ],
      [
        "a NUL in the description",
        { description: "Tap\u0000drips" },
        "description",
      ],
      [
        "half a surrogate pair",
        { description: "Tap \uD83D drips" },
        "description",
      ],
      [
        "501 characters of access instructions",
        { accessInstructions: "x".repeat(501) },
        "accessInstructions",
      ],
      [
        "a NUL in the access instructions",
        { accessInstructions: "a\u0000" },
        "accessInstructions",
      ],
      ["a blank name", { contactName: "  " }, "contactName"],
      ["a 101 character name", { contactName: "x".repeat(101) }, "contactName"],
      ["a 4 character phone", { contactPhone: "1234" }, "contactPhone"],
      [
        "a 31 character phone",
        { contactPhone: "1".repeat(31) },
        "contactPhone",
      ],
      ["letters in the phone", { contactPhone: "555 CALL" }, "contactPhone"],
      ["a 255 character email", { contactEmail: email255 }, "contactEmail"],
      ["an email without @", { contactEmail: "alexandra" }, "contactEmail"],
      ["an empty email", { contactEmail: "" }, "contactEmail"],
      [
        "a repeated hazard box",
        { reportedHazards: ["FIRE", "FIRE"] },
        "reportedHazards",
      ],
      [
        "a fourth photo",
        { photoUploadIds: Array.from({ length: 4 }, () => randomUUID()) },
        "photoUploadIds",
      ],
      [
        "the same photo twice",
        {
          photoUploadIds: [
            "3f0f5f0e-6c3b-4f0e-9d39-0d6a5b1f7a11",
            "3F0F5F0E-6C3B-4F0E-9D39-0D6A5B1F7A11",
          ],
        },
        "photoUploadIds",
      ],
      [
        "a photo id that is not a UUID",
        { photoUploadIds: ["../1"] },
        "photoUploadIds",
      ],
      ["no visit window", { visitWindows: [] }, "visitWindows"],
      [
        "a submission id that is not a UUID",
        { submissionId: "1" },
        "submissionId",
      ],
      ["a unit id that is not a UUID", { unitId: "1" }, "unitId"],
    ])("refuses %s and names the field", async (_name, change, field) => {
      const { errors } = await send(change);

      expect(errors?.[0]?.extensions.code).toBe("UNPROCESSABLE_ENTITY");
      expect(Object.keys(errors?.[0]?.extensions.errors ?? {})).toContain(
        field,
      );
      await expect(stored()).resolves.toBe(0);
    });

    it.each<[string, object]>([
      ["an unknown hazard", { reportedHazards: ["LAVA"] }],
      ["a null description", { description: null }],
      ["a numeric phone", { contactPhone: 5550100 }],
      ["a status chosen by the client", { status: "READY_FOR_DISPATCH" }],
      ["a tenant chosen by the client", { tenantUserId: randomUUID() }],
      ["an urgency chosen by the client", { urgency: "ROUTINE" }],
    ])("refuses %s before it reaches the handler", async (_name, change) => {
      const { errors, data } = await send(change);

      expect(errors).toBeDefined();
      expect(data ?? null).toBeNull();
      await expect(stored()).resolves.toBe(0);
    });
  });

  describe("visit windows", () => {
    // Offsets from the moment of the call, with a minute of slack for the run.
    it.each<[string, () => [string, string][]]>([
      [
        "one that started before now and ends in a minute",
        () => [[at(-HOUR), at(MINUTE)]],
      ],
      [
        "one that starts just under 60 days ahead",
        () => [[at(60 * DAY - MINUTE), at(60 * DAY + HOUR)]],
      ],
      [
        "one of exactly 24 hours",
        () => {
          const start = Date.now() + DAY;
          return [
            [
              new Date(start).toISOString(),
              new Date(start + DAY).toISOString(),
            ],
          ];
        },
      ],
      [
        "five",
        () => [1, 2, 3, 4, 5].map((n) => [at(n * DAY), at(n * DAY + HOUR)]),
      ],
    ])("accepts %s", async (_name, windows) => {
      const { errors } = await send({
        visitWindows: windows().map(([startsAt, endsAt]) => ({
          startsAt,
          endsAt,
        })),
      });

      expect(errors).toBeUndefined();
    });

    it.each<[string, () => [string, string][], string]>([
      [
        "six",
        () => [1, 2, 3, 4, 5, 6].map((n) => [at(n * DAY), at(n * DAY + HOUR)]),
        "visitWindows",
      ],
      [
        "one that ended a second ago",
        () => [[at(-HOUR), at(-1000)]],
        "visitWindows.0.endsAt",
      ],
      [
        "one that ends when it starts",
        () => {
          const time = at(DAY);
          return [[time, time]];
        },
        "visitWindows.0.endsAt",
      ],
      [
        "one that ends before it starts",
        () => [[at(2 * DAY), at(DAY)]],
        "visitWindows.0.endsAt",
      ],
      [
        "one that starts just over 60 days ahead",
        () => [[at(60 * DAY + MINUTE), at(60 * DAY + HOUR)]],
        "visitWindows.0.startsAt",
      ],
      [
        "one a millisecond over 24 hours",
        () => {
          const start = Date.now() + DAY;
          return [
            [
              new Date(start).toISOString(),
              new Date(start + DAY + 1).toISOString(),
            ],
          ];
        },
        "visitWindows.0.endsAt",
      ],
      [
        "a bad second window after a good one",
        () => [
          [at(DAY), at(DAY + HOUR)],
          [at(-2 * HOUR), at(-HOUR)],
        ],
        "visitWindows.1.endsAt",
      ],
      [
        "a time that is not a date",
        () => [["tomorrow", at(DAY)]],
        "visitWindows.0.startsAt",
      ],
    ])("refuses %s", async (_name, windows, field) => {
      const { errors } = await send({
        visitWindows: windows().map(([startsAt, endsAt]) => ({
          startsAt,
          endsAt,
        })),
      });

      expect(errors?.[0]?.extensions.code).toBe("UNPROCESSABLE_ENTITY");
      expect(Object.keys(errors?.[0]?.extensions.errors ?? {})).toContain(
        field,
      );
      await expect(stored()).resolves.toBe(0);
    });
  });

  describe("emergencies", () => {
    it.each<[string, string]>([
      ["GAS_LEAK", "Possible gas leak"],
      ["CARBON_MONOXIDE", "Possible carbon monoxide"],
      ["FIRE", "Possible fire"],
      ["ELECTRICAL", "Electrical danger"],
      ["FLOODING", "Serious water problem"],
      ["SEWAGE", "Sewage in the home"],
      ["STRUCTURAL", "Possible structural damage"],
    ])("answers the %s box with its guidance", async (hazard, title) => {
      const submitted = await submit(tenant, unit, {
        reportedHazards: [hazard],
      });

      expect(submitted.status).toBe("EMERGENCY");
      expect(submitted.safetyGuidance.map((entry) => entry.title)).toEqual([
        title,
      ]);
      expect(submitted.safetyGuidance[0]?.steps.length).toBeGreaterThan(0);
    });

    it.each([
      "I can smell gas in the kitchen.",
      "The carbon monoxide alarm is going off.",
      "There are sparks coming from the socket.",
      "Water is pouring through the ceiling.",
      "Sewage is coming up through the shower drain.",
      "Part of the ceiling has collapsed.",
      "FIRE!!!",
    ])("answers %j with an emergency and guidance", async (description) => {
      const submitted = await submit(tenant, unit, { description });

      expect(submitted.status).toBe("EMERGENCY");
      expect(submitted.safetyGuidance.length).toBeGreaterThan(0);
    });

    it("merges a description and a box, and lists each guidance once, most urgent first", async () => {
      const { id, safetyGuidance } = await submit(tenant, unit, {
        description: "Fire",
        reportedHazards: ["FIRE", "GAS_LEAK"],
      });

      expect(safetyGuidance.map(({ title }) => title)).toEqual([
        "Possible gas leak",
        "Possible fire",
      ]);
      await expect(
        read(manager, MANAGED_REQUEST, { id }),
      ).resolves.toMatchObject({
        urgency: "EMERGENCY",
        hazards: ["FIRE", "GAS_LEAK"],
        safetyRules: ["FIRE_OR_SMOKE", "REPORTED_FIRE", "REPORTED_GAS_LEAK"],
      });
    });

    it("shows guidance only while the status is EMERGENCY", async () => {
      const { id } = await submit(tenant, unit, {
        reportedHazards: ["GAS_LEAK"],
      });
      await harness.prisma().maintenanceRequest.update({
        where: { id },
        data: { status: "READY_FOR_DISPATCH" },
      });

      await expect(read(tenant, MY_REQUEST, { id })).resolves.toMatchObject({
        safetyGuidance: [],
      });
    });
  });

  describe("repeated submit", () => {
    it("returns the first request after its visit window has passed", async () => {
      const input = inputFor(unit, {
        visitWindows: [{ startsAt: at(-HOUR), endsAt: at(1500) }],
      });
      const first = await read<RequestResult>(tenant, SUBMIT, { input });
      await new Promise((resolve) => setTimeout(resolve, 1700));

      await expect(read(tenant, SUBMIT, { input })).resolves.toEqual(first);
      await expect(stored()).resolves.toBe(1);
    });

    it("stores a new request with guidance when the repeat now reports a hazard", async () => {
      const input = inputFor(unit);
      const first = await read<RequestResult>(tenant, SUBMIT, { input });

      const second = await read<RequestResult>(tenant, SUBMIT, {
        input: { ...input, reportedHazards: ["GAS_LEAK"] },
      });

      expect(second.id).not.toBe(first.id);
      expect(second).toMatchObject({
        status: "EMERGENCY",
        safetyGuidance: [{ title: "Possible gas leak" }],
      });
      await expect(read(tenant, MY_REQUEST, { id: first.id })).resolves.toEqual(
        first,
      );
    });

    it("treats an upper-case copy of the ids as the same form", async () => {
      const input = inputFor(unit);
      const first = await read<RequestResult>(tenant, SUBMIT, { input });

      await expect(
        read(tenant, SUBMIT, {
          input: {
            ...input,
            submissionId: input.submissionId.toUpperCase(),
            unitId: unit.toUpperCase(),
          },
        }),
      ).resolves.toEqual(first);
      await expect(stored()).resolves.toBe(1);
    });

    it("stores a new request when the repeat names another rented unit", async () => {
      const other = await createUnit(manager, "House B");
      await rent(tenant, other);
      const input = inputFor(unit);
      const first = await read<RequestResult>(tenant, SUBMIT, { input });

      const second = await read<RequestResult>(tenant, SUBMIT, {
        input: { ...input, unitId: other },
      });

      expect(second.id).not.toBe(first.id);
      expect(second).toMatchObject({ unit: { id: other } });
    });

    it("keeps simultaneous submits that differ apart, and their copies as one", async () => {
      const calm = inputFor(unit);
      const danger = { ...calm, description: "Fire" };

      const results = await Promise.all(
        Array.from({ length: 8 }, (_, n) =>
          read<RequestResult>(tenant, SUBMIT, {
            input: n % 2 ? danger : calm,
          }),
        ),
      );

      const distinct = new Set(results.map((result) => JSON.stringify(result)));
      expect(distinct.size).toBe(2);
      expect(results[1]).toMatchObject({
        status: "EMERGENCY",
        safetyGuidance: [{ title: "Possible fire" }],
      });
      await expect(stored()).resolves.toBe(2);
      await expect(
        harness.prisma().activityLog.count({
          where: { request: { unitId: unit } },
        }),
      ).resolves.toBe(3);
    });

    it("creates a second request for a new submission id with the same content", async () => {
      await submit(tenant, unit);
      await submit(tenant, unit);

      await expect(stored()).resolves.toBe(2);
    });
  });

  /** One form with two boxes and two visits, at fixed instants. */
  const formAt = (start: number) => {
    const visit = (from: number, zone = 0) => ({
      startsAt: inZone(from, zone),
      endsAt: inZone(from + HOUR, zone),
    });

    return {
      visit,
      input: inputFor(unit, {
        reportedHazards: ["SEWAGE", "FLOODING"],
        visitWindows: [visit(start), visit(start + 5 * HOUR)],
      }),
    };
  };

  describe("the same form again", () => {
    const start = Date.now() + DAY;

    it.each<[string, (form: ReturnType<typeof formAt>) => object]>([
      [
        "its lists reordered",
        ({ input }) => ({
          reportedHazards: [...input.reportedHazards].reverse(),
          visitWindows: [...input.visitWindows].reverse(),
        }),
      ],
      [
        "its ids in upper case",
        ({ input }) => ({
          submissionId: input.submissionId.toUpperCase(),
          unitId: input.unitId.toUpperCase(),
        }),
      ],
      [
        "the same instants in other time zones",
        ({ visit }) => ({
          visitWindows: [visit(start, 14), visit(start + 5 * HOUR, -11)],
        }),
      ],
      [
        "space around its texts",
        ({ input }) => ({
          description: `  ${input.description}\n`,
          accessInstructions: ` ${input.accessInstructions} `,
          contactName: `\t${input.contactName} `,
        }),
      ],
    ])("is one request with %s", async (_name, change) => {
      const form = formAt(start);
      const again = { ...form.input, ...change(form) };

      const results = await Promise.all(
        [form.input, again, form.input, again].map((input) =>
          read<RequestResult>(tenant, SUBMIT, { input }),
        ),
      );
      const later = await read<RequestResult>(tenant, SUBMIT, { input: again });

      for (const result of results) expect(result).toEqual(later);
      await expect(stored()).resolves.toBe(1);
    });

    it("is one request with optional fields left out or sent as null", async () => {
      const {
        accessInstructions: _access,
        contactEmail: _email,
        ...input
      } = inputFor(unit);

      const first = await read<RequestResult>(tenant, SUBMIT, { input });

      await expect(
        read(tenant, SUBMIT, {
          input: { ...input, accessInstructions: null, contactEmail: null },
        }),
      ).resolves.toEqual(first);
    });

    it.each<[string, (form: ReturnType<typeof formAt>) => object]>([
      ["description", () => ({ description: "The kitchen tap leaks." })],
      [
        "letter case of the description",
        () => ({ description: "The Kitchen tap drips." }),
      ],
      ["ticked boxes", () => ({ reportedHazards: ["SEWAGE"] })],
      [
        "visit start",
        ({ visit }) => ({
          visitWindows: [visit(start + 1), visit(start + 5 * HOUR)],
        }),
      ],
      ["number of visits", ({ visit }) => ({ visitWindows: [visit(start)] })],
      [
        "a visit sent twice",
        ({ visit }) => ({
          visitWindows: [visit(start), visit(start), visit(start + 5 * HOUR)],
        }),
      ],
      ["permission to enter", () => ({ permissionToEnter: false })],
      ["access instructions", () => ({ accessInstructions: "Ring twice." })],
      ["contact name", () => ({ contactName: "Alex Example" })],
      ["contact phone", () => ({ contactPhone: "+1 555 010 0198" })],
      ["contact email", () => ({ contactEmail: "alex@example.test" })],
      ["removed email", () => ({ contactEmail: null })],
    ])("is a new request after a changed %s", async (_name, change) => {
      const form = formAt(start);
      const first = await read<RequestResult>(tenant, SUBMIT, {
        input: form.input,
      });

      const second = await read<RequestResult>(tenant, SUBMIT, {
        input: { ...form.input, ...change(form) },
      });

      expect(second.id).not.toBe(first.id);
      await expect(stored()).resolves.toBe(2);
    });

    it("is a new request when text moves from one field to the next", async () => {
      const input = inputFor(unit, {
        accessInstructions: "Gate code 12",
        contactName: "Alex",
      });
      const first = await read<RequestResult>(tenant, SUBMIT, { input });

      const second = await read<RequestResult>(tenant, SUBMIT, {
        input: {
          ...input,
          accessInstructions: "Gate code 1",
          contactName: "2Alex",
        },
      });

      expect(second.id).not.toBe(first.id);
    });

    it.each<[string, object]>([
      ["a dangerous description", { description: "I can smell gas." }],
      ["a ticked box", { reportedHazards: ["GAS_LEAK"] }],
    ])("answers %s added to it with guidance", async (_name, danger) => {
      const input = inputFor(unit);
      await read(tenant, SUBMIT, { input });

      await expect(
        read(tenant, SUBMIT, { input: { ...input, ...danger } }),
      ).resolves.toMatchObject({
        status: "EMERGENCY",
        safetyGuidance: [{ title: "Possible gas leak" }],
      });
      await expect(stored()).resolves.toBe(2);
    });

    it("is one emergency when its visits could not be used, until one of them changes", async () => {
      const past = [at(-2 * HOUR), at(-HOUR)] as const;
      const input = inputFor(unit, {
        description: "Fire",
        visitWindows: [{ startsAt: past[0], endsAt: past[1] }],
      });

      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          read<RequestResult>(tenant, SUBMIT, { input }),
        ),
      );
      for (const result of results) expect(result).toEqual(results[0]);
      await expect(stored()).resolves.toBe(1);

      // Left out of the row, but still part of what the tenant sent.
      await read(tenant, SUBMIT, {
        input: { ...input, visitWindows: [] },
      });
      await expect(stored()).resolves.toBe(2);
    });
  });

  describe("an emergency with visits that cannot be used", () => {
    type Times = [string, string][];
    const good = (): [string, string] => [at(DAY), at(DAY + HOUR)];

    // What is sent, and the positions of the visits that may be kept.
    const cases: [string, () => Times, number[]][] = [
      ["no visit", () => [], []],
      ["a past visit", () => [[at(-2 * HOUR), at(-HOUR)]], []],
      ["a visit that just ended", () => [[at(-HOUR), at(-1000)]], []],
      [
        "a visit too far ahead",
        () => [[at(60 * DAY + MINUTE), at(60 * DAY + HOUR)]],
        [],
      ],
      ["a visit that is too long", () => [[at(DAY), at(2 * DAY + MINUTE)]], []],
      ["a reversed visit", () => [[at(2 * DAY), at(DAY)]], []],
      [
        "a visit without length",
        () => {
          const time = at(DAY);
          return [[time, time]];
        },
        [],
      ],
      [
        "a past visit and a usable one",
        () => [[at(-2 * HOUR), at(-HOUR)], good()],
        [1],
      ],
      [
        "five visits of which two are usable",
        () => [
          [at(-2 * HOUR), at(-HOUR)],
          [at(-HOUR), at(HOUR)],
          [at(61 * DAY), at(61 * DAY + HOUR)],
          [at(60 * DAY - MINUTE), at(60 * DAY + HOUR)],
          [at(3 * DAY), at(2 * DAY)],
        ],
        [1, 3],
      ],
    ];
    const dangers: [string, object][] = [
      ["text", { description: "I can smell gas." }],
      ["a ticked box", { reportedHazards: ["GAS_LEAK"] }],
    ];
    const windowsOf = (times: Times) =>
      times.map(([startsAt, endsAt]) => ({ startsAt, endsAt }));

    describe.each(dangers)("reported by %s", (_name, danger) => {
      it.each(cases)("is stored with %s", async (_case, times, kept) => {
        const windows = windowsOf(times());

        const submitted = await submit(tenant, unit, {
          ...danger,
          visitWindows: windows,
        });

        const expected = kept.map((index) => windows[index]);
        expect(submitted).toMatchObject({
          status: "EMERGENCY",
          safetyGuidance: [{ title: "Possible gas leak" }],
        });
        expect(submitted.visitWindows).toEqual(expected);
        await expect(
          read(manager, MANAGED_REQUEST, { id: submitted.id }),
        ).resolves.toMatchObject({
          status: "EMERGENCY",
          visitWindows: expected,
        });
      });
    });

    it.each(cases)("is refused without a danger: %s", async (_case, times) => {
      const { errors } = await send({ visitWindows: windowsOf(times()) });

      expect(errors?.[0]?.extensions.code).toBe("UNPROCESSABLE_ENTITY");
      await expect(stored()).resolves.toBe(0);
    });

    it("is refused when the danger is denied in the text", async () => {
      const { errors } = await send({
        description: "There is no smell of gas, the tap just drips.",
        visitWindows: [],
      });

      expect(errors?.[0]?.extensions.code).toBe("UNPROCESSABLE_ENTITY");
      await expect(stored()).resolves.toBe(0);
    });

    it.each<[string, () => object[]]>([
      [
        "six visits",
        () => Array.from({ length: 6 }, () => windowsOf([good()])[0] as object),
      ],
      [
        "a time without an offset",
        () => [{ startsAt: "2030-01-01T09:00:00", endsAt: at(DAY) }],
      ],
      [
        "a time that is not a date",
        () => [{ startsAt: "tomorrow", endsAt: at(DAY) }],
      ],
    ])("is still refused with %s", async (_name, windows) => {
      const { errors } = await send({
        description: "Fire",
        visitWindows: windows(),
      });

      expect(errors?.[0]?.extensions.code).toBe("UNPROCESSABLE_ENTITY");
      await expect(stored()).resolves.toBe(0);
    });

    it("gives no way into a unit that is not the tenant's", async () => {
      const other = await household("House B");

      for (const unitId of [other.unit, randomUUID()]) {
        const body = await graphql(tenant, SUBMIT, {
          input: inputFor(unitId, { description: "Fire", visitWindows: [] }),
        });
        expect(codeOf(body)).toBe("NOT_FOUND");
      }
      await expect(
        harness.prisma().maintenanceRequest.count({
          where: { unitId: other.unit },
        }),
      ).resolves.toBe(0);
    });

    it("gives no way back after the tenancy ended", async () => {
      await harness.moveOut(tenant, unit);

      const body = await graphql(tenant, SUBMIT, {
        input: inputFor(unit, { description: "Fire", visitWindows: [] }),
      });

      expect(codeOf(body)).toBe("NOT_FOUND");
      await expect(stored()).resolves.toBe(0);
    });
  });

  describe("visit time formats", () => {
    it.each(["Z", "+00:00", "+0000"])(
      "accepts the offset %s",
      async (offset) => {
        const start = new Date(Date.now() + DAY).toISOString().slice(0, -1);
        const end = new Date(Date.now() + DAY + HOUR)
          .toISOString()
          .slice(0, -1);

        const { visitWindows } = await submit(tenant, unit, {
          visitWindows: [
            { startsAt: `${start}${offset}`, endsAt: `${end}${offset}` },
          ],
        });

        expect(visitWindows).toEqual([
          { startsAt: `${start}Z`, endsAt: `${end}Z` },
        ]);
      },
    );

    it("refuses a time without an offset written into the query itself", async () => {
      const body = await graphql(
        tenant,
        `mutation { submitMaintenanceRequest(input: {
          submissionId: "${randomUUID()}", unitId: "${unit}",
          description: "The tap drips.", photoUploadIds: [], reportedHazards: [],
          permissionToEnter: true,
          contactName: "Alex", contactPhone: "555 0100",
          visitWindows: [{ startsAt: "2030-01-01T09:00:00", endsAt: "2030-01-01T10:00:00Z" }]
        }) { id } }`,
      );

      expect(codeOf(body)).toBe("UNPROCESSABLE_ENTITY");
      expect(body.errors?.[0]?.extensions.errors).toHaveProperty([
        "visitWindows.0.startsAt",
      ]);
      await expect(stored()).resolves.toBe(0);
    });
  });

  describe("lists", () => {
    const seed = async (rows: object[]) => {
      const user = await harness
        .prisma()
        .user.findUniqueOrThrow({ where: { firebaseUid: tenant } });
      const data = rows.map((row) => ({
        id: randomUUID(),
        unitId: unit,
        tenantUserId: user.id,
        submissionId: randomUUID(),
        description: "The kitchen tap drips.",
        permissionToEnter: true,
        contactName: "Test Tenant",
        contactPhone: "555 0100",
        hazards: [],
        safetyRules: [],
        ...row,
      }));
      await harness.prisma().maintenanceRequest.createMany({ data });

      return data.map(({ id }) => id);
    };

    const list = (variables: object = {}) =>
      read<PageResult>(manager, MANAGED_REQUESTS, variables);
    const idsOf = ({ items }: PageResult) => items.map(({ id }) => id);

    it("orders by every status in turn, across two properties", async () => {
      const other = await createUnit(manager, "House B");
      const [ready, needs, submitted, triaging, emergency] = await seed([
        { status: "READY_FOR_DISPATCH", urgency: "EMERGENCY" },
        { status: "NEEDS_INFORMATION" },
        { status: "SUBMITTED", unitId: other },
        { status: "TRIAGING" },
        { status: "EMERGENCY", urgency: "EMERGENCY", unitId: other },
      ]);

      expect(idsOf(await list())).toEqual([
        emergency,
        triaging,
        submitted,
        needs,
        ready,
      ]);
    });

    it("orders equal status, urgency and time by id, the same on every read", async () => {
      const createdAt = new Date();
      const ids = await seed(Array.from({ length: 30 }, () => ({ createdAt })));

      const pages = [await list({ page: 1 }), await list({ page: 2 })];

      expect(pages.flatMap(idsOf)).toEqual([...ids].sort());
    });

    it("filters by each status and urgency alone and pages the filtered rows", async () => {
      await seed([
        ...Array.from({ length: 26 }, () => ({
          status: "TRIAGING",
          urgency: "ROUTINE",
        })),
        { status: "NEEDS_INFORMATION", urgency: "URGENT" },
        { status: "READY_FOR_DISPATCH", urgency: "URGENT" },
      ]);
      const count = async (filter: object) =>
        (await list({ filter })).totalCount;

      await expect(count({ status: "TRIAGING" })).resolves.toBe(26);
      await expect(count({ status: "NEEDS_INFORMATION" })).resolves.toBe(1);
      await expect(count({ status: "READY_FOR_DISPATCH" })).resolves.toBe(1);
      await expect(count({ status: "EMERGENCY" })).resolves.toBe(0);
      await expect(count({ urgency: "URGENT" })).resolves.toBe(2);
      await expect(count({ urgency: "ROUTINE" })).resolves.toBe(26);
      await expect(
        list({ filter: { status: "TRIAGING" }, page: 2 }),
      ).resolves.toMatchObject({ totalCount: 26, items: [{}] });
    });

    it("refuses an unknown filter value and a negative page", async () => {
      for (const variables of [
        { filter: { status: "CLOSED" } },
        { filter: { urgency: "LOW" } },
        { filter: { managerId: randomUUID() } },
        { page: -1 },
        { page: 1.5 },
      ]) {
        const body = await graphql(manager, MANAGED_REQUESTS, variables);
        expect(body.errors).toBeDefined();
        expect(body.data ?? null).toBeNull();
      }
      expect(
        codeOf(await graphql(manager, MANAGED_REQUESTS, { page: -1 })),
      ).toBe("UNPROCESSABLE_ENTITY");
    });

    it("gives the tenant the newest 50, newest first", async () => {
      const ids = await seed(
        Array.from({ length: 52 }, (_, n) => ({
          createdAt: new Date(Date.now() - (52 - n) * MINUTE),
        })),
      );

      const mine = await read<{ id: string }[]>(tenant, MY_REQUESTS);

      expect(mine.map(({ id }) => id)).toEqual(ids.reverse().slice(0, 50));
    });
  });
});
