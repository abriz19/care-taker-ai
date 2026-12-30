import { Field, ObjectType } from "@nestjs/graphql";

@ObjectType("VisitWindow")
export class VisitWindowModel {
  @Field(() => Date)
  startsAt: Date;

  @Field(() => Date)
  endsAt: Date;
}
