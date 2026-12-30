import { ClarificationKey } from "@prisma/client";

import { QUESTIONS } from "./questions";

describe("QUESTIONS", () => {
  it("has an entry for every key", () => {
    expect(Object.keys(QUESTIONS).sort()).toEqual(
      Object.values(ClarificationKey).sort(),
    );
  });

  it.each<[ClarificationKey, string]>([
    ["SMELL_OF_GAS", "GAS_LEAK"],
    ["SMOKE_OR_BURNING", "FIRE"],
    ["SPARKS_OR_SHOCK", "ELECTRICAL"],
    ["WATER_NEAR_ELECTRICS", "ELECTRICAL"],
  ])("asks %s as yes or no about %s", (key, hazard) => {
    expect(QUESTIONS[key]).toMatchObject({ kind: "YES_NO", hazard });
  });

  it.each<ClarificationKey>([
    "STILL_HAPPENING",
    "GETTING_WORSE",
    "WATER_ACTIVE",
    "HOME_SECURE",
  ])("asks %s as yes or no without a hazard", (key) => {
    expect(QUESTIONS[key].kind).toBe("YES_NO");
    expect(QUESTIONS[key].hazard).toBeUndefined();
  });

  it.each<ClarificationKey>([
    "WHEN_STARTED",
    "WHERE_EXACTLY",
    "WATER_AMOUNT",
    "HEATING_OR_HOT_WATER",
    "APPLIANCE_DETAILS",
    "ERROR_SHOWN",
    "HOW_MANY_AFFECTED",
  ])("asks %s as free text", (key) => {
    expect(QUESTIONS[key].kind).toBe("TEXT");
    expect(QUESTIONS[key].hazard).toBeUndefined();
  });
});
