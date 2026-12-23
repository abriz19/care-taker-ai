import { Query } from "@nestjs/cqrs";
import type { User } from "@prisma/client";

import type { AuthUser } from "@infrastructure/auth";

export class FindCurrentUserQuery extends Query<User> {
  constructor(public readonly user: AuthUser) {
    super();
  }
}
