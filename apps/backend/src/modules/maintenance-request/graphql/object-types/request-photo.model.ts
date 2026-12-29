import { Field, ID, ObjectType } from "@nestjs/graphql";

@ObjectType("RequestPhoto")
export class RequestPhotoModel {
  @Field(() => ID)
  id: string;

  @Field(() => String, {
    nullable: true,
    description:
      "Works for 10 minutes. Null while the storage is unavailable, and in lists.",
  })
  url: string | null;
}
