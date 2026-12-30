import { Field, ID, ObjectType } from "@nestjs/graphql";

@ObjectType("UploadHeader")
export class UploadHeaderModel {
  @Field()
  name: string;

  @Field()
  value: string;
}

/** Where the browser sends one photo with a PUT. */
@ObjectType("PhotoUpload")
export class PhotoUploadModel {
  @Field(() => ID, { description: "For photoUploadIds of the request." })
  uploadId: string;

  @Field()
  url: string;

  @Field(() => [UploadHeaderModel], {
    description: "To send with the PUT, unchanged.",
  })
  headers: UploadHeaderModel[];

  @Field(() => Date)
  expiresAt: Date;
}
