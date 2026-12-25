import { registerEnumType } from "@nestjs/graphql";
import {
  ActivityType,
  MaintenanceCategory,
  RequestStatus,
  ReviewReason,
  SafetyHazard,
  TriageConfidence,
  Urgency,
} from "@prisma/client";

import type { ClarificationKind as Kind } from "../domain";

const ClarificationKind = {
  TEXT: "TEXT",
  YES_NO: "YES_NO",
} satisfies { [Value in Kind]: Value };

// Prisma's enums, so stored values need no mapping.
registerEnumType(RequestStatus, { name: "RequestStatus" });
registerEnumType(Urgency, { name: "Urgency" });
registerEnumType(MaintenanceCategory, { name: "MaintenanceCategory" });
registerEnumType(SafetyHazard, { name: "SafetyHazard" });
registerEnumType(TriageConfidence, { name: "TriageConfidence" });
registerEnumType(ReviewReason, { name: "ReviewReason" });
registerEnumType(ClarificationKind, { name: "ClarificationKind" });
registerEnumType(ActivityType, { name: "ActivityType" });

export {
  ActivityType,
  ClarificationKind,
  MaintenanceCategory,
  RequestStatus,
  ReviewReason,
  SafetyHazard,
  TriageConfidence,
  Urgency,
};
