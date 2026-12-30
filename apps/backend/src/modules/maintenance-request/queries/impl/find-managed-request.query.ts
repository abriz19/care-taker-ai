import { Query } from "@nestjs/cqrs";

import type { AuthUser } from "@infrastructure/auth";
import type { ManagedRequest } from "../../services/managed-request";

export class FindManagedRequestQuery extends Query<ManagedRequest> {
  constructor(
    public readonly user: AuthUser,
    public readonly id: string,
  ) {
    super();
  }
}
