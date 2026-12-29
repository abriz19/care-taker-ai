import { Field, ID, InputType } from "@nestjs/graphql";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsBoolean,
  IsDate,
  IsEmail,
  IsEnum,
  IsOptional,
  IsUUID,
  Matches,
  ValidateNested,
} from "class-validator";

import { SafetyHazard } from "../enums";
import { TrimmedText } from "./trimmed-text.decorator";

const IsVisitTime = () =>
  IsDate({
    message:
      "$property must be a date and time with a UTC offset, such as 2030-01-31T09:00:00Z",
  });

@InputType()
export class VisitWindowInput {
  @Field(() => Date)
  @IsVisitTime()
  startsAt: Date;

  @Field(() => Date)
  @IsVisitTime()
  endsAt: Date;
}

@InputType()
export class SubmitMaintenanceRequestInput {
  @Field(() => ID, {
    description:
      "A UUID made by the form. The same id with the same content returns the first request.",
  })
  @IsUUID()
  submissionId: string;

  @Field(() => ID)
  @IsUUID()
  unitId: string;

  @Field()
  @TrimmedText(3, 2000)
  description: string;

  @Field(() => [ID], {
    description:
      "The uploadIds of 0 to 3 photos that are uploaded, in their order.",
  })
  @ArrayMaxSize(3)
  @ArrayUnique((id: unknown) =>
    typeof id === "string" ? id.toLowerCase() : id,
  )
  @IsUUID(undefined, { each: true })
  photoUploadIds: string[];

  @Field(() => [SafetyHazard], {
    description: "What the tenant says is happening right now.",
  })
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsEnum(SafetyHazard, { each: true })
  reportedHazards: SafetyHazard[];

  /** The handler checks them against the clock, and refuses an empty list unless a safety rule fires. */
  @Field(() => [VisitWindowInput], {
    description: "At least one, unless a danger is reported.",
  })
  // Also refused with a danger, like a time without an offset: no form sends either, and the limit protects the API.
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => VisitWindowInput)
  visitWindows: VisitWindowInput[];

  @Field()
  @IsBoolean()
  permissionToEnter: boolean;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @TrimmedText(0, 500)
  accessInstructions?: string | null;

  @Field()
  @TrimmedText(1, 100)
  contactName: string;

  @Field()
  @TrimmedText(5, 30)
  @Matches(/^[0-9+()\-.\s]+$/, {
    message: "contactPhone must be a phone number",
  })
  contactPhone: string;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @TrimmedText(0, 254)
  @IsEmail()
  contactEmail?: string | null;
}
