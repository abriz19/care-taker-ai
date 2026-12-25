import { Field, ID, ObjectType } from "@nestjs/graphql";

@ObjectType("Unit")
export class UnitModel {
  @Field(() => ID)
  id: string;

  @Field()
  label: string;

  @Field()
  propertyName: string;

  @Field()
  propertyAddress: string;
}
