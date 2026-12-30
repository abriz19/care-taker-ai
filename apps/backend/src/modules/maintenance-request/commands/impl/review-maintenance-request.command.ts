import { Command } from "@nestjs/cqrs";
import type { MaintenanceCategory, Urgency } from "@prisma/client";

import type { AuthUser } from "@infrastructure/auth";
import type { ManagedRequest } from "../../services/managed-request";

export interface ReviewMaintenanceRequestPayload {
  requestId: string;
  category: MaintenanceCategory;
  urgency: Urgency;
  /** The updatedAt of the request that the manager decided on. */
  seenUpdatedAt: Date;
}

export class ReviewMaintenanceRequestCommand extends Command<ManagedRequest> {
  constructor(
    public readonly user: AuthUser,
    public readonly payload: ReviewMaintenanceRequestPayload,
  ) {
    super();
  }
}
