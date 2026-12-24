import { parseManagerAddArgs } from "./manager-add";

describe("parseManagerAddArgs", () => {
  it("reads the uid", () => {
    expect(parseManagerAddArgs(["--uid", "uid-1"])).toEqual({ uid: "uid-1" });
  });

  it("shows the usage without a uid", () => {
    expect(() => parseManagerAddArgs([])).toThrow(/Usage: manager:add/);
  });

  it("shows the usage for an empty uid", () => {
    expect(() => parseManagerAddArgs(["--uid="])).toThrow(/Usage: manager:add/);
  });

  const onlyUsage = /^Usage: manager:add --uid <firebase uid>$/;

  it("shows only the usage for a stray argument, without repeating it", () => {
    expect(() => parseManagerAddArgs(["someone@example.test"])).toThrow(
      onlyUsage,
    );
  });

  it("shows only the usage for an unknown option", () => {
    expect(() => parseManagerAddArgs(["--email", "x"])).toThrow(onlyUsage);
  });

  it("shows only the usage for a missing value", () => {
    expect(() => parseManagerAddArgs(["--uid"])).toThrow(onlyUsage);
  });
});
