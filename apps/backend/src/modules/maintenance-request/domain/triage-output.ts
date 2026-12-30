import {
  ClarificationKey,
  MaintenanceCategory,
  SafetyHazard,
  TriageConfidence,
  Urgency,
} from "@prisma/client";

export const TRIAGE_LIMITS = {
  hazards: 7,
  suspectedCause: 500,
  safetyConcerns: 5,
  safetyConcern: 200,
  questions: 3,
} as const;

export interface TriageOutput {
  category: MaintenanceCategory;
  urgency: Urgency;
  confidence: TriageConfidence;
  hazards: SafetyHazard[];
  suspectedCause: string;
  safetyConcerns: string[];
  questions: ClarificationKey[];
}

function oneOf(values: object) {
  return { type: "string", enum: Object.values(values) as string[] };
}

const PROPERTIES = {
  category: oneOf(MaintenanceCategory),
  urgency: oneOf(Urgency),
  confidence: oneOf(TriageConfidence),
  hazards: {
    type: "array",
    maxItems: TRIAGE_LIMITS.hazards,
    items: oneOf(SafetyHazard),
  },
  suspectedCause: {
    type: "string",
    minLength: 1,
    maxLength: TRIAGE_LIMITS.suspectedCause,
  },
  safetyConcerns: {
    type: "array",
    maxItems: TRIAGE_LIMITS.safetyConcerns,
    items: {
      type: "string",
      minLength: 1,
      maxLength: TRIAGE_LIMITS.safetyConcern,
    },
  },
  questions: {
    type: "array",
    maxItems: TRIAGE_LIMITS.questions,
    items: oneOf(ClarificationKey),
  },
} satisfies Record<keyof TriageOutput, object>;

/** Sent to Gemini, which ignores lengths: `parseTriageOutput` checks and repairs the answer. */
export const TRIAGE_OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: Object.keys(PROPERTIES),
  properties: PROPERTIES,
};

const isIn = <T extends string>(
  values: Record<string, T>,
  value: unknown,
): value is T => (Object.values(values) as unknown[]).includes(value);

const listOf = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];

/** Without what PostgreSQL cannot store, and not longer than `limit`. */
function repairText(value: unknown, limit: number): string {
  if (typeof value !== "string") return "";
  // Characters, not halves of one: cutting an emoji in two would leave a surrogate.
  const characters = [
    ...value
      .replaceAll("\0", "")
      .replace(/\p{Surrogate}/gu, "")
      .trim(),
  ];

  return characters.length > limit
    ? `${characters.slice(0, limit - 1).join("")}…`
    : characters.join("");
}

/**
 * Null only when the assessment cannot be understood. The texts and questions
 * are repaired instead, so that no emergency is lost over its wording.
 */
export function parseTriageOutput(raw: unknown): TriageOutput | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  if (!Object.keys(raw).every((key) => Object.hasOwn(PROPERTIES, key))) {
    return null;
  }

  const output = raw as Partial<Record<keyof TriageOutput, unknown>>;
  const { category, urgency, confidence, hazards } = output;
  if (
    !isIn(MaintenanceCategory, category) ||
    !isIn(Urgency, urgency) ||
    !isIn(TriageConfidence, confidence) ||
    !Array.isArray(hazards) ||
    !hazards.every((hazard) => isIn(SafetyHazard, hazard))
  ) {
    return null;
  }
  const concerns = listOf(output.safetyConcerns)
    .map((concern) => repairText(concern, TRIAGE_LIMITS.safetyConcern))
    .filter(Boolean);
  const questions = listOf(output.questions).filter((key) =>
    isIn(ClarificationKey, key),
  );

  return {
    category,
    urgency,
    confidence,
    hazards: [...new Set(hazards)].slice(0, TRIAGE_LIMITS.hazards),
    suspectedCause:
      repairText(output.suspectedCause, TRIAGE_LIMITS.suspectedCause) ||
      "Not stated.",
    safetyConcerns: [...new Set(concerns)].slice(
      0,
      TRIAGE_LIMITS.safetyConcerns,
    ),
    questions: [...new Set(questions)].slice(0, TRIAGE_LIMITS.questions),
  };
}
