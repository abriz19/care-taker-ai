import { Command } from "@nestjs/cqrs";
import type { SafetyHazard } from "@prisma/client";

import type { AuthUser } from "@infrastructure/auth";
import type { VisitWindow } from "../../services/assert-visit-windows";
import type { TenantRequest } from "../../services/tenant-request.service";

export interface SubmitMaintenanceRequestPayload {
  submissionId: string;
  unitId: string;
  description: string;
  photoUploadIds: string[];
  reportedHazards: SafetyHazard[];
  visitWindows: VisitWindow[];
  permissionToEnter: boolean;
  accessInstructions?: string | null;
  contactName: string;
  contactPhone: string;
  contactEmail?: string | null;
}

export class SubmitMaintenanceRequestCommand extends Command<TenantRequest> {
  constructor(
    public readonly user: AuthUser,
    public readonly payload: SubmitMaintenanceRequestPayload,
  ) {
    super();
  }
}
