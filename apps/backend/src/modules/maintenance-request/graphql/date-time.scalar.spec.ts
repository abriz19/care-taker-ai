import { Kind } from "graphql";

import { DateTimeScalar } from "./date-time.scalar";

describe("DateTimeScalar", () => {
  const scalar = new DateTimeScalar();
  const literal = (value: string) =>
    scalar.parseLiteral({ kind: Kind.STRING, value });

  it.each([
    "2030-01-31T09:00:00Z",
    "2030-01-31T09:00Z",
    "2030-01-31T10:00:00.000+01:00",
    "2030-01-31T04:00:00-05:00",
  ])("reads %s", (value) => {
    const expected = new Date("2030-01-31T09:00:00.000Z");

    expect(scalar.parseValue(value)).toEqual(expected);
    expect(literal(value)).toEqual(expected);
  });

  it.each(["2030-01-31T09:00:00", "2030-01-31", "2030-01-31Z", "tomorrow", ""])(
    "makes %j an invalid date",
    (value) => {
      expect(scalar.parseValue(value).getTime()).toBeNaN();
      expect(literal(value).getTime()).toBeNaN();
    },
  );

  it("makes a number an invalid date", () => {
    expect(scalar.parseValue(1896080400000).getTime()).toBeNaN();
    expect(
      scalar.parseLiteral({ kind: Kind.INT, value: "1896080400000" }).getTime(),
    ).toBeNaN();
  });

  it("writes UTC", () => {
    expect(scalar.serialize(new Date("2030-01-31T10:00:00+01:00"))).toBe(
      "2030-01-31T09:00:00.000Z",
    );
  });
});
