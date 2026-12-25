import {
  ClarificationKey,
  MaintenanceCategory,
  SafetyHazard,
  TriageConfidence,
  Urgency,
} from "@prisma/client";
import { plainToInstance } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsString,
  Length,
  validateSync,
} from "class-validator";

export const TRIAGE_LIMITS = {
  hazards: 7,
  suspectedCause: 500,
  safetyConcerns: 5,
  safetyConcern: 200,
  questions: 3,
} as const;

class TriageOutputDto {
  @IsEnum(MaintenanceCategory)
  category: MaintenanceCategory;

  @IsEnum(Urgency)
  urgency: Urgency;

  @IsEnum(TriageConfidence)
  confidence: TriageConfidence;

  @IsArray()
  @ArrayMaxSize(TRIAGE_LIMITS.hazards)
  @IsEnum(SafetyHazard, { each: true })
  hazards: SafetyHazard[];

  @IsString()
  @Length(1, TRIAGE_LIMITS.suspectedCause)
  suspectedCause: string;

  @IsArray()
  @ArrayMaxSize(TRIAGE_LIMITS.safetyConcerns)
  @IsString({ each: true })
  @Length(1, TRIAGE_LIMITS.safetyConcern, { each: true })
  safetyConcerns: string[];

  @IsArray()
  @ArrayMaxSize(TRIAGE_LIMITS.questions)
  @IsEnum(ClarificationKey, { each: true })
  questions: ClarificationKey[];
}

export type TriageOutput = Pick<TriageOutputDto, keyof TriageOutputDto>;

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

/** Sent to Gemini, which ignores lengths: `parseTriageOutput` is the real check. */
export const TRIAGE_OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: Object.keys(PROPERTIES),
  properties: PROPERTIES,
};

export function parseTriageOutput(raw: unknown): TriageOutput | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  // class-validator lets keys such as "constructor" or "__proto__" through.
  if (!Object.keys(raw).every((key) => Object.hasOwn(PROPERTIES, key))) {
    return null;
  }

  try {
    const output = plainToInstance(TriageOutputDto, raw);
    const errors = validateSync(output, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    if (errors.length > 0) return null;

    return {
      category: output.category,
      urgency: output.urgency,
      confidence: output.confidence,
      hazards: [...new Set(output.hazards)],
      suspectedCause: output.suspectedCause,
      safetyConcerns: [...new Set(output.safetyConcerns)],
      questions: [...new Set(output.questions)],
    };
  } catch {
    // Input deep or odd enough to break the transformer is just invalid.
    return null;
  }
}
