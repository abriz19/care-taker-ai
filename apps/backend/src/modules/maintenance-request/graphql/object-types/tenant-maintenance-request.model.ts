import { Field, ID, ObjectType } from "@nestjs/graphql";

import { RequestStatus } from "../enums";
import { ClarificationModel } from "./clarification.model";
import { UnitModel } from "./unit.model";
import { VisitWindowModel } from "./visit-window.model";

@ObjectType("SafetyGuidance")
export class SafetyGuidanceModel {
  @Field()
  title: string;

  @Field(() => [String])
  steps: string[];
}

/** What the tenant sees of their own request. */
@ObjectType("TenantMaintenanceRequest")
export class TenantMaintenanceRequestModel {
  @Field(() => ID)
  id: string;

  @Field(() => RequestStatus)
  status: RequestStatus;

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

  @Field(() => [SafetyGuidanceModel], {
    description: "Empty unless the status is EMERGENCY.",
  })
  safetyGuidance: SafetyGuidanceModel[];

  @Field(() => [ClarificationModel], {
    description: "Empty unless the status is NEEDS_INFORMATION.",
  })
  openQuestions: ClarificationModel[];

  @Field(() => Date)
  createdAt: Date;

  @Field(() => Date)
  updatedAt: Date;
}
