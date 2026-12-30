import { Field, ID, ObjectType } from "@nestjs/graphql";

import { ClarificationKind } from "../enums";

/** A question the AI chose from the backend's own list. */
@ObjectType("Clarification")
export class ClarificationModel {
  @Field(() => ID)
  id: string;

  @Field()
  question: string;

  @Field(() => ClarificationKind)
  kind: keyof typeof ClarificationKind;

  @Field(() => String, { nullable: true })
  answer: string | null;
}
