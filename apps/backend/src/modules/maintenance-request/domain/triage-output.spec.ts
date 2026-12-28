import {
  ClarificationKey,
  MaintenanceCategory,
  SafetyHazard,
  TriageConfidence,
  Urgency,
} from "@prisma/client";

import {
  parseTriageOutput,
  TRIAGE_LIMITS,
  TRIAGE_OUTPUT_SCHEMA,
} from "./triage-output";

const valid = {
  category: "PLUMBING",
  urgency: "URGENT",
  confidence: "HIGH",
  hazards: ["FLOODING"],
  suspectedCause: "A leaking joint under the sink.",
  safetyConcerns: ["Slippery floor"],
  questions: ["WATER_ACTIVE"],
};

const NOT_STATED = "Not stated.";

describe("parseTriageOutput", () => {
  it("returns a valid output unchanged", () => {
    expect(parseTriageOutput(valid)).toEqual(valid);
  });

  it("accepts empty lists", () => {
    const empty = {
      ...valid,
      hazards: [],
      safetyConcerns: [],
      questions: [],
    };

    expect(parseTriageOutput(empty)).toEqual(empty);
  });

  it("accepts every value at its limit", () => {
    const full = {
      ...valid,
      hazards: Object.values(SafetyHazard),
      suspectedCause: "x".repeat(TRIAGE_LIMITS.suspectedCause),
      safetyConcerns: ["a", "b", "c", "d"].concat(
        "x".repeat(TRIAGE_LIMITS.safetyConcern),
      ),
      questions: ["WHEN_STARTED", "WHERE_EXACTLY", "WATER_AMOUNT"],
    };

    expect(parseTriageOutput(full)).toEqual(full);
  });

  it("removes repeated list entries", () => {
    expect(
      parseTriageOutput({
        ...valid,
        hazards: ["FIRE", "FIRE"],
        safetyConcerns: ["Smoke", "Smoke"],
        questions: ["WHEN_STARTED", "WHEN_STARTED"],
      }),
    ).toMatchObject({
      hazards: ["FIRE"],
      safetyConcerns: ["Smoke"],
      questions: ["WHEN_STARTED"],
    });
  });

  const NEEDED = ["category", "urgency", "confidence", "hazards"];
  it.each(NEEDED)("rejects an output without %s", (field) => {
    const output = Object.fromEntries(
      Object.entries(valid).filter(([key]) => key !== field),
    );

    expect(parseTriageOutput(output)).toBeNull();
  });

  it.each(NEEDED)("rejects null for %s", (field) => {
    expect(parseTriageOutput({ ...valid, [field]: null })).toBeNull();
  });

  it.each<[string, object]>([
    ["an unknown category", { category: "GARDEN" }],
    ["an unknown urgency", { urgency: "SOON" }],
    ["a lower-case enum value", { confidence: "high" }],
    ["a number where an enum belongs", { urgency: 0 }],
    ["an unknown hazard", { hazards: ["ASBESTOS"] }],
    ["an unknown hazard next to a known one", { hazards: ["FIRE", "OTHER"] }],
    ["a hazard that is not in a list", { hazards: "FIRE" }],
    ["an extra field", { note: "hello" }],
  ])("rejects %s", (_name, change) => {
    expect(parseTriageOutput({ ...valid, ...change })).toBeNull();
  });

  const { suspectedCause: MAX_CAUSE, safetyConcern: MAX_CONCERN } =
    TRIAGE_LIMITS;
  it.each<[string, object, object]>([
    [
      "a hazard named eight times",
      { hazards: Array<string>(8).fill("FIRE") },
      { hazards: ["FIRE"] },
    ],
    ["an empty cause", { suspectedCause: "" }, { suspectedCause: NOT_STATED }],
    ["a blank cause", { suspectedCause: " " }, { suspectedCause: NOT_STATED }],
    [
      "a missing cause",
      { suspectedCause: undefined },
      { suspectedCause: NOT_STATED },
    ],
    [
      "a cause that is no text",
      { suspectedCause: 12 },
      { suspectedCause: NOT_STATED },
    ],
    [
      "a cause of only what cannot be stored",
      { suspectedCause: "\0\ud800" },
      { suspectedCause: NOT_STATED },
    ],
    [
      "a long cause",
      { suspectedCause: "x".repeat(MAX_CAUSE + 1) },
      { suspectedCause: `${"x".repeat(MAX_CAUSE - 1)}…` },
    ],
    [
      "an emoji at the cut",
      { suspectedCause: `${"x".repeat(MAX_CAUSE - 2)}🔥🔥🔥` },
      { suspectedCause: `${"x".repeat(MAX_CAUSE - 2)}🔥…` },
    ],
    [
      "characters that cannot be stored",
      { suspectedCause: "a\0b\ud83dc", safetyConcerns: ["\0Smoke"] },
      { suspectedCause: "abc", safetyConcerns: ["Smoke"] },
    ],
    [
      "a long concern",
      { safetyConcerns: ["x".repeat(MAX_CONCERN + 1)] },
      { safetyConcerns: [`${"x".repeat(MAX_CONCERN - 1)}…`] },
    ],
    [
      "too many concerns, after the empty ones",
      { safetyConcerns: ["", "a", " ", 1, "b", "c", "d", "e", "f"] },
      { safetyConcerns: ["a", "b", "c", "d", "e"] },
    ],
    [
      "concerns that are not in a list",
      { safetyConcerns: "Smoke" },
      { safetyConcerns: [] },
    ],
    ["missing concerns", { safetyConcerns: null }, { safetyConcerns: [] }],
    [
      "too many questions, after the unknown ones",
      {
        questions: [
          "WHY",
          "WHEN_STARTED",
          "WHERE_EXACTLY",
          "WATER_ACTIVE",
          "WATER_AMOUNT",
        ],
      },
      { questions: ["WHEN_STARTED", "WHERE_EXACTLY", "WATER_ACTIVE"] },
    ],
    ["missing questions", { questions: undefined }, { questions: [] }],
  ])("repairs %s", (_name, change, expected) => {
    expect(parseTriageOutput({ ...valid, ...change })).toEqual({
      ...valid,
      ...expected,
    });
  });

  it.each(["constructor", "toString", "__proto__"])(
    "rejects the extra field %s",
    (key) => {
      const output: unknown = JSON.parse(
        `{${JSON.stringify(key)}: {}, ${JSON.stringify(valid).slice(1)}`,
      );

      expect(parseTriageOutput(output)).toBeNull();
    },
  );

  it.each([
    undefined,
    null,
    1,
    true,
    "text",
    JSON.stringify(valid),
    [],
    [valid],
  ])("rejects %j, which is not an object", (raw) => {
    expect(parseTriageOutput(raw)).toBeNull();
  });
});

