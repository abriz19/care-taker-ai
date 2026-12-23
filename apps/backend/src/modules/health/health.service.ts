import { Injectable, Logger } from "@nestjs/common";

import { PrismaService } from "@infrastructure/prisma";
import { DatabaseStatus, HealthStatus, type HealthModel } from "./health.model";

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(private readonly prismaService: PrismaService) {}

  async check(): Promise<HealthModel> {
    try {
      await this.prismaService.$queryRaw`SELECT 1`;

      return { status: HealthStatus.OK, database: DatabaseStatus.UP };
    } catch (error) {
      this.logger.error("Database check failed", error);

      return { status: HealthStatus.DEGRADED, database: DatabaseStatus.DOWN };
    }
  }
}
