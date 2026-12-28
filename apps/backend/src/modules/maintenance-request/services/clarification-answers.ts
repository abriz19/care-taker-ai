import { UnprocessableEntityException } from "@nestjs/common";
import type { ClarificationKey } from "@prisma/client";
import { length } from "class-validator";

import type { FieldErrors } from "@infrastructure/validation";
import {
  evaluateAnswer,
  evaluateSafety,
  QUESTIONS,
  type SafetyHit,
} from "../domain";
import { ALLOWED_TEXT, trimText } from "./tenant-text";

const YES_NO_ANSWERS = ["YES", "NO", "NOT_SURE"];
const MAX_LENGTH = 500;

export interface AskedQuestion {
  id: string;
  key: ClarificationKey;
  /** What is stored. */
  answer: string | null;
}

export interface SentAnswer {
  clarificationId: string;
  answer: string;
}

interface Problem {
  field: keyof SentAnswer;
  message: string;
}

export interface ReadAnswer {
  /** Undefined when it is not a question of this request. */
  question?: AskedQuestion;
  answer: string;
  hits: SafetyHit[];
  /** Why it cannot be stored. */
  problem?: Problem;
}

function problemWith(key: ClarificationKey, answer: string) {
  if (QUESTIONS[key].kind === "YES_NO") {
    return YES_NO_ANSWERS.includes(answer)
      ? undefined
      : "Answer with YES, NO or NOT_SURE.";
  }
  if (!length(answer, 1, MAX_LENGTH)) {
    return `Answer with 1 to ${MAX_LENGTH} characters.`;
  }

  return ALLOWED_TEXT.test(answer)
    ? undefined
    : "The answer contains characters that are not allowed.";
}

/** Reads every answer for dangers, also one that cannot be stored. */
export function readAnswers(
  questions: AskedQuestion[],
  sent: SentAnswer[],
): ReadAnswer[] {
  return sent.map(({ clarificationId, answer: raw }) => {
    const answer = trimText(raw);
    const question = questions.find(({ id }) => id === clarificationId);
    if (!question) {
      return {
        answer,
        hits: evaluateSafety(answer),
        problem: {
          field: "clarificationId",
          message: "This question does not belong to the request.",
        },
      };
    }

    const message = problemWith(question.key, answer);
    const isTwice =
      sent.filter((other) => other.clarificationId === clarificationId).length >
      1;

    return {
      question,
      answer,
      // A text where only YES, NO or NOT_SURE is allowed can hold a danger too.
      hits: message
        ? evaluateSafety(answer)
        : evaluateAnswer(question.key, answer),
      problem: isTwice
        ? { field: "clarificationId", message: "Answer each question once." }
        : message
          ? { field: "answer", message }
          : undefined,
    };
  });
}

/** Whether all of them are stored already. */
export const isRepeat = (answers: ReadAnswer[]): boolean =>
  answers.length > 0 &&
  answers.every(
    ({ question, problem, answer }) => !problem && question?.answer === answer,
  );

/** Every open question exactly once, and each with a valid answer. Same error shape as input validation. */
export function assertComplete(
  answers: ReadAnswer[],
  openQuestions: AskedQuestion[],
): void {
  const errors: FieldErrors = {};
  const isAnswered = ({ id }: AskedQuestion) =>
    answers.some(({ question }) => question?.id === id);
  if (!openQuestions.every(isAnswered)) {
    errors.answers = ["Answer every open question."];
  }
  answers.forEach(({ question, problem }, index) => {
    if (problem) {
      errors[`answers.${index}.${problem.field}`] = [problem.message];
    } else if (question && question.answer !== null) {
      errors[`answers.${index}.clarificationId`] = [
        "This question is already answered.",
      ];
    }
  });

  const message = Object.values(errors)[0]?.[0];
  if (message) throw new UnprocessableEntityException({ message, errors });
}
