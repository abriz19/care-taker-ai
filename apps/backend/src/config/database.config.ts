import { registerAs } from "@nestjs/config";
import { Matches } from "class-validator";

import { validateConfig } from "./validate-config";

export interface DatabaseConfig {
  url: string;
}

class DatabaseEnvironmentVariables {
  @Matches(/^postgres(ql)?:\/\//, {
    message: "DATABASE_URL must be a postgresql:// connection string",
  })
  DATABASE_URL: string;
}

export const databaseConfig = registerAs("database", (): DatabaseConfig => {
  const env = validateConfig(process.env, DatabaseEnvironmentVariables);

  return { url: env.DATABASE_URL };
});
