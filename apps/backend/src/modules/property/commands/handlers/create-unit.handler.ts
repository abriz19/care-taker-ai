import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { UserRole } from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import { UserAccessService } from "@shared/user";
import {
  toManagedUnit,
  UNIT_SELECT,
  type ManagedUnit,
} from "../../services/managed-property";
import { safeWrite } from "../../services/safe-write";
import { CreateUnitCommand } from "../impl/create-unit.command";

@CommandHandler(CreateUnitCommand)
export class CreateUnitHandler implements ICommandHandler<CreateUnitCommand> {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly userAccess: UserAccessService,
  ) {}

  async execute({
    user,
    propertyId,
    label,
  }: CreateUnitCommand): Promise<ManagedUnit> {
    const managerId = await this.userAccess.requireRole(
      user,
      UserRole.PROPERTY_MANAGER,
    );
    const unit = await safeWrite(
      () =>
        this.prismaService.unit.create({
          data: {
            label,
            property: { connect: { id: propertyId, managerId } },
          },
          select: UNIT_SELECT,
        }),
      {
        notFound: "Property not found.",
        unique: "This property already has a unit with this name.",
      },
    );

    return toManagedUnit(unit);
  }
}
