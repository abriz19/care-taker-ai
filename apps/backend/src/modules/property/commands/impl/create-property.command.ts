import { Command } from "@nestjs/cqrs";

import type { AuthUser } from "@infrastructure/auth";
import type { ManagedProperty } from "../../services/managed-property";

export interface PropertyDetails {
  name: string;
  address: string;
}

export class CreatePropertyCommand extends Command<ManagedProperty> {
  constructor(
    public readonly user: AuthUser,
    public readonly details: PropertyDetails,
  ) {
    super();
  }
}
