import { NotFoundException } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { UserRole } from "@prisma/client";

import { UserAccessService } from "@shared/user";
import {
  TenantRequestService,
  type TenantRequest,
} from "../../services/tenant-request.service";
import { FindMyRequestQuery } from "../impl/find-my-request.query";

@QueryHandler(FindMyRequestQuery)
export class FindMyRequestHandler implements IQueryHandler<FindMyRequestQuery> {
  constructor(
    private readonly userAccess: UserAccessService,
    private readonly tenantRequests: TenantRequestService,
  ) {}

  async execute({ user, id }: FindMyRequestQuery): Promise<TenantRequest> {
    const userId = await this.userAccess.requireRole(user, UserRole.TENANT);
    const request = await this.tenantRequests.find(userId, { id });
    if (!request) throw new NotFoundException("Request not found.");

    return request;
  }
}
