import { NotFoundException } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { UserRole } from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import { UserAccessService } from "@shared/user";
import { lockTenant } from "../../services/locks";
import {
  OPEN_INVITATION,
  TENANT_SELECT,
  toManagedTenant,
  type ManagedTenant,
} from "../../services/managed-property";
import { safeWrite } from "../../services/safe-write";
import { EndTenancyCommand } from "../impl/end-tenancy.command";

@CommandHandler(EndTenancyCommand)
export class EndTenancyHandler implements ICommandHandler<EndTenancyCommand> {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly userAccess: UserAccessService,
  ) {}

  async execute({ user, tenantId }: EndTenancyCommand): Promise<ManagedTenant> {
    const managerId = await this.userAccess.requireRole(
      user,
      UserRole.PROPERTY_MANAGER,
    );
    const own = { id: tenantId, unit: { property: { managerId } } };

    const tenant = await safeWrite(() =>
      this.prismaService.$transaction(async (tx) => {
        await lockTenant(tx, tenantId);
        const now = new Date();
        // A repeat keeps the first date.
        await tx.tenant.updateMany({
          where: { ...own, endedAt: null },
          data: { endedAt: now },
        });
        await tx.invitation.updateMany({
          where: { tenant: own, ...OPEN_INVITATION },
          data: { revokedAt: now },
        });

        const ended = await tx.tenant.findFirst({
          where: own,
          select: TENANT_SELECT,
        });
        if (!ended) throw new NotFoundException("Tenant not found.");

        return ended;
      }),
    );

    return toManagedTenant(tenant);
  }
}
