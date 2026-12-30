import { Query } from "@nestjs/cqrs";
import type { RequestStatus, Urgency } from "@prisma/client";

import type { AuthUser } from "@infrastructure/auth";
import type { ManagedRequestPage } from "../../services/managed-request";

export interface FindManagedRequestsPayload {
  filter?: {
    status?: RequestStatus | null;
    urgency?: Urgency | null;
    /** True for requests with a review reason or open questions, false for the others. */
    needsReview?: boolean | null;
  } | null;
  /** Starts at 1. */
  page: number;
}

export class FindManagedRequestsQuery extends Query<ManagedRequestPage> {
  constructor(
    public readonly user: AuthUser,
    public readonly payload: FindManagedRequestsPayload,
  ) {
    super();
  }
}
