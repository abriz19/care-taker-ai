import { Field, ID, ObjectType } from "@nestjs/graphql";

/** The API contract. Database-only columns such as firebaseUid stay out. */
@ObjectType("User")
export class UserModel {
  @Field(() => ID)
  id: string;

  @Field(() => String, { nullable: true })
  email: string | null;

  @Field(() => Date)
  createdAt: Date;
}
