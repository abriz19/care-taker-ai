import { ConflictException, NotFoundException } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { UserRole } from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import { UserAccessService } from "@shared/user";
import {
  createInvitationToken,
  hashInvitationToken,
} from "../../services/invitation-token";
import { lockTenant } from "../../services/locks";
import { OPEN_INVITATION } from "../../services/managed-property";
import { safeWrite } from "../../services/safe-write";
import {
  CreateInvitationCommand,
  type CreatedInvitation,
} from "../impl/create-invitation.command";

const VALID_FOR_MS = 7 * 24 * 60 * 60 * 1000;

@CommandHandler(CreateInvitationCommand)
export class CreateInvitationHandler implements ICommandHandler<CreateInvitationCommand> {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly userAccess: UserAccessService,
  ) {}

  async execute({
    user,
    tenantId,
  }: CreateInvitationCommand): Promise<CreatedInvitation> {
    const managerId = await this.userAccess.requireRole(
      user,
      UserRole.PROPERTY_MANAGER,
    );
    const token = createInvitationToken();
    const tokenHash = hashInvitationToken(token);

    const expiresAt = await safeWrite(() =>
      this.prismaService.$transaction(async (tx) => {
        await lockTenant(tx, tenantId);
        const tenant = await tx.tenant.findFirst({
          where: { id: tenantId, unit: { property: { managerId } } },
          select: { userId: true, endedAt: true },
        });
        if (!tenant) throw new NotFoundException("Tenant not found.");
        if (tenant.endedAt) {
          throw new ConflictException("This tenancy has ended.");
        }
        if (tenant.userId) {
          throw new ConflictException("This tenant already has access.");
        }

        const now = new Date();
        await tx.invitation.updateMany({
          where: { tenantId, ...OPEN_INVITATION },
          data: { revokedAt: now },
        });
        const invitation = await tx.invitation.create({
          data: {
            tenantId,
            tokenHash,
            expiresAt: new Date(now.getTime() + VALID_FOR_MS),
          },
          select: { expiresAt: true },
        });

        return invitation.expiresAt;
      }),
    );

    return { token, expiresAt };
  }
}
