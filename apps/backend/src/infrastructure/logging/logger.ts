import { ConsoleLogger } from "@nestjs/common";

import { AppEnvironment } from "@config";

/** One JSON object per line outside development, readable text locally. */
export function createLogger(nodeEnv: AppEnvironment): ConsoleLogger {
  return new ConsoleLogger({
    json: nodeEnv === AppEnvironment.PRODUCTION,
    logLevels:
      nodeEnv === AppEnvironment.PRODUCTION
        ? ["fatal", "error", "warn", "log"]
        : ["fatal", "error", "warn", "log", "debug"],
  });
}
