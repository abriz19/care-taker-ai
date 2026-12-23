import { Logger } from "@nestjs/common";

import type { PrismaService } from "@infrastructure/prisma";
import { HealthService } from "./health.service";

const build = (queryRaw: jest.Mock) =>
  new HealthService({ $queryRaw: queryRaw } as unknown as PrismaService);

describe("HealthService", () => {
  it("is OK when the database answers", async () => {
    const service = build(jest.fn().mockResolvedValue([{}]));

    await expect(service.check()).resolves.toEqual({
      status: "OK",
      database: "UP",
    });
  });

  it("is degraded, without throwing, when the database does not answer", async () => {
    jest.spyOn(Logger.prototype, "error").mockImplementation();
    const service = build(jest.fn().mockRejectedValue(new Error("down")));

    await expect(service.check()).resolves.toEqual({
      status: "DEGRADED",
      database: "DOWN",
    });
  });
});
