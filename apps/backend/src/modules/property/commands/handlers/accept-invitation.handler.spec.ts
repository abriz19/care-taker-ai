import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { UserRole } from "@prisma/client";

import type { AuthUser } from "@infrastructure/auth";
import type { PrismaService } from "@infrastructure/prisma";
import { hashInvitationToken } from "../../services/invitation-token";
import { AcceptInvitationCommand } from "../impl/accept-invitation.command";
import { AcceptInvitationHandler } from "./accept-invitation.handler";

/** What needs a real database is in test/property.integration-spec.ts. */
describe("AcceptInvitationHandler", () => {
  const token = "secret-token";
  const email = "tenant@example.test";
  const signedInAt = new Date("2030-01-01T12:00:00.000Z");
  const session: AuthUser = {
    firebaseUid: "uid-1",
    email,
    emailVerified: true,
    signedInAt,
  };
  const stored = {
    id: "user-1",
    role: null as UserRole | null,
    email: null,
    sessionsValidFrom: null,
  };
  const updated = { ...stored, role: UserRole.TENANT, email };
  const user = { findUnique: jest.fn(), update: jest.fn() };
  const invitation = {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    updateMany: jest.fn(),
  };
  const tenant = {
    findUniqueOrThrow: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
  };
  const tx = { $queryRaw: jest.fn(), user, invitation, tenant };
  const handler = new AcceptInvitationHandler({
    $transaction: (run: (client: unknown) => unknown) => run(tx),
  } as unknown as PrismaService);
  const execute = (change: Partial<AuthUser> = {}) =>
    handler.execute(
      new AcceptInvitationCommand({ ...session, ...change }, token),
    );

  beforeEach(() => {
    jest.resetAllMocks();
    user.findUnique.mockResolvedValue(stored);
    user.update.mockResolvedValue(updated);
    invitation.findUnique.mockResolvedValue({ tenantId: "tenant-1" });
    invitation.updateMany.mockResolvedValue({ count: 1 });
    invitation.findFirst.mockResolvedValue(null);
    tenant.findUniqueOrThrow.mockResolvedValue({ email, unitId: "unit-1" });
    tenant.findFirst.mockResolvedValue(null);
  });

  it("links the account, looking the link up by its hash only", async () => {
    await expect(execute()).resolves.toBe(updated);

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

  const earlier = new Date("2030-01-01T11:00:00.000Z");
  const later = new Date("2030-01-01T13:00:00.000Z");

  it.each([
    ["a new account", null, null, signedInAt],
    ["a tenant without a stored time", UserRole.TENANT, null, signedInAt],
    ["a tenant with an earlier time", UserRole.TENANT, earlier, signedInAt],
    // An operator can take a role away; the time stays.
    ["an account with a later time", null, later, later],
  ])(
    "counts sessions from the later time on: %s",
    async (_case, role, sessionsValidFrom, expected) => {
      user.findUnique.mockResolvedValue({ ...stored, role, sessionsValidFrom });
      await execute();

      expect(user.update).toHaveBeenCalledWith({
        where: { id: "user-1" },
        data: { role: UserRole.TENANT, email, sessionsValidFrom: expected },
      });
    },
  );

  it("changes nothing when the same account repeats", async () => {
    const account = { ...stored, role: UserRole.TENANT, email };
    user.findUnique.mockResolvedValue(account);
    invitation.findFirst.mockResolvedValue({ id: "invitation-1" });

    await expect(execute()).resolves.toBe(account);
    expect(user.update).not.toHaveBeenCalled();
  });

  it.each([
    ["an unconfirmed address", { emailVerified: false }, ForbiddenException],
    ["no address", { email: undefined }, ForbiddenException],
    ["no sign-in time", { signedInAt: undefined }, UnauthorizedException],
  ])("refuses %s before looking for the link", async (_case, change, error) => {
    await expect(execute(change)).rejects.toBeInstanceOf(error);
    expect(invitation.findUnique).not.toHaveBeenCalled();
    expect(user.update).not.toHaveBeenCalled();
  });

  it("refuses another address than the one of the tenant record", async () => {
    await expect(
      execute({ email: "other@example.test" }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tenant.update).not.toHaveBeenCalled();
    expect(user.update).not.toHaveBeenCalled();
  });

  it("refuses an account that was never set up", async () => {
    user.findUnique.mockResolvedValue(null);

    await expect(execute()).rejects.toBeInstanceOf(ForbiddenException);
    expect(invitation.findUnique).not.toHaveBeenCalled();
  });

  it("refuses a manager whatever the link is", async () => {
    user.findUnique.mockResolvedValue({
      ...stored,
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
