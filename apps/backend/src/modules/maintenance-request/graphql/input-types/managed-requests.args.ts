import { ArgsType, Field, InputType, Int } from "@nestjs/graphql";
import { Type } from "class-transformer";
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  Min,
  ValidateNested,
} from "class-validator";

import { RequestStatus, Urgency } from "../enums";

@InputType()
export class ManagedRequestFilter {
  @Field(() => RequestStatus, { nullable: true })
  @IsOptional()
  @IsEnum(RequestStatus)
  status?: RequestStatus | null;

  @Field(() => Urgency, { nullable: true })
  @IsOptional()
  @IsEnum(Urgency)
  urgency?: Urgency | null;

  @Field(() => Boolean, {
    nullable: true,
    description:
      "True for requests that have a reviewReason or wait for the tenant's answers, false for the others.",
  })
  @IsOptional()
  @IsBoolean()
  needsReview?: boolean | null;
}

@ArgsType()
export class ManagedRequestsArgs {
  @Field(() => ManagedRequestFilter, { nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => ManagedRequestFilter)
  filter?: ManagedRequestFilter | null;

  @Field(() => Int, { defaultValue: 1 })
  @IsInt()
  @Min(1)
  page: number;
}
