import { Command } from "@nestjs/cqrs";
import type { User } from "@prisma/client";

import type { AuthUser } from "@infrastructure/auth";

export class AcceptInvitationCommand extends Command<User> {
  constructor(
    public readonly user: AuthUser,
    public readonly token: string,
  ) {
    super();
  }
}
