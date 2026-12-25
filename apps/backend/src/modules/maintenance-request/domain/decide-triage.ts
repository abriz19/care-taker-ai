import type {
  ClarificationKey,
  MaintenanceCategory,
  RequestStatus,
  ReviewReason,
  SafetyHazard,
  Urgency,
} from "@prisma/client";

import { hazardsOfRules } from "./evaluate-safety";
import { TRIAGE_LIMITS, type TriageOutput } from "./triage-output";

const MAX_QUESTION_ROUNDS = 2;

export interface TriageState {
  safetyRules: string[];
  round: number;
  askedKeys: ClarificationKey[];
}

export interface TriageDecision {
  /** TRIAGING means unchanged: do not call `assertTransition` when the status stays. */
  status: RequestStatus;
  urgency: Urgency | null;
  category: MaintenanceCategory | null;
  /** From the fired rules and the AI. */
  hazards: SafetyHazard[];
  questions: ClarificationKey[];
  reviewReason: ReviewReason | null;
}

/** First match wins. A fired rule is decided first, so the AI can never lower it. */
export function decideTriage(
  current: TriageState,
  result: TriageOutput | { failure: ReviewReason },
): TriageDecision {
  const output = "failure" in result ? null : result;
  const decision: TriageDecision = {
    status: "TRIAGING",
    urgency: null,
    category: null,
    hazards: [
      ...new Set([
        ...hazardsOfRules(current.safetyRules),
        ...(output?.hazards ?? []),
      ]),
    ],
    questions: [],
    reviewReason: null,
  };
  const emergency = {
    ...decision,
    status: "EMERGENCY",
    urgency: "EMERGENCY",
  } as const;
  const ruleFired = current.safetyRules.length > 0;

  if ("failure" in result) {
    const base = ruleFired ? emergency : decision;
    return { ...base, reviewReason: result.failure };
  }

  const unsure = result.confidence === "LOW";
  const aiEmergency =
    result.urgency === "EMERGENCY" || result.hazards.length > 0;

  if (ruleFired || aiEmergency) {
    return unsure
      ? { ...emergency, reviewReason: "LOW_CONFIDENCE" }
      : { ...emergency, category: result.category };
  }

  const questions = [...new Set(result.questions)]
    .filter((key) => !current.askedKeys.includes(key))
    .slice(0, TRIAGE_LIMITS.questions);

  if (questions.length > 0 && current.round <= MAX_QUESTION_ROUNDS) {
    return { ...decision, status: "NEEDS_INFORMATION", questions };
  }
  if (unsure) return { ...decision, reviewReason: "LOW_CONFIDENCE" };

  return {
    ...decision,
    status: "READY_FOR_DISPATCH",
    urgency: result.urgency,
    category: result.category,
  };
}
