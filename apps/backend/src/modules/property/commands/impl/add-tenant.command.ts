import { Command } from "@nestjs/cqrs";

import type { AuthUser } from "@infrastructure/auth";
import type { ManagedTenant } from "../../services/managed-property";

export interface TenantDetails {
  name: string;
  email: string;
  phone?: string | null;
}

export class AddTenantCommand extends Command<ManagedTenant> {
  constructor(
    public readonly user: AuthUser,
    public readonly unitId: string,
    public readonly details: TenantDetails,
  ) {
    super();
  }
}
