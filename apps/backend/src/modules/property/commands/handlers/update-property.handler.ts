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
import { UpdatePropertyCommand } from "../impl/update-property.command";

@CommandHandler(UpdatePropertyCommand)
export class UpdatePropertyHandler implements ICommandHandler<UpdatePropertyCommand> {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly userAccess: UserAccessService,
  ) {}

  async execute({
    user,
    id,
    details: { name, address },
  }: UpdatePropertyCommand): Promise<ManagedProperty> {
    const managerId = await this.userAccess.requireRole(
      user,
      UserRole.PROPERTY_MANAGER,
    );
    const property = await safeWrite(
      () =>
        this.prismaService.property.update({
          where: { id, managerId },
          data: { name, address },
          select: PROPERTY_SELECT,
        }),
      { notFound: "Property not found." },
    );

    return toManagedProperty(property);
  }
}
