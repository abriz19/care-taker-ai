import { Command } from "@nestjs/cqrs";

import type { AuthUser } from "@infrastructure/auth";
import type { ManagedTenant } from "../../services/managed-property";
import type { TenantDetails } from "./add-tenant.command";

export class UpdateTenantCommand extends Command<ManagedTenant> {
  constructor(
    public readonly user: AuthUser,
    public readonly id: string,
    public readonly details: TenantDetails,
  ) {
    super();
  }
}
