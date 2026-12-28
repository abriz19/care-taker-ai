import { Command } from "@nestjs/cqrs";

import type { AuthUser } from "@infrastructure/auth";
import type { ManagedTenant } from "../../services/managed-property";

export class EndTenancyCommand extends Command<ManagedTenant> {
  constructor(
    public readonly user: AuthUser,
    public readonly tenantId: string,
  ) {
    super();
  }
}
