import { Query } from "@nestjs/cqrs";

import type { AuthUser } from "@infrastructure/auth";
import type { TenantRequest } from "../../services/tenant-request.service";

export class FindMyRequestQuery extends Query<TenantRequest> {
  constructor(
    public readonly user: AuthUser,
    public readonly id: string,
  ) {
    super();
  }
}
