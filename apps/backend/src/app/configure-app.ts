import { ValidationPipe, type INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import helmet from "helmet";

import type { Configuration } from "@config";
import { requestLogger } from "@infrastructure/logging";
import { VALIDATION_OPTIONS } from "@infrastructure/validation";

/** Everything main.ts and the integration tests must set up the same way. */
export function configureApp(app: INestApplication): void {
  const config = app.get<ConfigService<Configuration, true>>(ConfigService);

  app.use(requestLogger);
  app.use(helmet());
  app.enableCors({
    origin: config.get("app.corsAllowedOrigins", { infer: true }),
  });
  app.setGlobalPrefix("api");
  app.useGlobalPipes(new ValidationPipe(VALIDATION_OPTIONS));
  app.enableShutdownHooks();
}
