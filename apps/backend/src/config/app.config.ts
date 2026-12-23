import { registerAs } from "@nestjs/config";
import { IsEnum, IsInt, IsOptional, IsString, Max, Min } from "class-validator";

import { validateConfig } from "./validate-config";

export enum AppEnvironment {
  DEVELOPMENT = "development",
  TEST = "test",
  PRODUCTION = "production",
}

export interface AppConfig {
  nodeEnv: AppEnvironment;
  port: number;
  corsAllowedOrigins: string[];
}

class AppEnvironmentVariables {
  @IsEnum(AppEnvironment)
  @IsOptional()
  NODE_ENV?: AppEnvironment;

  @IsInt()
  @Min(0)
  @Max(65535)
  @IsOptional()
  PORT?: number;

  @IsString()
  @IsOptional()
  CORS_ALLOWED_ORIGINS?: string;
}

export const appConfig = registerAs("app", (): AppConfig => {
  const env = validateConfig(process.env, AppEnvironmentVariables);

  return {
    nodeEnv: env.NODE_ENV ?? AppEnvironment.DEVELOPMENT,
    port: env.PORT ?? 8080,
    corsAllowedOrigins: (env.CORS_ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  };
});
