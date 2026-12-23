import { appConfig, type AppConfig } from "./app.config";
import { authConfig, type AuthConfig } from "./auth.config";
import { databaseConfig, type DatabaseConfig } from "./database.config";

export type { AppConfig, AuthConfig, DatabaseConfig };
export { AppEnvironment } from "./app.config";

/** Type argument for `ConfigService<Configuration, true>`. */
export interface Configuration {
  app: AppConfig;
  auth: AuthConfig;
  database: DatabaseConfig;
}

export const CONFIGS = [appConfig, authConfig, databaseConfig];
