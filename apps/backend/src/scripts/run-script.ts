import "reflect-metadata";

import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";

import { CONFIGS, type AppEnvironment } from "@config";
import { PrismaModule, PrismaService } from "@infrastructure/prisma";
import { appConfig } from "../config/app.config";

@Module({})
class ScriptModule {}

/** Returns the lines to print: ids and counts, never personal data. */
export type ScriptTask = (prisma: PrismaService) => Promise<string[]>;

/** parseArgs quotes what was typed in its errors, so only the usage is shown. */
export function parseOrUsage<T>(usage: string, parse: () => T): T {
  try {
    return parse();
  } catch {
    throw new Error(usage);
  }
}

/** Runs `prepare` before the database is touched, then the task it returns. */
export async function runScript(
  prepare: (nodeEnv: AppEnvironment) => ScriptTask,
): Promise<void> {
  try {
    // Loads .env, so `prepare` sees the same environment as the server.
    const config = await ConfigModule.forRoot({
      isGlobal: true,
      load: CONFIGS,
    });
    const task = prepare(appConfig().nodeEnv);
    const app = await NestFactory.createApplicationContext(
      { module: ScriptModule, imports: [config, PrismaModule] },
      { logger: ["error", "warn"], abortOnError: false },
    );

    try {
      const lines = await task(app.get(PrismaService));
      process.stdout.write(`${lines.join("\n")}\n`);
    } finally {
      await app.close();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  }
}
