import "reflect-metadata";

import { randomUUID } from "node:crypto";
import { UserRole } from "@prisma/client";
import { generateKeyPair, SignJWT } from "jose";

import {
  codeOf,
  createHarness,
  inputFor,
  MANAGED_REQUEST,
  MANAGED_REQUESTS,
  MY_REQUEST,
  MY_REQUESTS,
  MY_UNITS,
  SUBMIT,
  type PageResult,
  type RequestResult,
} from "./maintenance-request.fixtures";

/** AC2, AC6 and AC8: what the implementer's access tests do not reach. */
describe("maintenance request access", () => {
  const harness = createHarness();
  const {
    createUser,
    createUnit,
    rent,
    moveOut,
    household,
    graphql,
    graphqlWith,
    read,
    submit,
  } = harness;

  let a: Awaited<ReturnType<typeof household>>;
  let b: Awaited<ReturnType<typeof household>>;

  beforeAll(harness.start);
  beforeEach(async () => {
    a = await household("House A");
    b = await household("House B");
  });
  afterEach(harness.cleanUp);
  afterAll(harness.stop);

  const OPERATIONS: [string, string, "tenant" | "manager"][] = [
    ["myUnits", MY_UNITS, "tenant"],
    ["myMaintenanceRequests", MY_REQUESTS, "tenant"],
    ["myMaintenanceRequest", MY_REQUEST, "tenant"],
    ["submitMaintenanceRequest", SUBMIT, "tenant"],
    ["managedMaintenanceRequests", MANAGED_REQUESTS, "manager"],
    ["managedMaintenanceRequest", MANAGED_REQUEST, "manager"],
  ];

  const idsOf = (items: { id: string }[]) => items.map(({ id }) => id);

  const stored = (unitId: string) =>
    harness.prisma().maintenanceRequest.count({ where: { unitId } });

  it.each(OPERATIONS)(
    "%s refuses a token that is expired, foreign or garbled",
    async (_name, query, who) => {
      const { id } = await submit(a.tenant, a.unit);
      const variables = { id, input: inputFor(a.unit) };
      const foreignKey = (await generateKeyPair("RS256")).privateKey;
      const forged = await new SignJWT({})
        .setProtectedHeader({ alg: "RS256" })
        .setSubject(a[who])
        .setIssuer("https://securetoken.google.com/integration-test")
        .setAudience("integration-test")
        .setExpirationTime("5m")
        .sign(foreignKey);
      const expired = await harness.token(a[who], {
        expiresAt: Math.floor(Date.now() / 1000) - 3600,
      });

      for (const header of [
        `Bearer ${expired}`,
        `Bearer ${forged}`,
        "Bearer not-a-token",
        await harness.token(a[who]), // without "Bearer"
      ]) {
        const body = await graphqlWith(header, query, variables);
        expect(codeOf(body)).toBe("UNAUTHORIZED");
        expect(body.data ?? null).toBeNull();
      }
      await expect(stored(a.unit)).resolves.toBe(1);
    },
  );

  it.each(OPERATIONS)(
    "%s refuses a valid token of an account that was never synced",
    async (_name, query) => {
      const { id } = await submit(a.tenant, a.unit);
      const body = await graphql(`requests-${randomUUID()}`, query, {
        id,
        input: inputFor(a.unit),
      });

      expect(codeOf(body)).toBe("FORBIDDEN");
      expect(body.data ?? null).toBeNull();
    },
  );

  it("stores nothing when a submit is refused", async () => {
    const sameProperty = await harness.prisma().unit.create({
      data: {
        label: "Unit 2",
        property: {
          connect: {
            id: (
              await harness
                .prisma()
                .unit.findUniqueOrThrow({ where: { id: a.unit } })
            ).propertyId,
          },
        },
      },
    });

    for (const [uid, unitId] of [
      [a.tenant, b.unit],
      [a.tenant, sameProperty.id],
      [a.manager, a.unit],
    ] as const) {
      const body = await graphql(uid, SUBMIT, { input: inputFor(unitId) });
      expect(body.errors).toHaveLength(1);
    }

    await expect(stored(a.unit)).resolves.toBe(0);
    await expect(stored(b.unit)).resolves.toBe(0);
    await expect(stored(sameProperty.id)).resolves.toBe(0);
  });

  it("answers someone else's request like one that does not exist", async () => {
    const { id } = await submit(a.tenant, a.unit);

    for (const [uid, query] of [
      [b.tenant, MY_REQUEST],
      [b.manager, MANAGED_REQUEST],
    ] as const) {
      const theirs = await graphql(uid, query, { id });
      const missing = await graphql(uid, query, { id: randomUUID() });
      expect(codeOf(theirs)).toBe("NOT_FOUND");
      expect(theirs.errors?.[0]?.message).toBe(missing.errors?.[0]?.message);
    }
  });

  it("gives each tenant and manager only their own rows when both have some", async () => {
    const first = await submit(a.tenant, a.unit, { description: "Fire" });
    const second = await submit(b.tenant, b.unit, { description: "Fire" });

    for (const [who, own] of [
      [a, first],
      [b, second],
    ] as const) {
      expect(idsOf(await read(who.tenant, MY_UNITS))).toEqual([who.unit]);
      expect(idsOf(await read(who.tenant, MY_REQUESTS))).toEqual([own.id]);
      for (const filter of [
        null,
        {},
        { status: "EMERGENCY" },
        { urgency: "EMERGENCY" },
        { status: "EMERGENCY", urgency: "EMERGENCY" },
      ]) {
        const page = await read<PageResult>(who.manager, MANAGED_REQUESTS, {
          filter,
        });
        expect(page.totalCount).toBe(1);
        expect(idsOf(page.items)).toEqual([own.id]);
      }
    }
  });

  it("follows the property to its new manager on the next call", async () => {
    const { id } = await submit(a.tenant, a.unit);
    const successor = await harness
      .prisma()
      .user.findUniqueOrThrow({ where: { firebaseUid: b.manager } });
    await harness.prisma().property.updateMany({
      where: { units: { some: { id: a.unit } } },
      data: { managerId: successor.id },
    });

    expect(codeOf(await graphql(a.manager, MANAGED_REQUEST, { id }))).toBe(
      "NOT_FOUND",
    );
    await expect(read(a.manager, MANAGED_REQUESTS)).resolves.toMatchObject({
      totalCount: 0,
    });
    await expect(
      read(b.manager, MANAGED_REQUEST, { id }),
    ).resolves.toMatchObject({ id });
  });

  it.each(OPERATIONS)(
    "%s refuses a person right after their role is swapped",
    async (_name, query, who) => {
      const { id } = await submit(a.tenant, a.unit);
      const bearer = `Bearer ${await harness.token(a[who])}`;
      await harness.prisma().user.update({
        where: { firebaseUid: a[who] },
        data: {
          role: who === "tenant" ? UserRole.PROPERTY_MANAGER : UserRole.TENANT,
        },
      });

      const body = await graphqlWith(bearer, query, {
        id,
        input: inputFor(a.unit),
      });

      expect(codeOf(body)).toBe("FORBIDDEN");
    },
  );

  describe("several tenancies", () => {
    it("loses only the unit that ended", async () => {
      const third = await createUnit(a.manager, "House C");
      await rent(a.tenant, b.unit);
      await rent(a.tenant, third);
      const inA = await submit(a.tenant, a.unit);
      const inB = await submit(a.tenant, b.unit);
      const inC = await submit(a.tenant, third);

      await moveOut(a.tenant, b.unit);

      expect(idsOf(await read(a.tenant, MY_UNITS))).toEqual([a.unit, third]);
      expect(idsOf(await read(a.tenant, MY_REQUESTS))).toEqual([
        inC.id,
        inA.id,
      ]);
      expect(codeOf(await graphql(a.tenant, MY_REQUEST, { id: inB.id }))).toBe(
        "NOT_FOUND",
      );
      await expect(
        read(a.tenant, MY_REQUEST, { id: inA.id }),
      ).resolves.toMatchObject({ id: inA.id });
      expect(
        codeOf(await graphql(a.tenant, SUBMIT, { input: inputFor(b.unit) })),
      ).toBe("NOT_FOUND");
      await expect(submit(a.tenant, third)).resolves.toMatchObject({
        status: "SUBMITTED",
      });
      // The managers keep all of it, each only their own properties.
      await expect(read(b.manager, MANAGED_REQUESTS)).resolves.toMatchObject({
        totalCount: 1,
        items: [{ id: inB.id }],
      });
      await expect(read(a.manager, MANAGED_REQUESTS)).resolves.toMatchObject({
        totalCount: 3,
      });
      expect(inC.id).not.toBe(inA.id);
    });
  });

  describe("after a tenancy ends", () => {
    it("keeps the request in the manager's list and detail, unchanged", async () => {
      const { id } = await submit(a.tenant, a.unit);
      const before = await read(a.manager, MANAGED_REQUEST, { id });

      await moveOut(a.tenant, a.unit);

      await expect(read(a.manager, MANAGED_REQUEST, { id })).resolves.toEqual(
        before,
      );
      await expect(read(a.manager, MANAGED_REQUESTS)).resolves.toMatchObject({
        totalCount: 1,
        items: [{ id }],
      });
    });

    it("does not show the former tenant's requests to the next tenant", async () => {
      const { id } = await submit(a.tenant, a.unit);
      await moveOut(a.tenant, a.unit);
      const next = await createUser(UserRole.TENANT);
      await rent(next, a.unit);

      await expect(read(next, MY_REQUESTS)).resolves.toEqual([]);
      expect(codeOf(await graphql(next, MY_REQUEST, { id }))).toBe("NOT_FOUND");
    });

    it("gives no access through a former tenancy of another unit", async () => {
      await rent(a.tenant, b.unit);
      await moveOut(a.tenant, b.unit);
      await createUnit(a.manager, "House C");

      expect(
        codeOf(await graphql(a.tenant, SUBMIT, { input: inputFor(b.unit) })),
      ).toBe("NOT_FOUND");
      expect(idsOf(await read(a.tenant, MY_UNITS))).toEqual([a.unit]);
    });

    it("refuses a simultaneous repeat of an earlier submit", async () => {
      const input = inputFor(a.unit);
      await read<RequestResult>(a.tenant, SUBMIT, { input });
      await moveOut(a.tenant, a.unit);

      const bodies = await Promise.all(
        [1, 2, 3].map(() => graphql(a.tenant, SUBMIT, { input })),
      );

      expect(bodies.map(codeOf)).toEqual([
        "NOT_FOUND",
        "NOT_FOUND",
        "NOT_FOUND",
      ]);
      await expect(stored(a.unit)).resolves.toBe(1);
    });
  });
});
