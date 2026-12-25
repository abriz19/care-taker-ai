import type { PrismaService } from "@infrastructure/prisma";
import type { UserAccessService } from "@shared/user";
import { FindMyUnitsQuery } from "../impl/find-my-units.query";
import { FindMyUnitsHandler } from "./find-my-units.handler";

describe("FindMyUnitsHandler", () => {
  it("lists the units the tenant rents now", async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: "unit-1",
        label: "Unit 1",
        property: { name: "House", address: "1 Test Street" },
      },
    ]);
    const handler = new FindMyUnitsHandler(
      { unit: { findMany } } as unknown as PrismaService,
      {
        requireRole: jest.fn().mockResolvedValue("user-1"),
      } as unknown as UserAccessService,
    );

    await expect(
      handler.execute(new FindMyUnitsQuery({ firebaseUid: "uid-1" })),
    ).resolves.toEqual([
      {
        id: "unit-1",
        label: "Unit 1",
        propertyName: "House",
        propertyAddress: "1 Test Street",
      },
    ]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenants: { some: { userId: "user-1", endedAt: null } } },
      }),
    );
  });
});
