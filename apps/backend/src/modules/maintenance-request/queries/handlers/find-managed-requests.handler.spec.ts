import type { PrismaService } from "@infrastructure/prisma";
import type { UserAccessService } from "@shared/user";
import {
  FindManagedRequestsQuery,
  type FindManagedRequestsPayload,
} from "../impl/find-managed-requests.query";
import { FindManagedRequestsHandler } from "./find-managed-requests.handler";

describe("FindManagedRequestsHandler", () => {
  const findMany = jest.fn().mockResolvedValue([]);
  const count = jest.fn().mockResolvedValue(30);
  const handler = new FindManagedRequestsHandler(
    { maintenanceRequest: { findMany, count } } as unknown as PrismaService,
    {
      requireRole: jest.fn().mockResolvedValue("manager-1"),
    } as unknown as UserAccessService,
  );
  const execute = (payload: FindManagedRequestsPayload) =>
    handler.execute(
      new FindManagedRequestsQuery({ firebaseUid: "uid-1" }, payload),
    );

  it("filters by the manager's properties and counts with the same filter", async () => {
    const where = {
      unit: { property: { managerId: "manager-1" } },
      status: "EMERGENCY",
      urgency: "EMERGENCY",
    };

    await expect(
      execute({
        filter: { status: "EMERGENCY", urgency: "EMERGENCY" },
        page: 2,
      }),
    ).resolves.toEqual({ items: [], totalCount: 30 });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where, skip: 25, take: 25 }),
    );
    expect(count).toHaveBeenCalledWith({ where });
  });

  const NEEDS_REVIEW = {
    OR: [{ reviewReason: { not: null } }, { status: "NEEDS_INFORMATION" }],
  };
  it.each([
    [true, NEEDS_REVIEW],
    [false, { NOT: NEEDS_REVIEW }],
  ])(
    "filters needsReview %s by reason and open questions, next to a status",
    async (needsReview, expected) => {
      await execute({ filter: { needsReview, status: "EMERGENCY" }, page: 1 });

      expect(count).toHaveBeenLastCalledWith({
        where: {
          unit: { property: { managerId: "manager-1" } },
          status: "EMERGENCY",
          ...expected,
        },
      });
    },
  );

  it("treats a null filter value as no filter", async () => {
    await execute({
      filter: { status: null, urgency: null, needsReview: null },
      page: 1,
    });

    expect(count).toHaveBeenLastCalledWith({
      where: { unit: { property: { managerId: "manager-1" } } },
    });
  });
});
