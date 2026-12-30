import {
  ClarificationKey,
  MaintenanceCategory,
  ReviewReason,
  SafetyHazard,
  TriageConfidence,
  Urgency,
} from "@prisma/client";

import { decideTriage, type TriageState } from "./decide-triage";
import type { TriageOutput } from "./triage-output";

const quiet: TriageState = { safetyRules: [], round: 1, askedKeys: [] };
const fired: TriageState = { ...quiet, safetyRules: ["GAS_SMELL"] };

const output = (change: Partial<TriageOutput> = {}): TriageOutput => ({
  category: "PLUMBING",
  urgency: "URGENT",
  confidence: "HIGH",
  hazards: [],
  suspectedCause: "A leaking joint.",
  safetyConcerns: [],
  questions: [],
  ...change,
});

const nothing = {
  urgency: null,
  category: null,
  hazards: [],
  questions: [],
  reviewReason: null,
};
const ruleEmergency = {
  status: "EMERGENCY",
  urgency: "EMERGENCY",
  category: null,
  hazards: ["GAS_LEAK"],
  questions: [],
  reviewReason: null,
};

describe("decideTriage", () => {
  it.each(Object.values(ReviewReason))(
    "row 1: keeps a rule emergency when the AI fails with %s",
    (failure) => {
      expect(decideTriage(fired, { failure })).toEqual({
        ...ruleEmergency,
        reviewReason: failure,
      });
    },
  );

  it("row 1: flags a rule emergency the AI is unsure about", () => {
    expect(decideTriage(fired, output({ confidence: "LOW" }))).toEqual({
      ...ruleEmergency,
      reviewReason: "LOW_CONFIDENCE",
    });
  });

  it.each<TriageConfidence>(["MEDIUM", "HIGH"])(
    "row 2: takes the category of a %s result for a rule emergency",
    (confidence) => {
      expect(
        decideTriage(
          fired,
          output({
            confidence,
            urgency: "ROUTINE",
            questions: ["WHEN_STARTED"],
          }),
        ),
      ).toEqual({ ...ruleEmergency, category: "PLUMBING" });
    },
  );

  it("row 3: leaves the request in triage when the AI fails", () => {
    expect(decideTriage(quiet, { failure: "AI_UNAVAILABLE" })).toEqual({
      ...nothing,
      status: "TRIAGING",
      reviewReason: "AI_UNAVAILABLE",
    });
  });

  it.each<TriageConfidence>(["MEDIUM", "HIGH"])(
    "row 4: accepts a %s AI emergency",
    (confidence) => {
      expect(
        decideTriage(quiet, output({ confidence, urgency: "EMERGENCY" })),
      ).toEqual({
        ...nothing,
        status: "EMERGENCY",
        urgency: "EMERGENCY",
        category: "PLUMBING",
      });
    },
  );

  it("row 4: counts any AI hazard as an emergency", () => {
    expect(
      decideTriage(quiet, output({ urgency: "ROUTINE", hazards: ["SEWAGE"] })),
    ).toMatchObject({
      status: "EMERGENCY",
      urgency: "EMERGENCY",
      hazards: ["SEWAGE"],
    });
  });

  it("row 5: counts an unsure AI emergency as an emergency", () => {
    expect(
      decideTriage(quiet, output({ urgency: "EMERGENCY", confidence: "LOW" })),
    ).toEqual({
      ...nothing,
      status: "EMERGENCY",
      urgency: "EMERGENCY",
      reviewReason: "LOW_CONFIDENCE",
    });
  });

  it.each([1, 2])("row 6: asks questions in round %i", (round) => {
    expect(
      decideTriage(
        { ...quiet, round },
        output({ confidence: "LOW", questions: ["WHEN_STARTED"] }),
      ),
    ).toEqual({
      ...nothing,
      status: "NEEDS_INFORMATION",
      questions: ["WHEN_STARTED"],
    });
  });

  it("row 6: never asks a question twice", () => {
    expect(
      decideTriage(
        { ...quiet, round: 2, askedKeys: ["WHEN_STARTED"] },
        output({ questions: ["WHEN_STARTED", "WHERE_EXACTLY"] }),
      ).questions,
    ).toEqual(["WHERE_EXACTLY"]);
  });

  it("row 6: asks at most three questions, each once", () => {
    expect(
      decideTriage(
        quiet,
        output({
          questions: [
            "WHEN_STARTED",
            "WHEN_STARTED",
            "WHERE_EXACTLY",
            "WATER_ACTIVE",
            "WATER_AMOUNT",
          ],
        }),
      ).questions,
    ).toEqual(["WHEN_STARTED", "WHERE_EXACTLY", "WATER_ACTIVE"]);
  });

  it("does not ask after two rounds", () => {
    expect(
      decideTriage(
        { ...quiet, round: 3 },
        output({ questions: ["WHEN_STARTED"] }),
      ),
    ).toMatchObject({ status: "READY_FOR_DISPATCH", questions: [] });
  });

  it("row 7: leaves an unsure result for a manager", () => {
    expect(decideTriage(quiet, output({ confidence: "LOW" }))).toEqual({
      ...nothing,
      status: "TRIAGING",
      reviewReason: "LOW_CONFIDENCE",
    });
  });

  it("row 7: applies when every question was asked already", () => {
    expect(
      decideTriage(
        { ...quiet, round: 2, askedKeys: ["WHEN_STARTED"] },
        output({ confidence: "LOW", questions: ["WHEN_STARTED"] }),
      ),
    ).toMatchObject({ status: "TRIAGING", reviewReason: "LOW_CONFIDENCE" });
  });

  it.each<[TriageConfidence, Urgency]>([
    ["MEDIUM", "URGENT"],
    ["HIGH", "ROUTINE"],
  ])("row 8: dispatches a %s %s result", (confidence, urgency) => {
    expect(decideTriage(quiet, output({ confidence, urgency }))).toEqual({
      ...nothing,
      status: "READY_FOR_DISPATCH",
      urgency,
      category: "PLUMBING",
    });
  });

  it("joins the hazards of rules, boxes, answers and AI without repeats", () => {
    const state: TriageState = {
      ...quiet,
      safetyRules: [
        "GAS_SMELL",
        "REPORTED_GAS_LEAK",
        "REPORTED_SEWAGE",
        "ANSWER_SPARKS_OR_SHOCK",
      ],
    };

    expect(
      decideTriage(state, output({ hazards: ["FIRE", "SEWAGE"] })).hazards,
    ).toEqual(["GAS_LEAK", "SEWAGE", "ELECTRICAL", "FIRE"]);
  });

  it("treats a rule id it no longer knows as fired", () => {
    expect(
      decideTriage(
        { ...quiet, safetyRules: ["RETIRED_RULE"] },
        output({ urgency: "ROUTINE" }),
      ),
    ).toMatchObject({ status: "EMERGENCY", urgency: "EMERGENCY" });
  });

  it("never lowers an emergency raised by a rule", () => {
    const hazardSets: SafetyHazard[][] = [
      [],
      ...Object.values(SafetyHazard).map((hazard) => [hazard]),
      Object.values(SafetyHazard),
    ];
    const questionSets: ClarificationKey[][] = [
      [],
      ["WHEN_STARTED"],
      ["WHERE_EXACTLY", "WATER_AMOUNT"],
    ];
    const results: (TriageOutput | { failure: ReviewReason })[] = Object.values(
      ReviewReason,
    ).map((failure) => ({ failure }));
    for (const category of Object.values(MaintenanceCategory))
      for (const urgency of Object.values(Urgency))
        for (const confidence of Object.values(TriageConfidence))
          for (const hazards of hazardSets)
            for (const questions of questionSets)
              results.push(
                output({
                  category,
                  urgency,
                  confidence,
                  hazards,
                  questions,
                }),
              );
    const states = [["GAS_SMELL"], ["REPORTED_FIRE", "COLLAPSE"]].flatMap(
      (safetyRules) =>
        [1, 2, 3].flatMap((round) =>
          [[], ["WHEN_STARTED" as const]].map((askedKeys) => ({
            safetyRules,
            round,
            askedKeys,
          })),
        ),
    );

    const lowered = states
      .flatMap((state) => results.map((result) => decideTriage(state, result)))
      .filter(
        ({ status, urgency }) =>
          status !== "EMERGENCY" || urgency !== "EMERGENCY",
      );

    expect(results).toHaveLength(5 + 8 * 3 * 3 * 9 * 3);
    expect(lowered).toEqual([]);
  });
});
