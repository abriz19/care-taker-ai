import { Command } from "@nestjs/cqrs";
import type { User } from "@prisma/client";

import type { AuthUser } from "@infrastructure/auth";

export class SyncCurrentUserCommand extends Command<User> {
  constructor(public readonly user: AuthUser) {
    super();
  }
}
