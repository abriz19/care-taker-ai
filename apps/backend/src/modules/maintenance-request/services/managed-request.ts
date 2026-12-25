import type { Prisma } from "@prisma/client";

import { toUnitView, UNIT_SELECT, type UnitView } from "./unit-view";

export const MANAGED_SUMMARY_SELECT = {
  id: true,
  status: true,
  urgency: true,
  category: true,
  description: true,
  createdAt: true,
  unit: { select: UNIT_SELECT },
} satisfies Prisma.MaintenanceRequestSelect;

export const MANAGED_REQUEST_SELECT = {
  ...MANAGED_SUMMARY_SELECT,
  hazards: true,
  safetyRules: true,
  permissionToEnter: true,
  accessInstructions: true,
  contactName: true,
  contactPhone: true,
  contactEmail: true,
  updatedAt: true,
  visitWindows: {
    select: { startsAt: true, endsAt: true },
    orderBy: [{ startsAt: "asc" }, { endsAt: "asc" }],
  },
  activities: {
    select: {
      id: true,
      type: true,
      actorUserId: true,
      fromStatus: true,
      toStatus: true,
      note: true,
      createdAt: true,
    },
    // A submit writes SUBMITTED and SAFETY_CHECKED at the same time; ActivityType declares those two in that order.
    orderBy: [{ createdAt: "asc" }, { type: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.MaintenanceRequestSelect;

type SummaryRow = Prisma.MaintenanceRequestGetPayload<{
  select: typeof MANAGED_SUMMARY_SELECT;
}>;
type RequestRow = Prisma.MaintenanceRequestGetPayload<{
  select: typeof MANAGED_REQUEST_SELECT;
}>;
type ActivityRow = RequestRow["activities"][number];

export type ManagedRequestSummary = Omit<SummaryRow, "unit"> & {
  unit: UnitView;
};

export interface ManagedRequestPage {
  items: ManagedRequestSummary[];
  totalCount: number;
}

export type ManagedRequest = Omit<RequestRow, "unit" | "activities"> & {
  unit: UnitView;
  activities: (Omit<ActivityRow, "actorUserId"> & { byUser: boolean })[];
};

export const toManagedSummary = ({
  unit,
  ...request
}: SummaryRow): ManagedRequestSummary => ({
  ...request,
  unit: toUnitView(unit),
});

export const toManagedRequest = ({
  unit,
  activities,
  ...request
}: RequestRow): ManagedRequest => ({
  ...request,
  unit: toUnitView(unit),
  activities: activities.map(({ actorUserId, ...activity }) => ({
    ...activity,
    byUser: actorUserId !== null,
  })),
});
