import "reflect-metadata";

import { randomBytes, randomUUID } from "node:crypto";
import { UserRole } from "@prisma/client";

import { hashInvitationToken } from "../src/modules/property/services/invitation-token";
import { addManager } from "../src/scripts/manager-add";
import {
  codeOf,
  createHarness,
  HOUR,
  inputFor,
  MANAGED_REQUESTS,
  MY_REQUEST,
  MY_REQUESTS,
  MY_UNITS,
  SIGN_IN,
  SUBMIT,
  type GraphqlBody,
} from "./maintenance-request.fixtures";

const ME = "{ me { id email role } }";
const SYNC = "mutation { syncCurrentUser { id email role } }";
const ACCEPT = `mutation ($token: String!) {
  acceptInvitation(token: $token) { id email role }
}`;
const PROPERTIES = "{ managedProperties { id } }";
const CREATE_PROPERTY = `mutation ($property: PropertyInput!) {
  createProperty(input: $property) { id }
}`;
const END_TENANCY = `mutation ($id: ID!) {
  endTenancy(tenantId: $id) { id }
}`;

const TENANT_EMAIL = SIGN_IN.email;
const UNCONFIRMED = {
  code: "FORBIDDEN",
  message: "Confirm your email address first.",
};
const OTHER_ADDRESS = {
  code: "CONFLICT",
  message:
    "This invitation was made for another email address. Sign in with that one, or ask your property manager to correct it.",
};

