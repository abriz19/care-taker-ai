import { Command } from "@nestjs/cqrs";

import type { AuthUser } from "@infrastructure/auth";

export interface CreatedInvitation {
  /** Only here: it cannot be read again. */
  token: string;
  expiresAt: Date;
}

export class CreateInvitationCommand extends Command<CreatedInvitation> {
  constructor(
    public readonly user: AuthUser,
    public readonly tenantId: string,
  ) {
    super();
  }
}
