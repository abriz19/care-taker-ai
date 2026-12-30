import { RequestStatus, SafetyHazard } from "@prisma/client";

import type { PrismaService } from "@infrastructure/prisma";
import { TenantRequestService } from "./tenant-request.service";

describe("TenantRequestService", () => {
  const row = {
    id: "request-1",
    status: RequestStatus.EMERGENCY,
    hazards: [SafetyHazard.FIRE],
    unit: {
      id: "unit-1",
      label: "Unit 1",
      property: { name: "House", address: "1 Test Street" },
    },
  };
  const stillRented = {
    tenants: { some: { userId: "user-1", endedAt: null } },
  };
  const findFirst = jest.fn();
  const findMany = jest.fn();
  const service = new TenantRequestService({
    maintenanceRequest: { findFirst, findMany },
  } as unknown as PrismaService);

  it("looks only at the tenant's own requests of units they still rent", async () => {
    findFirst.mockResolvedValue(null);

    await expect(
      service.find("user-1", { id: "request-1" }),
    ).resolves.toBeNull();
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "request-1", tenantUserId: "user-1", unit: stillRented },
      }),
    );
  });

  it("lists the newest 50 with the same access rule", async () => {
    findMany.mockResolvedValue([]);

    await expect(service.list("user-1")).resolves.toEqual([]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantUserId: "user-1", unit: stillRented },
        take: 50,
      }),
    );
  });

  it("adds the guidance for the hazards of an emergency", async () => {
    findFirst.mockResolvedValue(row);

    await expect(
      service.find("user-1", { id: "request-1" }),
    ).resolves.toMatchObject({
      unit: { propertyName: "House", propertyAddress: "1 Test Street" },
      safetyGuidance: [{ title: "Possible fire" }],
    });
  });

  it("gives no guidance in any other status, even with a hazard", async () => {
    findFirst.mockResolvedValue({
      ...row,
      status: RequestStatus.READY_FOR_DISPATCH,
    });

    await expect(
      service.find("user-1", { id: "request-1" }),
    ).resolves.toMatchObject({ safetyGuidance: [] });
  });
});
