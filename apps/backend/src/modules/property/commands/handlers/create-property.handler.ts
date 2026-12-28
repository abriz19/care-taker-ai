import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { UserRole } from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import { UserAccessService } from "@shared/user";
import {
  PROPERTY_SELECT,
  toManagedProperty,
  type ManagedProperty,
} from "../../services/managed-property";
import { safeWrite } from "../../services/safe-write";
import { CreatePropertyCommand } from "../impl/create-property.command";

@CommandHandler(CreatePropertyCommand)
export class CreatePropertyHandler implements ICommandHandler<CreatePropertyCommand> {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly userAccess: UserAccessService,
  ) {}

  async execute({
    user,
    details: { name, address },
  }: CreatePropertyCommand): Promise<ManagedProperty> {
    const managerId = await this.userAccess.requireRole(
      user,
      UserRole.PROPERTY_MANAGER,
    );
    const property = await safeWrite(() =>
      this.prismaService.property.create({
        data: { managerId, name, address },
        select: PROPERTY_SELECT,
      }),
    );

    return toManagedProperty(property);
  }
}
