import { Prisma } from "@prisma/client";

import { describeError, isRepeatedSubmission } from "./submit-errors";

const known = (code: string, index?: string) =>
  new Prisma.PrismaClientKnownRequestError("secret detail", {
    code,
    clientVersion: "test",
    meta: { driverAdapterError: { cause: { constraint: { index } } } },
  });

describe("isRepeatedSubmission", () => {
  const index = "maintenance_requests_tenant_user_id_submission_id_key";

  it("recognises the submission key", () => {
    expect(isRepeatedSubmission(known("P2002", index))).toBe(true);
  });

  it.each([
    [
      "another unique value",
      known("P2002", "maintenance_photos_object_key_key"),
    ],
    ["an unnamed constraint", known("P2002")],
    ["another error on the same index", known("P2034", index)],
    ["an unknown error", new Error(index)],
  ])("does not take %s for a repeat", (_case, error) => {
    expect(isRepeatedSubmission(error)).toBe(false);
  });
});

describe("describeError", () => {
  it.each([
    [known("P2003"), { error: "PrismaClientKnownRequestError", code: "P2003" }],
    [
      new Prisma.PrismaClientInitializationError("secret", "test", "P1001"),
      { error: "PrismaClientInitializationError", code: "P1001" },
    ],
    [
      Object.assign(new Error("secret"), { cause: { originalCode: "57P01" } }),
      { error: "Error", code: "57P01" },
    ],
    [
      Object.assign(new Error("secret"), { code: "secret text" }),
      { error: "Error", code: undefined },
    ],
    ["secret", { error: "Unknown" }],
  ])("names the error and its code, never its message", (error, expected) => {
    expect(describeError(error)).toEqual(expected);
  });
});
