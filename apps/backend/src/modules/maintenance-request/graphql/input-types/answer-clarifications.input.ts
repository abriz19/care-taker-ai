import { Field, ID, InputType } from "@nestjs/graphql";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from "class-validator";

/**
 * The handler checks both fields: a wrong answer must not hold back a danger in
 * another one. The limits here only keep the safety rules fast.
 */
@InputType()
export class ClarificationAnswerInput {
  @Field(() => ID)
  @IsString()
  clarificationId: string;

  @Field({
    description:
      "1 to 500 characters for a TEXT question; YES, NO or NOT_SURE for a YES_NO question. A danger in up to 2000 characters still counts.",
  })
  @IsString()
  @MaxLength(2000)
  answer: string;
}

@InputType()
export class AnswerClarificationsInput {
  @Field(() => ID)
  @IsUUID()
  requestId: string;

  @Field(() => [ClarificationAnswerInput], {
    description: "One for every open question, 1 to 3.",
  })
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => ClarificationAnswerInput)
  answers: ClarificationAnswerInput[];
}
