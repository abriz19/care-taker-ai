import { Command } from "@nestjs/cqrs";

import type { AuthUser } from "@infrastructure/auth";
import type { ManagedProperty } from "../../services/managed-property";
import type { PropertyDetails } from "./create-property.command";

export class UpdatePropertyCommand extends Command<ManagedProperty> {
  constructor(
    public readonly user: AuthUser,
    public readonly id: string,
    public readonly details: PropertyDetails,
  ) {
    super();
  }
}
