import { registerAs } from "@nestjs/config";
import { IsOptional, IsString } from "class-validator";

import { validateConfig } from "./validate-config";

export interface AuthConfig {
  /** Empty when sign-in is not set up yet: protected operations are refused. */
  firebaseProjectId: string;
}

class AuthEnvironmentVariables {
  @IsString()
  @IsOptional()
  FIREBASE_PROJECT_ID?: string;
}

export const authConfig = registerAs("auth", (): AuthConfig => {
  const env = validateConfig(process.env, AuthEnvironmentVariables);

  return { firebaseProjectId: env.FIREBASE_PROJECT_ID?.trim() ?? "" };
});
