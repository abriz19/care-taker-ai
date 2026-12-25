import { registerEnumType } from "@nestjs/graphql";
import {
  ActivityType,
  MaintenanceCategory,
  RequestStatus,
  SafetyHazard,
  Urgency,
} from "@prisma/client";

// Prisma's enums, so stored values need no mapping.
registerEnumType(RequestStatus, { name: "RequestStatus" });
registerEnumType(Urgency, { name: "Urgency" });
registerEnumType(MaintenanceCategory, { name: "MaintenanceCategory" });
registerEnumType(SafetyHazard, { name: "SafetyHazard" });
registerEnumType(ActivityType, { name: "ActivityType" });

export {
  ActivityType,
  MaintenanceCategory,
  RequestStatus,
  SafetyHazard,
  Urgency,
};