describe("TRIAGE_OUTPUT_SCHEMA", () => {
  const { properties } = TRIAGE_OUTPUT_SCHEMA;

  it("requires every field and allows no other", () => {
    expect(TRIAGE_OUTPUT_SCHEMA.additionalProperties).toBe(false);
    expect([...TRIAGE_OUTPUT_SCHEMA.required].sort()).toEqual(
      Object.keys(valid).sort(),
    );
    expect(Object.keys(properties).sort()).toEqual(Object.keys(valid).sort());
  });

  it("offers the enum values the parser accepts", () => {
    expect(properties.category.enum).toEqual(
      Object.values(MaintenanceCategory),
    );
    expect(properties.urgency.enum).toEqual(Object.values(Urgency));
    expect(properties.confidence.enum).toEqual(Object.values(TriageConfidence));
    expect(properties.hazards.items.enum).toEqual(Object.values(SafetyHazard));
    expect(properties.questions.items.enum).toEqual(
      Object.values(ClarificationKey),
    );
  });

  it("states the limits the parser applies", () => {
    expect(properties.hazards.maxItems).toBe(7);
    expect(properties.suspectedCause).toMatchObject({
      minLength: 1,
      maxLength: 500,
    });
    expect(properties.safetyConcerns).toMatchObject({
      maxItems: 5,
      items: { minLength: 1, maxLength: 200 },
    });
    expect(properties.questions.maxItems).toBe(3);
  });
});
