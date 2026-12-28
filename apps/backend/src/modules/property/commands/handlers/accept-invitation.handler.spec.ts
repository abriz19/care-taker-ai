import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { UserRole } from "@prisma/client";

import type { PrismaService } from "@infrastructure/prisma";
import { hashInvitationToken } from "../../services/invitation-token";
import { AcceptInvitationCommand } from "../impl/accept-invitation.command";
import { AcceptInvitationHandler } from "./accept-invitation.handler";

/** What needs a real database is in test/property.integration-spec.ts. */
describe("AcceptInvitationHandler", () => {
  const token = "secret-token";
  const stored = { id: "user-1", role: UserRole.TENANT };
  const user = {
    updateMany: jest.fn(),
    findUnique: jest.fn(),
    findUniqueOrThrow: jest.fn(),
  };
  const invitation = {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    updateMany: jest.fn(),
  };
  const tenant = { findFirst: jest.fn(), update: jest.fn() };
  const tx = { $queryRaw: jest.fn(), user, invitation, tenant };
  const handler = new AcceptInvitationHandler({
    $transaction: (run: (client: unknown) => unknown) => run(tx),
  } as unknown as PrismaService);
  const execute = () =>
    handler.execute(
      new AcceptInvitationCommand({ firebaseUid: "uid-1" }, token),
    );

  beforeEach(() => {
    jest.resetAllMocks();
    user.updateMany.mockResolvedValue({ count: 1 });
    user.findUnique.mockResolvedValue(stored);
    user.findUniqueOrThrow.mockResolvedValue(stored);
    invitation.findUnique.mockResolvedValue({
      tenantId: "tenant-1",
      tenant: { unitId: "unit-1" },
    });
    invitation.updateMany.mockResolvedValue({ count: 1 });
    invitation.findFirst.mockResolvedValue(null);
    tenant.findFirst.mockResolvedValue(null);
  });

  it("links the account, looking the link up by its hash only", async () => {
    await expect(execute()).resolves.toBe(stored);

    expect(tenant.update).toHaveBeenCalledWith({
      where: { id: "tenant-1" },
      data: { userId: "user-1" },
    });
    expect(invitation.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tokenHash: hashInvitationToken(token) },
      }),
    );
    expect(
      JSON.stringify([
        invitation.findUnique.mock.calls,
        invitation.updateMany.mock.calls,
      ]),
    ).not.toContain(token);
  });

  it("refuses an account that was never set up", async () => {
    user.findUnique.mockResolvedValue(null);

    await expect(execute()).rejects.toBeInstanceOf(ForbiddenException);
    expect(invitation.findUnique).not.toHaveBeenCalled();
  });

  it("refuses a manager whatever the link is", async () => {
    user.findUnique.mockResolvedValue({
      id: "user-1",
      role: UserRole.PROPERTY_MANAGER,
    });

    await expect(execute()).rejects.toBeInstanceOf(ConflictException);
    expect(invitation.findUnique).not.toHaveBeenCalled();
  });

  it("refuses a link that is not open any more", async () => {
    invitation.updateMany.mockResolvedValue({ count: 0 });

    await expect(execute()).rejects.toBeInstanceOf(NotFoundException);
    expect(tenant.update).not.toHaveBeenCalled();
  });

  it("refuses a second tenancy of the same unit", async () => {
    tenant.findFirst.mockResolvedValue({ id: "tenant-2" });

    await expect(execute()).rejects.toBeInstanceOf(ConflictException);
    expect(tenant.update).not.toHaveBeenCalled();
  });
});
