import { Query } from "@nestjs/cqrs";

import type { AuthUser } from "@infrastructure/auth";
import type { TenantRequest } from "../../services/tenant-request.service";

export class FindMyRequestsQuery extends Query<TenantRequest[]> {
  constructor(public readonly user: AuthUser) {
    super();
  }
}
