import { UnprocessableEntityException } from "@nestjs/common";

import type { FieldErrors } from "@infrastructure/validation";
import {
  assertComplete,
  isRepeat,
  readAnswers,
  type AskedQuestion,
} from "./clarification-answers";

const where: AskedQuestion = { id: "q1", key: "WHERE_EXACTLY", answer: null };
const gas: AskedQuestion = { id: "q2", key: "SMELL_OF_GAS", answer: null };
const read = (...sent: [string, string][]) =>
  readAnswers(
    [where, gas],
    sent.map(([clarificationId, answer]) => ({ clarificationId, answer })),
  );
const rulesOf = (...sent: [string, string][]) =>
  read(...sent).flatMap(({ hits }) => hits.map(({ rule }) => rule));

function errorsOf(...sent: [string, string][]): FieldErrors {
  try {
    assertComplete(read(...sent), [where, gas]);
  } catch (error) {
    if (!(error instanceof UnprocessableEntityException)) throw error;

    return (error.getResponse() as { errors: FieldErrors }).errors;
  }

  return {};
}

describe("readAnswers", () => {
  it.each<[string, [string, string][], string[]]>([
    ["a confirmed danger", [["q2", "YES"]], ["ANSWER_SMELL_OF_GAS"]],
    [
      "a danger nobody can rule out",
      [["q2", "NOT_SURE"]],
      ["ANSWER_SMELL_OF_GAS"],
    ],
    ["a danger in a text", [["q1", "There is a fire"]], ["FIRE_OR_SMOKE"]],
    [
      "a text that is too long",
      [["q1", `Fire. ${"x".repeat(600)}`]],
      ["FIRE_OR_SMOKE"],
    ],
    [
      "a text where YES or NO belongs",
      [["q2", "There is a fire"]],
      ["FIRE_OR_SMOKE"],
    ],
    [
      "a text for an unknown question",
      [["q9", "There is a fire"]],
      ["FIRE_OR_SMOKE"],
    ],
    [
      "both answers to one question",
      [
        ["q2", "NO"],
        ["q2", "YES"],
      ],
      ["ANSWER_SMELL_OF_GAS"],
    ],
    [
      "no danger",
      [
        ["q1", "The kitchen"],
        ["q2", "NO"],
      ],
      [],
    ],
  ])("finds %s", (_case, sent, rules) => {
    expect(rulesOf(...sent)).toEqual(rules);
  });
});

describe("assertComplete", () => {
  it.each([500, 1])("accepts a text of %i characters", (count) => {
    expect(errorsOf(["q1", ` ${"x".repeat(count)} `], ["q2", "NO"])).toEqual(
      {},
    );
  });

  it.each<[string, [string, string][], string[]]>([
    ["no answers", [], ["answers"]],
    ["a missing answer", [["q1", "Here"]], ["answers"]],
    [
      "an empty text",
      [
        ["q1", " "],
        ["q2", "NO"],
      ],
      ["answers.0.answer"],
    ],
    [
      "a text of 501 characters",
      [
        ["q1", "x".repeat(501)],
        ["q2", "NO"],
      ],
      ["answers.0.answer"],
    ],
    [
      "a character that cannot be stored",
      [
        ["q1", "a\0b"],
        ["q2", "NO"],
      ],
      ["answers.0.answer"],
    ],
    [
      "another value than YES",
      [
        ["q1", "Here"],
        ["q2", "no"],
      ],
      ["answers.1.answer"],
    ],
    [
      "a question answered twice",
      [
        ["q1", "Here"],
        ["q2", "NO"],
        ["q2", "NO"],
      ],
      ["answers.1.clarificationId", "answers.2.clarificationId"],
    ],
    [
      "an unknown question",
      [
        ["q1", "Here"],
        ["q2", "NO"],
        ["q9", "Here"],
      ],
      ["answers.2.clarificationId"],
    ],
  ])("refuses %s, with the field", (_case, sent, fields) => {
    expect(Object.keys(errorsOf(...sent))).toEqual(fields);
  });
});

describe("isRepeat", () => {
  const stored = [
    { ...where, answer: "The kitchen" },
    { ...gas, answer: "NO" },
  ];

  it.each<[string, boolean, [string, string][]]>([
    [
      "the same answers",
      true,
      [
        ["q1", " The kitchen "],
        ["q2", "NO"],
      ],
    ],
    [
      "a changed answer",
      false,
      [
        ["q1", "The hall"],
        ["q2", "NO"],
      ],
    ],
    [
      "a wrong answer",
      false,
      [
        ["q1", ""],
        ["q2", "NO"],
      ],
    ],
    ["no answers", false, []],
  ])("takes %s as a repeat: %s", (_case, expected, sent) => {
    const answers = readAnswers(
      stored,
      sent.map(([clarificationId, answer]) => ({ clarificationId, answer })),
    );

    expect(isRepeat(answers)).toBe(expected);
  });
});
