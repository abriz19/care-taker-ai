import { registerAs } from "@nestjs/config";
import { IsOptional, IsString } from "class-validator";

import { validateConfig } from "./validate-config";

const DEFAULT_MODEL = "gemini-3.8-flash";

export interface AiConfig {
  /** Empty when AI is off: requests are stored without an assessment. */
  apiKey: string;
  model: string;
}

class AiEnvironmentVariables {
  @IsString()
  @IsOptional()
  GEMINI_API_KEY?: string;

  @IsString()
  @IsOptional()
  GEMINI_MODEL?: string;
}

export const aiConfig = registerAs("ai", (): AiConfig => {
  const env = validateConfig(process.env, AiEnvironmentVariables);
  // With it, Google's SDK prints the key and the tenant's text. The SDK reads
  // it at the first call and has no option that switches it off.
  delete process.env.GOOGLE_GENAI_DEBUG;

  return {
    apiKey: env.GEMINI_API_KEY?.trim() ?? "",
    model: env.GEMINI_MODEL?.trim() || DEFAULT_MODEL,
  };
});
