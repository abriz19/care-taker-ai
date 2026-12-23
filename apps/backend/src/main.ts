import "reflect-metadata";

import { Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";

import type { Configuration } from "@config";
import { createLogger } from "@infrastructure/logging";
import { AppModule, configureApp } from "./app";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const config = app.get<ConfigService<Configuration, true>>(ConfigService);
  const { nodeEnv, port } = config.get("app", { infer: true });

  app.useLogger(createLogger(nodeEnv));
  configureApp(app);
  await app.listen(port);

  new Logger("Bootstrap").log(`Listening on port ${port}`);
}

void bootstrap();
