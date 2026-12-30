import type { Prisma } from "@prisma/client";

import { QUESTIONS, reviewPermission } from "../domain";
import {
  toClarificationView,
  type ClarificationView,
} from "./clarification-view";
import { toUnitView, UNIT_SELECT, type UnitView } from "./unit-view";

export const MANAGED_SUMMARY_SELECT = {
  id: true,
  status: true,
  urgency: true,
  category: true,
  reviewReason: true,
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
  photos: {
    select: { id: true, objectKey: true },
    orderBy: { position: "asc" },
  },
  visitWindows: {
    select: { startsAt: true, endsAt: true },
    orderBy: [{ startsAt: "asc" }, { endsAt: "asc" }],
  },
  triageResults: {
    select: {
      category: true,
      urgency: true,
      hazards: true,
      suspectedCause: true,
      safetyConcerns: true,
      confidence: true,
      questions: true,
      createdAt: true,
    },
    orderBy: { round: "desc" },
    take: 1,
  },
  clarifications: {
    select: { id: true, key: true, answer: true },
    orderBy: [{ round: "asc" }, { key: "asc" }],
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
    // A submit writes SUBMITTED, PHOTO_SKIPPED and SAFETY_CHECKED at the same time; ActivityType declares them in that order. The notes put several skipped photos in the order of the form.
    orderBy: [
      { createdAt: "asc" },
      { type: "asc" },
      { note: "asc" },
      { id: "asc" },
    ],
  },
} satisfies Prisma.MaintenanceRequestSelect;

type SummaryRow = Prisma.MaintenanceRequestGetPayload<{
  select: typeof MANAGED_SUMMARY_SELECT;
}>;
type RequestRow = Prisma.MaintenanceRequestGetPayload<{
  select: typeof MANAGED_REQUEST_SELECT;
}>;
type ActivityRow = RequestRow["activities"][number];
type TriageRow = RequestRow["triageResults"][number];
type Triage = Omit<TriageRow, "questions"> & { questions: string[] };

export type ManagedRequestSummary = Omit<SummaryRow, "unit"> & {
  unit: UnitView;
};

export interface ManagedRequestPage {
  items: ManagedRequestSummary[];
  totalCount: number;
}

export type ManagedRequest = Omit<
  RequestRow,
  "unit" | "activities" | "triageResults" | "clarifications"
> & {
  unit: UnitView;
  reviewable: boolean;
  /** Of the latest round that has one. */
  triage: Triage | null;
  clarifications: ClarificationView[];
  activities: (Omit<ActivityRow, "actorUserId"> & { byUser: boolean })[];
};

export const toManagedSummary = ({
  unit,
  ...request
}: SummaryRow): ManagedRequestSummary => ({
  ...request,
  unit: toUnitView(unit),
});

const toTriage = ({ questions, ...triage }: TriageRow): Triage => ({
  ...triage,
  questions: questions.map((key) => QUESTIONS[key].text),
});

export const toManagedRequest = ({
  unit,
  activities,
  triageResults,
  clarifications,
  ...request
}: RequestRow): ManagedRequest => ({
  ...request,
  unit: toUnitView(unit),
  reviewable: reviewPermission(request).reviewable,
  triage: triageResults[0] ? toTriage(triageResults[0]) : null,
  clarifications: clarifications.map(toClarificationView),
  activities: activities.map(({ actorUserId, ...activity }) => ({
    ...activity,
    byUser: actorUserId !== null,
  })),
});
