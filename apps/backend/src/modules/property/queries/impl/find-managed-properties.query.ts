import { Query } from "@nestjs/cqrs";

import type { AuthUser } from "@infrastructure/auth";
import type { ManagedProperty } from "../../services/managed-property";

export class FindManagedPropertiesQuery extends Query<ManagedProperty[]> {
  constructor(public readonly user: AuthUser) {
    super();
  }
}