/** Who may accept an invitation, and which sessions count afterwards. */
describe("account safety", () => {
  const harness = createHarness();
  const { createUser, createUnit, household } = harness;
  const at = (seconds: number) => SIGN_IN.auth_time + seconds;

  let manager: string;
  let unit: string;

  beforeAll(harness.start);
  beforeEach(async () => {
    manager = await createUser(UserRole.PROPERTY_MANAGER);
    unit = await createUnit(manager, "House A");
  });
  afterEach(harness.cleanUp);
  afterAll(harness.stop);

  /** The session of a person, with claims that differ from the usual ones. */
  const session =
    (uid: string, claims: object = {}) =>
    async (query: string, variables?: object) =>
      harness.graphqlWith(
        `Bearer ${await harness.token(uid, { claims })}`,
        query,
        variables,
      );
  const errorOf = ({ errors }: GraphqlBody) => ({
    code: errors?.[0]?.extensions.code,
    message: errors?.[0]?.message,
  });
  const accountOf = (firebaseUid: string) =>
    harness.prisma().user.findUniqueOrThrow({ where: { firebaseUid } });

  const invite = async (email = TENANT_EMAIL, unitId = unit) => {
    const token = randomBytes(32).toString("base64url");
    const { id: tenantId } = await harness.prisma().tenant.create({
      data: {
        name: "Test Tenant",
        email,
        unitId,
        invitations: {
          create: {
            tokenHash: hashInvitationToken(token),
            expiresAt: new Date(Date.now() + HOUR),
          },
        },
      },
    });

    return { token, tenantId };
  };
  const expectNothingGiven = async (uid: string, tenantId: string) => {
    await expect(accountOf(uid)).resolves.toMatchObject({
      role: null,
      sessionsValidFrom: null,
    });
    await expect(
      harness.prisma().tenant.findUniqueOrThrow({
        where: { id: tenantId },
        include: { invitations: true },
      }),
    ).resolves.toMatchObject({
      userId: null,
      invitations: [{ acceptedAt: null, revokedAt: null }],
    });
  };

  /** Starts the calls in this order while the tenant record is locked. */
  const inOrder = async (
    tenantId: string,
    ...calls: (() => Promise<GraphqlBody>)[]
  ): Promise<GraphqlBody[]> => {
    const running: Promise<GraphqlBody>[] = [];
    await harness.prisma().$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${tenantId}::uuid FOR UPDATE`;
      for (const call of calls) {
        running.push(call());
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    });

    return Promise.all(running);
  };

  describe("AC1: the address has to be confirmed", () => {
    it.each<[string, object]>([
      ["not confirmed", { email_verified: false }],
      ["not said to be confirmed", { email_verified: undefined }],
      ["missing", { email: undefined }],
    ])("refuses an address that is %s", async (_case, claims) => {
      const { token, tenantId } = await invite();
      const person = await createUser(null);
      const call = session(person, claims);

      expect(errorOf(await call(ACCEPT, { token }))).toEqual(UNCONFIRMED);
      // The same for a link that does not exist: the answer tells nothing of it.
      expect(errorOf(await call(ACCEPT, { token: "unknown" }))).toEqual(
        UNCONFIRMED,
      );
      await expectNothingGiven(person, tenantId);
    });

    it("refuses a session without a sign-in time", async () => {
      const { token, tenantId } = await invite();
      const person = await createUser(null);

      const body = await session(person, { auth_time: undefined })(ACCEPT, {
        token,
      });

      expect(codeOf(body)).toBe("UNAUTHORIZED");
      await expectNothingGiven(person, tenantId);
    });
  });

  describe("AC2: the address has to be the one of the tenant record", () => {
    it("refuses another address without naming the right one", async () => {
      const { token, tenantId } = await invite("right.person@example.test");
      const person = await createUser(null);

      const body = await session(person)(ACCEPT, { token });

      expect(errorOf(body)).toEqual(OTHER_ADDRESS);
      expect(JSON.stringify(body)).not.toContain("right.person");
      await expectNothingGiven(person, tenantId);
    });

    it("says so only to somebody with a working link", async () => {
      const { token, tenantId } = await invite("right.person@example.test");
      await harness.prisma().invitation.updateMany({
        where: { tenantId },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const call = session(await createUser(null));

      const expired = await call(ACCEPT, { token });

      expect(codeOf(expired)).toBe("NOT_FOUND");
      expect(expired).toEqual(await call(ACCEPT, { token: "unknown" }));
    });

    it("refuses a tenant with another address as well", async () => {
      const { token } = await invite("right.person@example.test");
      const { tenant } = await household("House B");

      expect(errorOf(await session(tenant)(ACCEPT, { token }))).toEqual(
        OTHER_ADDRESS,
      );
    });

    it("accepts once the manager has corrected the address", async () => {
      const { token, tenantId } = await invite("typo@example.test");
      const person = await createUser(null);
      await session(person)(ACCEPT, { token });

      await harness.prisma().tenant.update({
        where: { id: tenantId },
        data: { email: TENANT_EMAIL },
      });

      expect((await session(person)(ACCEPT, { token })).errors).toBeUndefined();
    });

    it("does not mind capital letters, now or later", async () => {
      const { token } = await invite("Tenant@Example.Test ");
      const person = await createUser(null);

      const body = await session(person, { email: "TENANT@example.test" })(
        ACCEPT,
        { token },
      );

      expect(body.errors).toBeUndefined();
      expect((await session(person)(MY_UNITS)).data).toEqual({
        myUnits: [{ id: unit }],
      });
    });

    it("stores the address and the sign-in time of the session", async () => {
      const { token } = await invite();
      const person = await createUser(null);
      await session(person, { email: "older@example.test" })(SYNC);

      const body = await session(person)(ACCEPT, { token });

      expect(body.data?.acceptInvitation).toMatchObject({
        email: TENANT_EMAIL,
        role: "TENANT",
      });
      await expect(accountOf(person)).resolves.toMatchObject({
        email: TENANT_EMAIL,
        sessionsValidFrom: new Date(SIGN_IN.auth_time * 1000),
      });
    });
  });

  describe("AC3 and AC4: which sessions count after accepting", () => {
    it("shuts out a stranger who registered the address first", async () => {
      const { token, tenantId } = await invite();
      // The stranger registers the tenant's address, so both share one account.
      const account = `requests-${randomUUID()}`;
      const stranger = session(account, { email_verified: false });
      const strangerMoved = session(account, {
        email: "stranger@example.test",
      });
      const strangerLater = session(account, {
        email: "stranger@example.test",
        auth_time: at(600),
      });
      try {
        expect((await stranger(SYNC)).errors).toBeUndefined();

        // The tenant resets the password, signs in, confirms and accepts.
        const signedInAt = { auth_time: at(60) };
        const reset = session(account, {
          ...signedInAt,
          email_verified: false,
        });
        const tenant = session(account, signedInAt);
        await reset(SYNC);
        expect(errorOf(await reset(ACCEPT, { token }))).toEqual(UNCONFIRMED);
        expect((await tenant(ACCEPT, { token })).errors).toBeUndefined();
        const submitted = await tenant(SUBMIT, { input: inputFor(unit) });
        const { id } = submitted.data?.submitMaintenanceRequest as {
          id: string;
        };

        // Their old token, an email change they started, and a sign-in after it.
        const property = { name: "House", address: "1 Test Street" };
        for (const call of [stranger, strangerMoved, strangerLater]) {
          for (const [query, variables] of [
            [ME],
            [SYNC],
            [MY_UNITS],
            [MY_REQUESTS],
            [MY_REQUEST, { id }],
            [SUBMIT, { input: inputFor(unit) }],
            [ACCEPT, { token }],
            [MANAGED_REQUESTS],
            [PROPERTIES],
            [CREATE_PROPERTY, { property }],
          ] as [string, object?][]) {
            const body = await call(query, variables);
            expect([query, codeOf(body)]).toEqual([query, "UNAUTHORIZED"]);
            expect(body.data ?? null).toBeNull();
          }
        }

        // The tenant notices nothing.
        expect((await tenant(SYNC)).data).toMatchObject({
          syncCurrentUser: { email: TENANT_EMAIL, role: "TENANT" },
        });
        expect((await tenant(MY_REQUESTS)).data).toMatchObject({
          myMaintenanceRequests: [{ id }],
        });
      } finally {
        await harness.prisma().maintenanceRequest.deleteMany({
          where: { unitId: unit },
        });
        await harness.prisma().tenant.deleteMany({ where: { id: tenantId } });
        await harness.prisma().user.deleteMany({
          where: { firebaseUid: account },
        });
      }
    });

    it("counts sign-ins of the same second and later, not one second earlier", async () => {
      const { token } = await invite();
      const person = await createUser(null);
      await session(person)(ACCEPT, { token });

      const codes = [];
      for (const seconds of [-1, 0, 1]) {
        const body = await session(person, { auth_time: at(seconds) })(ME);
        codes.push(codeOf(body));
      }

      expect(codes).toEqual(["UNAUTHORIZED", undefined, undefined]);
    });

    it("answers two sessions of the same second that accept at once", async () => {
      const { token, tenantId } = await invite();
      const person = await createUser(null);
      const accept = () => session(person)(ACCEPT, { token });

      const bodies = await inOrder(tenantId, accept, accept);

      expect(bodies.map(codeOf)).toEqual([undefined, undefined]);
    });

    it("refuses an older session that accepts while a newer one does", async () => {
      const { token, tenantId } = await invite();
      const person = await createUser(null);

      const bodies = await inOrder(
        tenantId,
        () => session(person)(ACCEPT, { token }),
        () => session(person, { auth_time: at(-1) })(ACCEPT, { token }),
      );

      expect(bodies.map(codeOf)).toEqual([undefined, "UNAUTHORIZED"]);
    });

    it("keeps the address when another session syncs while one accepts", async () => {
      const { token, tenantId } = await invite();
      const person = await createUser(null);

      const bodies = await inOrder(
        tenantId,
        () => session(person)(ACCEPT, { token }),
        () => session(person, { email: "stranger@example.test" })(SYNC),
      );

      expect(bodies.map(codeOf)).toEqual([undefined, "UNAUTHORIZED"]);
      await expect(accountOf(person)).resolves.toMatchObject({
        email: TENANT_EMAIL,
        role: "TENANT",
      });
    });
  });

  describe("AC6: accounts that have a role today", () => {
    const FIRST = "first@example.test";

    it.each([
      ["a tenant", UserRole.TENANT, MY_UNITS],
      ["a manager", UserRole.PROPERTY_MANAGER, PROPERTIES],
    ])(
      "lets %s work without a stored address or time, then fixes the first address",
      async (_case, role, query) => {
        const person = await createUser(role);
        const bare = session(person, {
          email: undefined,
          email_verified: undefined,
          auth_time: undefined,
        });
        expect((await bare(query)).errors).toBeUndefined();
        expect((await bare(SYNC)).errors).toBeUndefined();
        await expect(accountOf(person)).resolves.toMatchObject({ email: null });

        const first = session(person, { email: FIRST, auth_time: undefined });
        expect((await first(SYNC)).data).toMatchObject({
          syncCurrentUser: { email: FIRST, role },
        });

        expect((await first(query)).errors).toBeUndefined();
        for (const refused of [bare, session(person)]) {
          expect(codeOf(await refused(query))).toBe("UNAUTHORIZED");
          expect(codeOf(await refused(SYNC))).toBe("UNAUTHORIZED");
        }
        await expect(accountOf(person)).resolves.toMatchObject({
          email: FIRST,
          sessionsValidFrom: null,
        });
      },
    );

    it("fixes the address of a manager from the operator's script on", async () => {
      const person = await createUser(null);
      await session(person, { email: "older@example.test" })(SYNC);
      await session(person, { email: FIRST })(SYNC);

      await expect(addManager(harness.prisma(), person)).resolves.toMatchObject(
        { changed: true },
      );

      const own = session(person, { email: FIRST });
      expect((await own(PROPERTIES)).errors).toBeUndefined();
      expect(codeOf(await session(person)(PROPERTIES))).toBe("UNAUTHORIZED");
      await expect(accountOf(person)).resolves.toMatchObject({
        email: FIRST,
        sessionsValidFrom: null,
      });
    });

    it("refreshes the address of an account without a role", async () => {
      const person = await createUser(null);
      for (const email of [FIRST, "second@example.test", undefined]) {
        await session(person, { email })(SYNC);
        await expect(accountOf(person)).resolves.toMatchObject({
          email: email ?? null,
        });
      }
    });

    it("creates one account for two first syncs at the same moment", async () => {
      const person = await createUser(null);
      await harness.prisma().user.delete({ where: { firebaseUid: person } });
      const call = session(person);

      const bodies = await Promise.all([call(SYNC), call(SYNC), call(SYNC)]);

      expect(bodies.map(codeOf)).toEqual([undefined, undefined, undefined]);
      await expect(accountOf(person)).resolves.toMatchObject({
        email: TENANT_EMAIL,
        role: null,
      });
    });
  });

  describe("AC7: several homes and a repeat", () => {
    it("ends the earlier sessions when a tenant accepts for another home", async () => {
      const person = await createUser(null);
      await session(person)(ACCEPT, { token: (await invite()).token });
      const second = await createUnit(manager, "House B");
      const { token } = await invite(TENANT_EMAIL, second);
      const later = session(person, { auth_time: at(600) });

      expect((await later(ACCEPT, { token })).errors).toBeUndefined();

      expect((await later(MY_UNITS)).data).toEqual({
        myUnits: [{ id: unit }, { id: second }],
      });
      expect(codeOf(await session(person)(MY_UNITS))).toBe("UNAUTHORIZED");
    });

    it("ends the earlier sessions of a tenant from before this rule as well", async () => {
      const person = await createUser(UserRole.TENANT);
      const { token } = await invite();
      const later = session(person, { auth_time: at(600) });

      expect((await later(ACCEPT, { token })).errors).toBeUndefined();

      expect((await later(MY_UNITS)).errors).toBeUndefined();
      expect(codeOf(await session(person)(MY_UNITS))).toBe("UNAUTHORIZED");
    });

    it("answers a repeat with success and changes nothing", async () => {
      const { token } = await invite();
      const person = await createUser(null);
      await session(person)(ACCEPT, { token });
      const before = await accountOf(person);

      const body = await session(person, { auth_time: at(600) })(ACCEPT, {
        token,
      });

      expect(body.errors).toBeUndefined();
      await expect(accountOf(person)).resolves.toEqual(before);
    });
  });

  /** The way that docs/authentication.md gives when the address of an account has changed. */
  describe("a new account for the same person", () => {
    const NEW_ADDRESS = "changed@example.test";
    const idsIn = (body: GraphqlBody) =>
      Object.values(body.data ?? {})
        .flat()
        .map((row) => (row as { id: string }).id);
    const submitted = async (call: ReturnType<typeof session>) => {
      const body = await call(SUBMIT, { input: inputFor(unit) });

      return idsIn(body)[0];
    };

    it("is needed: an invitation for the changed address does not help the old one", async () => {
      const old = await createUser(null);
      const first = await invite();
      await session(old)(ACCEPT, { token: first.token });
      const changed = session(old, { email: NEW_ADDRESS, auth_time: at(60) });
      await session(manager)(END_TENANCY, { id: first.tenantId });
      const { token } = await invite(NEW_ADDRESS);

      for (const [query, variables] of [[SYNC], [ACCEPT, { token }]] as [
        string,
        object?,
      ][]) {
        expect(codeOf(await changed(query, variables))).toBe("UNAUTHORIZED");
      }
    });

    it("gets the home, but not the requests of the old account; the manager sees all", async () => {
      const old = await createUser(null);
      const first = await invite();
      await session(old)(ACCEPT, { token: first.token });
      const oldRequest = await submitted(session(old));

      await session(manager)(END_TENANCY, { id: first.tenantId });
      const next = session(await createUser(null), { auth_time: at(60) });
      await next(SYNC);
      const { token } = await invite();
      expect((await next(ACCEPT, { token })).errors).toBeUndefined();
      const newRequest = await submitted(next);

      expect(idsIn(await next(MY_UNITS))).toEqual([unit]);
      expect(idsIn(await next(MY_REQUESTS))).toEqual([newRequest]);
      expect(codeOf(await next(MY_REQUEST, { id: oldRequest }))).toBe(
        "NOT_FOUND",
      );
      const managed = await session(manager)(MANAGED_REQUESTS);
      expect(managed.data?.managedMaintenanceRequests).toMatchObject({
        totalCount: 2,
        items: expect.arrayContaining([
          expect.objectContaining({ id: oldRequest }),
          expect.objectContaining({ id: newRequest }),
        ]) as unknown,
      });

      // The old account is still there, and refused with the changed address.
      await expect(accountOf(old)).resolves.toMatchObject({
        email: TENANT_EMAIL,
        role: "TENANT",
      });
      const changed = session(old, { email: NEW_ADDRESS, auth_time: at(90) });
      for (const [query, variables] of [
        [SYNC],
        [MY_UNITS],
        [ACCEPT, { token }],
      ] as [string, object?][]) {
        expect(codeOf(await changed(query, variables))).toBe("UNAUTHORIZED");
      }
      // With its first address back it counts again. The ended tenancy keeps it out.
      const restored = session(old, { auth_time: at(90) });
      expect(idsIn(await restored(MY_UNITS))).toEqual([]);
      expect(idsIn(await restored(MY_REQUESTS))).toEqual([]);
      expect(codeOf(await restored(ACCEPT, { token }))).toBe("NOT_FOUND");
    });
  });
});
