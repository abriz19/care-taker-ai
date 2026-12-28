import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { UserRole } from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import { UserAccessService } from "@shared/user";
import {
  TENANT_SELECT,
  toManagedTenant,
  type ManagedTenant,
} from "../../services/managed-property";
import { safeWrite } from "../../services/safe-write";
import { UpdateTenantCommand } from "../impl/update-tenant.command";

@CommandHandler(UpdateTenantCommand)
export class UpdateTenantHandler implements ICommandHandler<UpdateTenantCommand> {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly userAccess: UserAccessService,
  ) {}

  async execute({
    user,
    id,
    details: { name, email, phone },
  }: UpdateTenantCommand): Promise<ManagedTenant> {
    const managerId = await this.userAccess.requireRole(
      user,
      UserRole.PROPERTY_MANAGER,
    );
    const tenant = await safeWrite(
      () =>
        this.prismaService.tenant.update({
          where: { id, unit: { property: { managerId } } },
          // The input replaces all details, so a missing phone removes it.
          data: { name, email, phone: phone ?? null },
          select: TENANT_SELECT,
        }),
      { notFound: "Tenant not found." },
    );

    return toManagedTenant(tenant);
  }
}
