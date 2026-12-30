import { Field, ID, InputType } from "@nestjs/graphql";
import { IsDate, IsEnum, IsUUID } from "class-validator";

import { MaintenanceCategory, Urgency } from "../enums";

@InputType()
export class ReviewMaintenanceRequestInput {
  @Field(() => ID)
  @IsUUID()
  requestId: string;

  @Field(() => MaintenanceCategory)
  @IsEnum(MaintenanceCategory)
  category: MaintenanceCategory;

  @Field(() => Urgency)
  @IsEnum(Urgency)
  urgency: Urgency;

  @Field(() => Date, {
    description:
      "The updatedAt of the request that the manager saw. A CONFLICT when it has changed since.",
  })
  @IsDate({
    message: "$property must be the updatedAt of the request, unchanged",
  })
  seenUpdatedAt: Date;
}
