import { NotFoundException } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { UserRole } from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import { UserAccessService } from "@shared/user";
import {
  MANAGED_REQUEST_SELECT,
  toManagedRequest,
  type ManagedRequest,
} from "../../services/managed-request";
import { FindManagedRequestQuery } from "../impl/find-managed-request.query";

@QueryHandler(FindManagedRequestQuery)
export class FindManagedRequestHandler implements IQueryHandler<FindManagedRequestQuery> {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly userAccess: UserAccessService,
  ) {}

  async execute({
    user,
    id,
  }: FindManagedRequestQuery): Promise<ManagedRequest> {
    const managerId = await this.userAccess.requireRole(
      user,
      UserRole.PROPERTY_MANAGER,
    );
    const request = await this.prismaService.maintenanceRequest.findFirst({
      where: { id, unit: { property: { managerId } } },
      select: MANAGED_REQUEST_SELECT,
    });
    if (!request) throw new NotFoundException("Request not found.");

    return toManagedRequest(request);
  }
}
