import { Field, InputType } from "@nestjs/graphql";

import { TrimmedText } from "./trimmed-text.decorator";

@InputType()
export class PropertyInput {
  @Field()
  @TrimmedText(1, 100)
  name: string;

  @Field()
  @TrimmedText(1, 300)
  address: string;
}
