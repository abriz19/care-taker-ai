import { ArgsType, Field, ID } from "@nestjs/graphql";
import { IsUUID } from "class-validator";

import { TrimmedText } from "./trimmed-text.decorator";

@ArgsType()
export class CreateUnitArgs {
  @Field(() => ID)
  @IsUUID()
  propertyId: string;

  @Field()
  @TrimmedText(1, 50)
  label: string;
}

@ArgsType()
export class UpdateUnitArgs {
  @Field(() => ID)
  @IsUUID()
  id: string;

  @Field()
  @TrimmedText(1, 50)
  label: string;
}
