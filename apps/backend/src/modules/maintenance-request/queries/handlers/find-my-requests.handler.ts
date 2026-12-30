import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { UserRole } from "@prisma/client";

import { UserAccessService } from "@shared/user";
import {
  TenantRequestService,
  type TenantRequest,
} from "../../services/tenant-request.service";
import { FindMyRequestsQuery } from "../impl/find-my-requests.query";

@QueryHandler(FindMyRequestsQuery)
export class FindMyRequestsHandler implements IQueryHandler<FindMyRequestsQuery> {
  constructor(
    private readonly userAccess: UserAccessService,
    private readonly tenantRequests: TenantRequestService,
  ) {}

  async execute({ user }: FindMyRequestsQuery): Promise<TenantRequest[]> {
    const userId = await this.userAccess.requireRole(user, UserRole.TENANT);

    return this.tenantRequests.list(userId);
  }
}
