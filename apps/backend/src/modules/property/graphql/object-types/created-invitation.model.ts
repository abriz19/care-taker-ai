import { Field, ObjectType } from "@nestjs/graphql";

@ObjectType("CreatedInvitation")
export class CreatedInvitationModel {
  @Field({ description: "Returned once. It cannot be read again." })
  token: string;

  @Field(() => Date)
  expiresAt: Date;
}
