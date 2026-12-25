import { Field, ID, Int, ObjectType } from "@nestjs/graphql";

import {
  ActivityType,
  MaintenanceCategory,
  RequestStatus,
  SafetyHazard,
  Urgency,
} from "../enums";
import { UnitModel } from "./unit.model";
import { VisitWindowModel } from "./visit-window.model";

@ObjectType("RequestActivity")
export class RequestActivityModel {
  @Field(() => ID)
  id: string;

  @Field(() => ActivityType)
  type: ActivityType;

  @Field({ description: "False means the system did it." })
  byUser: boolean;

  @Field(() => RequestStatus, { nullable: true })
  fromStatus: RequestStatus | null;

  @Field(() => RequestStatus, { nullable: true })
  toStatus: RequestStatus | null;

  @Field(() => String, { nullable: true })
  note: string | null;

  @Field(() => Date)
  createdAt: Date;
}

/** A row of the manager's list. */
@ObjectType("ManagedRequestSummary")
export class ManagedRequestSummaryModel {
  @Field(() => ID)
  id: string;

  @Field(() => RequestStatus)
  status: RequestStatus;

  @Field(() => Urgency, { nullable: true })
  urgency: Urgency | null;

  @Field(() => MaintenanceCategory, { nullable: true })
  category: MaintenanceCategory | null;

  @Field(() => UnitModel)
  unit: UnitModel;

  @Field()
  description: string;

  @Field(() => Date)
  createdAt: Date;
}

@ObjectType("ManagedRequestPage")
export class ManagedRequestPageModel {
  @Field(() => [ManagedRequestSummaryModel])
  items: ManagedRequestSummaryModel[];

  @Field(() => Int)
  totalCount: number;
}

/** What the manager of the property sees. */
@ObjectType("ManagedMaintenanceRequest")
export class ManagedMaintenanceRequestModel {
  @Field(() => ID)
  id: string;

  @Field(() => RequestStatus)
  status: RequestStatus;

  @Field(() => Urgency, { nullable: true })
  urgency: Urgency | null;

  @Field(() => MaintenanceCategory, { nullable: true })
  category: MaintenanceCategory | null;

  @Field(() => [SafetyHazard])
  hazards: SafetyHazard[];

  @Field(() => [String])
  safetyRules: string[];

  @Field(() => UnitModel)
  unit: UnitModel;

  @Field()
  description: string;

  @Field(() => [VisitWindowModel])
  visitWindows: VisitWindowModel[];

  @Field()
  permissionToEnter: boolean;

  @Field(() => String, { nullable: true })
  accessInstructions: string | null;

  @Field()
  contactName: string;

  @Field()
  contactPhone: string;

  @Field(() => String, { nullable: true })
  contactEmail: string | null;

  @Field(() => [RequestActivityModel], { description: "Oldest first." })
  activities: RequestActivityModel[];

  @Field(() => Date)
  createdAt: Date;

  @Field(() => Date)
  updatedAt: Date;
}
