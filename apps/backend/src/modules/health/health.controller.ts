import { Controller, Get, HttpStatus, Res } from "@nestjs/common";
import type { Response } from "express";

import { Public } from "@infrastructure/auth";
import { HealthStatus, type HealthModel } from "./health.model";
import { HealthService } from "./health.service";

/** For load balancers and containers, which need a status code. */
@Controller("health")
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Public()
  @Get()
  async check(@Res({ passthrough: true }) res: Response): Promise<HealthModel> {
    const health = await this.healthService.check();
    if (health.status !== HealthStatus.OK) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE);
    }

    return health;
  }
}
