import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { UserRole } from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import { UserAccessService } from "@shared/user";
import {
  rentedBy,
  toUnitView,
  UNIT_SELECT,
  type UnitView,
} from "../../services/unit-view";
import { FindMyUnitsQuery } from "../impl/find-my-units.query";

@QueryHandler(FindMyUnitsQuery)
export class FindMyUnitsHandler implements IQueryHandler<FindMyUnitsQuery> {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly userAccess: UserAccessService,
  ) {}

  async execute({ user }: FindMyUnitsQuery): Promise<UnitView[]> {
    const userId = await this.userAccess.requireRole(user, UserRole.TENANT);
    const units = await this.prismaService.unit.findMany({
      where: rentedBy(userId),
      select: UNIT_SELECT,
      orderBy: [{ property: { name: "asc" } }, { label: "asc" }, { id: "asc" }],
    });

    return units.map(toUnitView);
  }
}
