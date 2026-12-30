import type { ClarificationKey, SafetyHazard } from "@prisma/client";

export type ClarificationKind = "TEXT" | "YES_NO";

export interface Question {
  kind: ClarificationKind;
  /** A YES or NOT_SURE to this question is a rule hit for this hazard. */
  hazard?: SafetyHazard;
  text: string;
}

/** The only wording tenants see. It never asks them to touch, open, test or repair anything. */
export const QUESTIONS: Record<ClarificationKey, Question> = {
  WHEN_STARTED: { kind: "TEXT", text: "When did the problem start?" },
  WHERE_EXACTLY: {
    kind: "TEXT",
    text: "Which room is the problem in, and where in that room?",
  },
  STILL_HAPPENING: {
    kind: "YES_NO",
    text: "Is the problem still happening now?",
  },
  GETTING_WORSE: { kind: "YES_NO", text: "Is the problem getting worse?" },
  WATER_ACTIVE: {
    kind: "YES_NO",
    text: "Is water still leaking or coming in now?",
  },
  WATER_AMOUNT: {
    kind: "TEXT",
    text: "About how much water can you see, and how far has it spread?",
  },
  HEATING_OR_HOT_WATER: {
    kind: "TEXT",
    text: "Which is affected: the heating, the hot water, or both?",
  },
  APPLIANCE_DETAILS: {
    kind: "TEXT",
    text: "Which appliance is it? Add the make or model if you already know it.",
  },
  ERROR_SHOWN: {
    kind: "TEXT",
    text: "Is an error message or warning light showing? If so, what does it show?",
  },
  HOW_MANY_AFFECTED: {
    kind: "TEXT",
    text: "How many rooms or items are affected?",
  },
  HOME_SECURE: {
    kind: "YES_NO",
    text: "As far as you know, is your home secure right now?",
  },
  SMELL_OF_GAS: {
    kind: "YES_NO",
    hazard: "GAS_LEAK",
    text: "Have you noticed a smell of gas or rotten eggs?",
  },
  SMOKE_OR_BURNING: {
    kind: "YES_NO",
    hazard: "FIRE",
    text: "Have you noticed smoke, flames or a smell of burning?",
  },
  SPARKS_OR_SHOCK: {
    kind: "YES_NO",
    hazard: "ELECTRICAL",
    text: "Have you seen sparks, or has anyone had an electric shock?",
  },
  WATER_NEAR_ELECTRICS: {
    kind: "YES_NO",
    hazard: "ELECTRICAL",
    text: "Is there water on or near any outlet, light or appliance? Do not go closer to look.",
  },
};
