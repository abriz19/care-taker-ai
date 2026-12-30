import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { UserRole } from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import { UserAccessService } from "@shared/user";
import {
  PROPERTY_SELECT,
  toManagedProperty,
  type ManagedProperty,
} from "../../services/managed-property";
import { FindManagedPropertiesQuery } from "../impl/find-managed-properties.query";

@QueryHandler(FindManagedPropertiesQuery)
export class FindManagedPropertiesHandler implements IQueryHandler<FindManagedPropertiesQuery> {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly userAccess: UserAccessService,
  ) {}

  async execute({
    user,
  }: FindManagedPropertiesQuery): Promise<ManagedProperty[]> {
    const managerId = await this.userAccess.requireRole(
      user,
      UserRole.PROPERTY_MANAGER,
    );
    const properties = await this.prismaService.property.findMany({
      where: { managerId },
      select: PROPERTY_SELECT,
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });

    return properties.map(toManagedProperty);
  }
}
