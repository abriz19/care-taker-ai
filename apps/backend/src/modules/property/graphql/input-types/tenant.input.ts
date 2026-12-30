import { Field, InputType } from "@nestjs/graphql";
import { IsEmail, IsOptional, Matches } from "class-validator";

import { TrimmedText } from "./trimmed-text.decorator";

@InputType()
export class TenantInput {
  @Field()
  @TrimmedText(1, 100)
  name: string;

  @Field()
  @TrimmedText(0, 254)
  @IsEmail()
  email: string;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @TrimmedText(5, 30)
  @Matches(/^[0-9+()\-.\s]+$/, { message: "phone must be a phone number" })
  phone?: string | null;
}
