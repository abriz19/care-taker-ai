import { UnauthorizedException } from "@nestjs/common";
import { UserRole, type Prisma, type User } from "@prisma/client";

import type { AuthUser } from "@infrastructure/auth";
import { findAccount } from "./find-account";

const accepted = new Date("2030-01-01T12:00:00.000Z");
const before = new Date("2030-01-01T11:59:59.000Z");
const later = new Date("2030-01-01T12:00:01.000Z");

const account = {
  id: "user-1",
  role: UserRole.TENANT,
  email: "tenant@example.test",
  sessionsValidFrom: accepted,
};
const session: AuthUser = {
  firebaseUid: "uid-1",
  email: "tenant@example.test",
  signedInAt: accepted,
};

describe("findAccount", () => {
  const find = (stored: Partial<User> | null, user: AuthUser) =>
    findAccount(
      {
        user: { findUnique: () => Promise.resolve(stored) },
      } as unknown as Prisma.TransactionClient,
      user,
    );

  it.each<[string, Partial<User>, Partial<AuthUser>]>([
    ["the session that accepted", {}, {}],
    ["a later sign-in", {}, { signedInAt: later }],
    ["capital letters", {}, { email: "Tenant@Example.test" }],
    [
      "no limit for sessions, without a sign-in time",
      { sessionsValidFrom: null },
      { signedInAt: undefined },
    ],
    ["no stored address yet", { email: null }, { email: undefined }],
    [
      "no role yet, whatever the session is",
      { role: null },
      { email: "other@example.test", signedInAt: before },
    ],
  ])("returns the account: %s", async (_case, stored, user) => {
    const row = { ...account, ...stored };

    await expect(find(row, { ...session, ...user })).resolves.toBe(row);
  });

  it.each<[string, Partial<User>, Partial<AuthUser>]>([
    ["an older sign-in", {}, { signedInAt: before }],
    ["no sign-in time", {}, { signedInAt: undefined }],
    ["another address", {}, { email: "other@example.test" }],
    ["no address", {}, { email: undefined }],
    [
      "another address of a manager",
      { role: UserRole.PROPERTY_MANAGER, sessionsValidFrom: null },
      { email: "other@example.test" },
    ],
  ])("refuses a session with %s", async (_case, stored, user) => {
    await expect(
      find({ ...account, ...stored }, { ...session, ...user }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("knows when there is no account", async () => {
    await expect(find(null, session)).resolves.toBeNull();
  });
});
