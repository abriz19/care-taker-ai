import { UnprocessableEntityException } from "@nestjs/common";

import {
  assertVisitWindows,
  usableVisitWindows,
  type VisitWindow,
} from "./assert-visit-windows";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const now = new Date("2030-01-10T12:00:00.000Z");

const visit = (startsIn: number, length: number): VisitWindow => ({
  startsAt: new Date(now.getTime() + startsIn),
  endsAt: new Date(now.getTime() + startsIn + length),
});

const refusalOf = (windows: VisitWindow[]): unknown => {
  try {
    assertVisitWindows(windows, now);
  } catch (error) {
    return error;
  }

  return undefined;
};

describe("assertVisitWindows", () => {
  it.each([
    ["one that is running now", visit(-HOUR, 2 * HOUR)],
    ["one of exactly 24 hours", visit(HOUR, DAY)],
    ["one that starts in exactly 60 days", visit(60 * DAY, HOUR)],
  ])("accepts %s", (_case, window) => {
    expect(refusalOf([window])).toBeUndefined();
  });

  it("refuses an empty list, naming the field", () => {
    const message = "visitWindows must contain at least 1 elements";

    expect(refusalOf([])).toMatchObject({
      status: 422,
      response: { message, errors: { visitWindows: [message] } },
    });
  });

  it.each([
    ["ends when it starts", visit(HOUR, 0), "endsAt"],
    ["ends before it starts", visit(2 * HOUR, -HOUR), "endsAt"],
    ["ends now", visit(-HOUR, HOUR), "endsAt"],
    ["starts after 60 days", visit(60 * DAY + 1, HOUR), "startsAt"],
    ["lasts longer than 24 hours", visit(HOUR, DAY + 1), "endsAt"],
  ])("refuses one that %s, naming the field", (_case, window, field) => {
    const good = visit(HOUR, HOUR);
    const error = refusalOf([good, window]);

    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect(error).toMatchObject({
      response: {
        errors: { [`visitWindows.1.${field}`]: [expect.any(String)] },
      },
    });
    expect(usableVisitWindows([good, window], now)).toEqual([good]);
  });
});
