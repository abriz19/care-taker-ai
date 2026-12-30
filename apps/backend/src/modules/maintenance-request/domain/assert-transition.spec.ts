import { ConflictException } from "@nestjs/common";
import { RequestStatus } from "@prisma/client";

import { assertTransition } from "./assert-transition";

type Change = [RequestStatus, RequestStatus];

const allowed: Change[] = [
  ["SUBMITTED", "EMERGENCY"],
  ["SUBMITTED", "TRIAGING"],
  ["TRIAGING", "NEEDS_INFORMATION"],
  ["TRIAGING", "EMERGENCY"],
  ["TRIAGING", "READY_FOR_DISPATCH"],
  ["NEEDS_INFORMATION", "TRIAGING"],
  ["NEEDS_INFORMATION", "EMERGENCY"],
  ["NEEDS_INFORMATION", "READY_FOR_DISPATCH"],
  ["EMERGENCY", "READY_FOR_DISPATCH"],
  ["READY_FOR_DISPATCH", "EMERGENCY"],
];

const refused = Object.values(RequestStatus)
  .flatMap((from) =>
    Object.values(RequestStatus).map((to): Change => [from, to]),
  )
  .filter(([from, to]) => !allowed.some(([a, b]) => a === from && b === to));

describe("assertTransition", () => {
  it.each(allowed)("allows %s to %s", (from, to) => {
    expect(() => assertTransition(from, to)).not.toThrow();
  });

  it.each(refused)("refuses %s to %s", (from, to) => {
    expect(() => assertTransition(from, to)).toThrow(ConflictException);
  });
});
