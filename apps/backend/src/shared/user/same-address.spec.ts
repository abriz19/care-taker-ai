import { sameAddress } from "./same-address";

describe("sameAddress", () => {
  it.each([
    ["tenant@example.test", "tenant@example.test"],
    ["Tenant@Example.TEST", "tenant@example.test"],
    [" tenant@example.test\n", "tenant@example.test"],
  ])("takes %j and %j for the same", (one, other) => {
    expect(sameAddress(one, other)).toBe(true);
    expect(sameAddress(other, one)).toBe(true);
  });

  it.each([
    ["tenant@example.test", "tenant2@example.test"],
    ["tenant+1@example.test", "tenant@example.test"],
    // The Kelvin sign, which toLowerCase() turns into a plain k.
    ["\u212Aim@example.test", "kim@example.test"],
  ])("keeps %j and %j apart", (one, other) => {
    expect(sameAddress(one, other)).toBe(false);
    expect(sameAddress(other, one)).toBe(false);
  });
});
