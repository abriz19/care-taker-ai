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
import { UpdateUnitCommand } from "../impl/update-unit.command";

@CommandHandler(UpdateUnitCommand)
export class UpdateUnitHandler implements ICommandHandler<UpdateUnitCommand> {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly userAccess: UserAccessService,
  ) {}

  async execute({ user, id, label }: UpdateUnitCommand): Promise<ManagedUnit> {
    const managerId = await this.userAccess.requireRole(
      user,
      UserRole.PROPERTY_MANAGER,
    );
    const unit = await safeWrite(
      () =>
        this.prismaService.unit.update({
          where: { id, property: { managerId } },
          data: { label },
          select: UNIT_SELECT,
        }),
      {
        notFound: "Unit not found.",
        unique: "This property already has a unit with this name.",
      },
    );

    return toManagedUnit(unit);
  }
}
