import "reflect-metadata";

import {
  createHarness,
  inputFor,
  MY_REQUEST,
  SUBMIT,
  type RequestResult,
} from "./maintenance-request.fixtures";

const TEXT_FIELDS = [
  ["description", "The tap drips."],
  ["accessInstructions", "Ring twice."],
  ["contactName", "Alexandra"],
  ["contactPhone", "555 0100"],
  ["contactEmail", "alexandra@example.test"],
] as const;

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, n) => from + n);

/** Every control character but tab (9), line feed (10) and return (13). */
const CONTROLS = [
  ...range(0x00, 0x08),
  0x0b,
  0x0c,
  ...range(0x0e, 0x1f),
  ...range(0x7f, 0x9f),
];

/** AC12, and text made of invisible characters only. */
describe("maintenance request text", () => {
  const harness = createHarness();
  const { household, graphql, read } = harness;

  let tenant: string;
  let unit: string;

  beforeAll(harness.start);
  beforeEach(async () => {
    ({ tenant, unit } = await household("House A"));
  });
  afterEach(harness.cleanUp);
  afterAll(harness.stop);

  const stored = () =>
    harness.prisma().maintenanceRequest.count({ where: { unitId: unit } });

  it.each(TEXT_FIELDS)(
    "refuses every control character inside %s",
    async (field, value) => {
      const accepted: string[] = [];

      for (const code of CONTROLS) {
        const text = `${value.slice(0, 3)}${String.fromCharCode(code)}${value.slice(3)}`;
        const { errors } = await graphql(tenant, SUBMIT, {
          input: inputFor(unit, { [field]: text }),
        });
        const named = errors?.[0]?.extensions.errors?.[field];
        if (!named) accepted.push(`U+${code.toString(16).padStart(4, "0")}`);
      }

      expect(accepted).toEqual([]);
      await expect(stored()).resolves.toBe(0);
    },
  );

  it("keeps tabs and line breaks inside description, access instructions and name", async () => {
    const content = {
      description: "Kitchen:\ttap\ndrips\r\nat night",
      accessInstructions: "Gate\t12\r\nthen left",
      contactName: "Alexandra\nExample",
    };

    await expect(
      read(tenant, SUBMIT, { input: inputFor(unit, content) }),
    ).resolves.toMatchObject(content);
  });

  it.each([
    ["Arabic", "محمد عبد الله"],
    ["Persian with a zero-width non-joiner", "علی\u200Cرضا"],
    ["Hebrew", "יְהוֹנָתָן"],
    ["Chinese", "王小明"],
    ["Japanese", "山田\u3000花子"],
    ["Korean", "김민준"],
    ["Thai", "สมชาย ใจดี"],
    ["Devanagari with a joiner", "क्\u200Dषितिज"],
    ["combining marks", "Zoe\u0308 Mu\u0301ller"],
    ["a family emoji", "👨‍👩‍👧‍👦 Home"],
    ["a flag made of tag characters", "🏴󠁧󠁢󠁳󠁣󠁴󠁿 Isla"],
    ["skin tone, flag and keycap", "👍🏽 🇧🇷 1️⃣"],
  ])("stores %s exactly as sent", async (_name, text) => {
    const content = {
      description: `Tap: ${text}`,
      accessInstructions: text,
      contactName: text,
    };

    const { id } = await read<RequestResult>(tenant, SUBMIT, {
      input: inputFor(unit, content),
    });

    await expect(read(tenant, MY_REQUEST, { id })).resolves.toMatchObject(
      content,
    );
  });

  it.each([
    ["zero-width spaces", "\u200B\u200B\u200B\u200B\u200B"],
    ["joiners", "\u200C\u200D\u2060\uFEFF\u00AD"],
    ["direction marks", "\u200E\u200F\u202E\u2066\u2069"],
    ["blank letters", "\u3164\u2800\u115F\u1160\uFFA0"],
    ["spaces of several kinds", " \u00A0\u2003\u3000\u200B"],
  ])("treats %s alone as blank", async (_name, blank) => {
    const { errors } = await graphql(tenant, SUBMIT, {
      input: inputFor(unit, { description: blank, contactName: blank }),
    });

    expect(errors?.[0]?.extensions.code).toBe("UNPROCESSABLE_ENTITY");
    expect(errors?.[0]?.extensions.errors).toHaveProperty("description");
    expect(errors?.[0]?.extensions.errors).toHaveProperty("contactName");
    await expect(stored()).resolves.toBe(0);
  });
});
