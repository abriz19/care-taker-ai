import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

import type { Configuration } from "@config";

/**
 * Prisma's adapter reads and writes times as if the session were in UTC, so it
 * has to be. Options in the connection string move out of it, because pg would
 * use them instead of these. The last setting wins in PostgreSQL.
 */
function inUtc(url: string): { connectionString: string; options: string } {
  const own = new URLSearchParams(url.split("?")[1]).get("options") ?? "";

  return {
    connectionString: url.replace(/([?&])options=[^&]*/g, "$1"),
    options: `${own} -c TimeZone=UTC`.trim(),
  };
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor(config: ConfigService<Configuration, true>) {
    super({
      adapter: new PrismaPg({
        ...inUtc(config.get("database.url", { infer: true })),
        connectionTimeoutMillis: 5_000,
      }),
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
