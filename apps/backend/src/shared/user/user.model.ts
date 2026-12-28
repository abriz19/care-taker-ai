import { Field, ID, ObjectType, registerEnumType } from "@nestjs/graphql";
import { UserRole } from "@prisma/client";

// Prisma's enum, so a stored role needs no mapping.
registerEnumType(UserRole, { name: "UserRole" });

/** The API contract. Database-only columns such as firebaseUid stay out. */
@ObjectType("User")
export class UserModel {
  @Field(() => ID)
  id: string;

  @Field(() => String, { nullable: true })
  email: string | null;

  @Field(() => UserRole, {
    nullable: true,
    description: "Null means the account is not linked yet.",
  })
  role: UserRole | null;

  @Field(() => Date)
  createdAt: Date;
}
