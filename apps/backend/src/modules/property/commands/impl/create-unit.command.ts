import { Command } from "@nestjs/cqrs";

import type { AuthUser } from "@infrastructure/auth";
import type { ManagedUnit } from "../../services/managed-property";

export class CreateUnitCommand extends Command<ManagedUnit> {
  constructor(
    public readonly user: AuthUser,
    public readonly propertyId: string,
    public readonly label: string,
  ) {
    super();
  }
}
