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
import { AddTenantCommand } from "../impl/add-tenant.command";

@CommandHandler(AddTenantCommand)
export class AddTenantHandler implements ICommandHandler<AddTenantCommand> {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly userAccess: UserAccessService,
  ) {}

  async execute({
    user,
    unitId,
    details: { name, email, phone },
  }: AddTenantCommand): Promise<ManagedTenant> {
    const managerId = await this.userAccess.requireRole(
      user,
      UserRole.PROPERTY_MANAGER,
    );
    const tenant = await safeWrite(
      () =>
        this.prismaService.tenant.create({
          data: {
            name,
            email,
            phone,
            unit: { connect: { id: unitId, property: { managerId } } },
          },
          select: TENANT_SELECT,
        }),
      { notFound: "Unit not found." },
    );

    return toManagedTenant(tenant);
  }
}
