import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { UserRole } from "@prisma/client";

import type { PrismaService } from "@infrastructure/prisma";
import { UserAccessService } from "./user-access.service";

describe("UserAccessService", () => {
  const user = { firebaseUid: "uid-1" };
  const findUnique = jest.fn();
  const service = new UserAccessService({
    user: { findUnique },
  } as unknown as PrismaService);

  it("returns the id of a user with the role", async () => {
    findUnique.mockResolvedValue({ id: "user-1", role: UserRole.TENANT });

    await expect(service.requireRole(user, UserRole.TENANT)).resolves.toBe(
      "user-1",
    );
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { firebaseUid: "uid-1" } }),
    );
  });

  it("refuses a session that no longer counts before looking at the role", async () => {
    findUnique.mockResolvedValue({
      id: "user-1",
      role: UserRole.PROPERTY_MANAGER,
      email: "owner@example.test",
    });

    await expect(
      service.requireRole(user, UserRole.TENANT),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it.each([
    ["another role", { id: "user-1", role: UserRole.PROPERTY_MANAGER }],
    ["no role", { id: "user-1", role: null }],
    ["no account yet", null],
  ])("refuses a user with %s", async (_case, found) => {
    findUnique.mockResolvedValue(found);

    await expect(
      service.requireRole(user, UserRole.TENANT),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
