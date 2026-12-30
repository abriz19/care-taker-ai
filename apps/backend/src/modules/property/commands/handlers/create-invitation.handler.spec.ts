import { ConflictException, NotFoundException } from "@nestjs/common";

import type { PrismaService } from "@infrastructure/prisma";
import type { UserAccessService } from "@shared/user";
import { hashInvitationToken } from "../../services/invitation-token";
import { CreateInvitationCommand } from "../impl/create-invitation.command";
import { CreateInvitationHandler } from "./create-invitation.handler";

const DAY = 24 * 60 * 60 * 1000;

describe("CreateInvitationHandler", () => {
  const findFirst = jest.fn();
  const updateMany = jest.fn();
  const create = jest.fn();
  const tx = {
    $queryRaw: jest.fn(),
    tenant: { findFirst },
    invitation: { updateMany, create },
  };
  const handler = new CreateInvitationHandler(
    {
      $transaction: (run: (client: unknown) => unknown) => run(tx),
    } as unknown as PrismaService,
    {
      requireRole: jest.fn(() => Promise.resolve("manager-1")),
    } as unknown as UserAccessService,
  );
  const execute = () =>
    handler.execute(
      new CreateInvitationCommand({ firebaseUid: "uid-1" }, "tenant-1"),
    );

  beforeEach(() => {
    jest.clearAllMocks();
    findFirst.mockResolvedValue({ userId: null, endedAt: null });
    create.mockImplementation(
      ({ data }: { data: { expiresAt: Date } }): Promise<object> =>
        Promise.resolve({ expiresAt: data.expiresAt }),
    );
  });

  it("stores the hash of the token, valid for 7 days, and revokes open links", async () => {
    const before = Date.now();
    const { token, expiresAt } = await execute();

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          tenantId: "tenant-1",
          tokenHash: hashInvitationToken(token),
          expiresAt,
        },
      }),
    );
    expect(JSON.stringify(create.mock.calls)).not.toContain(token);
    expect(expiresAt.getTime() - before).toBeGreaterThanOrEqual(7 * DAY);
    expect(expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(7 * DAY);
    expect(updateMany).toHaveBeenCalledWith({
      where: { tenantId: "tenant-1", acceptedAt: null, revokedAt: null },
      data: { revokedAt: expect.any(Date) as unknown },
    });
  });

  it.each([
    ["is unknown or another manager's", null, NotFoundException],
    ["has access", { userId: "user-1", endedAt: null }, ConflictException],
    ["moved out", { userId: null, endedAt: new Date() }, ConflictException],
  ])("refuses a tenant who %s", async (_case, tenant, error) => {
    findFirst.mockResolvedValue(tenant);

    await expect(execute()).rejects.toBeInstanceOf(error);
    expect(updateMany).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
});
