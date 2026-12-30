import { NotFoundException } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { UserRole } from "@prisma/client";

import { UserAccessService } from "@shared/user";
import type { ManagedRequest } from "../../services/managed-request";
import { ManagedRequestService } from "../../services/managed-request.service";
import { FindManagedRequestQuery } from "../impl/find-managed-request.query";

@QueryHandler(FindManagedRequestQuery)
export class FindManagedRequestHandler implements IQueryHandler<FindManagedRequestQuery> {
  constructor(
    private readonly userAccess: UserAccessService,
    private readonly managedRequests: ManagedRequestService,
  ) {}

  async execute({
    user,
    id,
  }: FindManagedRequestQuery): Promise<ManagedRequest> {
    const managerId = await this.userAccess.requireRole(
      user,
      UserRole.PROPERTY_MANAGER,
    );
    const request = await this.managedRequests.find(managerId, id);
    if (!request) throw new NotFoundException("Request not found.");

    return request;
  }
}
