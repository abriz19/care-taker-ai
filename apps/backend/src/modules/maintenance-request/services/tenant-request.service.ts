import { Injectable } from "@nestjs/common";
import { RequestStatus, type Prisma } from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import { guidanceFor, type SafetyGuidance } from "../domain";
import {
  toClarificationView,
  type ClarificationView,
} from "./clarification-view";
import type { StoredPhoto } from "./request-photos.service";
import { rentedBy, toUnitView, UNIT_SELECT, type UnitView } from "./unit-view";

const LIST_SIZE = 50;

const TENANT_REQUEST_SELECT = {
  id: true,
  status: true,
  description: true,
  permissionToEnter: true,
  accessInstructions: true,
  contactName: true,
  contactPhone: true,
  contactEmail: true,
  hazards: true,
  createdAt: true,
  updatedAt: true,
  triageRound: true,
  clarifications: {
    select: { id: true, key: true, round: true, answer: true },
    where: { answer: null },
    orderBy: { key: "asc" },
  },
  unit: { select: UNIT_SELECT },
  photos: {
    select: { id: true, objectKey: true },
    orderBy: { position: "asc" },
  },
  visitWindows: {
    select: { startsAt: true, endsAt: true },
    orderBy: [{ startsAt: "asc" }, { endsAt: "asc" }],
  },
} satisfies Prisma.MaintenanceRequestSelect;

type TenantRequestRow = Prisma.MaintenanceRequestGetPayload<{
  select: typeof TENANT_REQUEST_SELECT;
}>;

export type TenantRequest = Omit<
  TenantRequestRow,
  "hazards" | "unit" | "photos" | "triageRound" | "clarifications"
> & {
  unit: UnitView;
  photos: StoredPhoto[];
  safetyGuidance: SafetyGuidance[];
  openQuestions: ClarificationView[];
};

const toTenantRequest = ({
  hazards,
  unit,
  triageRound,
  clarifications,
  ...request
}: TenantRequestRow): TenantRequest => ({
  ...request,
  unit: toUnitView(unit),
  safetyGuidance:
    request.status === RequestStatus.EMERGENCY ? guidanceFor(hazards) : [],
  openQuestions:
    request.status === RequestStatus.NEEDS_INFORMATION
      ? clarifications
          .filter(({ round }) => round === triageRound)
          .map(toClarificationView)
      : [],
});

/** Reads a tenant's own requests, for units they still rent. */
@Injectable()
export class TenantRequestService {
  constructor(private readonly prismaService: PrismaService) {}

  async find(
    tenantUserId: string,
    key: { id: string } | { submissionId: string },
    client: Prisma.TransactionClient = this.prismaService,
  ): Promise<TenantRequest | null> {
    const row = await client.maintenanceRequest.findFirst({
      where: { ...key, tenantUserId, unit: rentedBy(tenantUserId) },
      select: TENANT_REQUEST_SELECT,
    });

    return row && toTenantRequest(row);
  }

  async list(tenantUserId: string): Promise<TenantRequest[]> {
    const rows = await this.prismaService.maintenanceRequest.findMany({
      where: { tenantUserId, unit: rentedBy(tenantUserId) },
      select: TENANT_REQUEST_SELECT,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: LIST_SIZE,
    });

    // No links for a whole list: it can hold 150 photos.
    return rows.map((row) => ({
      ...toTenantRequest(row),
      photos: row.photos.map(({ id }) => ({ id, objectKey: null })),
    }));
  }
}
