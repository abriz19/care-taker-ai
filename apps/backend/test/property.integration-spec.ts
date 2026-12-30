import "reflect-metadata";

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { format } from "node:util";
import { Prisma, UserRole } from "@prisma/client";

import { AppEnvironment } from "@config";
import { createLogger } from "@infrastructure/logging";
import {
  codeOf,
  createHarness,
  inputFor,
  MANAGED_REQUEST,
  MANAGED_REQUESTS,
  MY_REQUEST,
  MY_REQUESTS,
  MY_UNITS,
  SIGN_IN,
  SUBMIT,
  type GraphqlBody,
} from "./maintenance-request.fixtures";

const DAY = 24 * 60 * 60 * 1000;
const INVALID_LINK =
  "This invitation link is no longer valid. Ask your property manager for a new one.";

const TENANT = "id name email phone access invitationExpiresAt";
const UNIT = `id label tenants { ${TENANT} }`;
const PROPERTY = `id name address units { ${UNIT} }`;
const PROPERTIES = `{ managedProperties { ${PROPERTY} } }`;
const CREATE_PROPERTY = `mutation ($input: PropertyInput!) {
  createProperty(input: $input) { ${PROPERTY} }
}`;
const UPDATE_PROPERTY = `mutation ($id: ID!, $input: PropertyInput!) {
  updateProperty(id: $id, input: $input) { ${PROPERTY} }
}`;
const CREATE_UNIT = `mutation ($id: ID!, $label: String!) {
  createUnit(propertyId: $id, label: $label) { ${UNIT} }
}`;
const UPDATE_UNIT = `mutation ($id: ID!, $label: String!) {
  updateUnit(id: $id, label: $label) { ${UNIT} }
}`;
const ADD_TENANT = `mutation ($id: ID!, $input: TenantInput!) {
  addTenant(unitId: $id, input: $input) { ${TENANT} }
}`;
const UPDATE_TENANT = `mutation ($id: ID!, $input: TenantInput!) {
  updateTenant(id: $id, input: $input) { ${TENANT} }
}`;
const CREATE_INVITATION = `mutation ($id: ID!) {
  createInvitation(tenantId: $id) { token expiresAt }
}`;
const END_TENANCY = `mutation ($id: ID!) {
  endTenancy(tenantId: $id) { ${TENANT} }
}`;
const ACCEPT_INVITATION = `mutation ($token: String!) {
  acceptInvitation(token: $token) { id email role createdAt }
}`;

interface TenantResult {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  access: string;
  invitationExpiresAt: string | null;
}
interface UnitResult {
  id: string;
  label: string;
  tenants: TenantResult[];
}
interface PropertyResult {
  id: string;
  name: string;
  address: string;
  units: UnitResult[];
}
interface InvitationResult {
  token: string;
  expiresAt: string;
}

const PROPERTY_INPUT = { name: "New House", address: "2 New Street" };
const TENANT_INPUT = {
  name: "Zz-Tenant Example",
  email: SIGN_IN.email,
  phone: "+1 555 010 0188",
};

describe("properties, tenants and invitations", () => {
  const harness = createHarness(createLogger(AppEnvironment.PRODUCTION));
  const { createUser, createUnit, graphql, read } = harness;
  let written: string[] = [];
  let tokens: string[] = [];
  let manager: string;
  let unit: string;

  beforeAll(harness.start);
  beforeEach(async () => {
    written = [];
    tokens = [];
    for (const stream of [process.stdout, process.stderr]) {
      jest.spyOn(stream, "write").mockImplementation((chunk: unknown) => {
        written.push(String(chunk));
        return true;
      });
    }
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      jest.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
        written.push(format(...parts));
      });
    }
    manager = await createUser(UserRole.PROPERTY_MANAGER);
    unit = await createUnit(manager, "House A");
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await harness.cleanUp();
    // AC6, after every test: no token and nothing about a tenant was written.
    const output = written.join("\n");
    for (const secret of [...tokens, ...Object.values(TENANT_INPUT)]) {
      expect(output).not.toContain(secret);
    }
  });
  afterAll(harness.stop);

  const errorOf = ({ errors }: GraphqlBody) => ({
    code: errors?.[0]?.extensions.code,
    message: errors?.[0]?.message,
  });
  const newTenant = async (unitId = unit) =>
    (
      await read<TenantResult>(manager, ADD_TENANT, {
        id: unitId,
        input: TENANT_INPUT,
      })
    ).id;
  const invite = async (tenantId: string) => {
    const invitation = await read<InvitationResult>(
      manager,
      CREATE_INVITATION,
      { id: tenantId },
    );
    tokens.push(invitation.token);

    return invitation;
  };
  const invited = async (unitId = unit) => {
    const tenantId = await newTenant(unitId);

    return { tenantId, ...(await invite(tenantId)) };
  };

  const accept = (uid: string, token: string): Promise<GraphqlBody> =>
    graphql(uid, ACCEPT_INVITATION, { token });

  const tenantOf = async (tenantId: string): Promise<TenantResult> => {
    const properties = await read<PropertyResult[]>(manager, PROPERTIES);
    const found = properties
      .flatMap(({ units }) => units)
      .flatMap(({ tenants }) => tenants)
      .find(({ id }) => id === tenantId);
    if (!found) throw new Error("No such tenant.");

    return found;
  };
  const accountOf = (firebaseUid: string) =>
    harness.prisma().user.findUniqueOrThrow({ where: { firebaseUid } });
  const openInvitations = (tenantId: string) =>
    harness.prisma().invitation.count({
      where: { tenantId, acceptedAt: null, revokedAt: null },
    });
  const unitsOf = async (uid: string) =>
    (await read<{ id: string }[]>(uid, MY_UNITS)).map(({ id }) => id);
  const expire = (tenantId: string) =>
    harness.prisma().invitation.updateMany({
      where: { tenantId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

  /** Lets all calls run into the locked tenant records, then frees them together. */
  const atTheSameMoment = async <T>(
    tenantIds: string[],
    ...calls: (() => Promise<T>)[]
  ): Promise<T[]> => {
    let running: Promise<T>[] = [];
    await harness.prisma().$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ANY(${tenantIds}::uuid[]) FOR UPDATE`;
      running = calls.map((call) => call());
      await new Promise((resolve) => setTimeout(resolve, 150));
    });

    return Promise.all(running);
  };

  describe("AC1: a manager's own properties", () => {
    it("adds and edits a property, a unit and a tenant", async () => {
      const property = await read<PropertyResult>(manager, CREATE_PROPERTY, {
        input: { name: "  House B ", address: "2 New Street" },
      });
      expect(property).toMatchObject({ name: "House B", units: [] });
      const added = await read<UnitResult>(manager, CREATE_UNIT, {
        id: property.id,
        label: "Unit 1",
      });
      expect(added).toMatchObject({ label: "Unit 1", tenants: [] });
      const tenant = await read<TenantResult>(manager, ADD_TENANT, {
        id: added.id,
        input: TENANT_INPUT,
      });
      expect(tenant).toEqual({
        id: tenant.id,
        ...TENANT_INPUT,
        access: "NOT_INVITED",
        invitationExpiresAt: null,
      });

      await read(manager, UPDATE_PROPERTY, {
        id: property.id,
        input: { name: "House C", address: "3 New Street" },
      });
      await read(manager, UPDATE_UNIT, { id: added.id, label: "Unit 2" });
      const changed = { name: "New Name", email: "new@example.test" };
      await read(manager, UPDATE_TENANT, { id: tenant.id, input: changed });

      const all = await read<PropertyResult[]>(manager, PROPERTIES);
      expect(all.map(({ name }) => name)).toEqual(["House A", "House C"]);
      expect(all[1]).toEqual({
        id: property.id,
        name: "House C",
        address: "3 New Street",
        units: [
          {
            id: added.id,
            label: "Unit 2",
            tenants: [{ ...tenant, ...changed, phone: null }],
          },
        ],
      });
    });

    it("refuses a second unit with the same label in a property", async () => {
      // "House A" has a "Unit 1" as well: another property does not count.
      const { id } = await read<PropertyResult>(manager, CREATE_PROPERTY, {
        input: PROPERTY_INPUT,
      });
      await read(manager, CREATE_UNIT, { id, label: "Unit 1" });
      const second = await read<UnitResult>(manager, CREATE_UNIT, {
        id,
        label: "Unit 2",
      });
      const conflict = {
        code: "CONFLICT",
        message: "This property already has a unit with this name.",
      };

      expect(
        errorOf(await graphql(manager, CREATE_UNIT, { id, label: " Unit 1 " })),
      ).toEqual(conflict);
      expect(
        errorOf(
          await graphql(manager, UPDATE_UNIT, {
            id: second.id,
            label: "Unit 1",
          }),
        ),
      ).toEqual(conflict);
    });

    it("names the field that is wrong", async () => {
      const body = await graphql(manager, CREATE_UNIT, {
        id: randomUUID(),
        label: " ",
      });

      expect(codeOf(body)).toBe("UNPROCESSABLE_ENTITY");
      expect(body.errors?.[0]?.extensions.errors).toHaveProperty("label");
    });
  });

  describe("AC1 and AC7: access to the manager operations", () => {
    type Target = "property" | "unit" | "tenant";
    const BY_ID: [string, string, Target, object][] = [
      [
        "updateProperty",
        UPDATE_PROPERTY,
        "property",
        { input: PROPERTY_INPUT },
      ],
      ["createUnit", CREATE_UNIT, "property", { label: "Unit 9" }],
      ["updateUnit", UPDATE_UNIT, "unit", { label: "Unit 9" }],
      ["addTenant", ADD_TENANT, "unit", { input: TENANT_INPUT }],
      ["updateTenant", UPDATE_TENANT, "tenant", { input: TENANT_INPUT }],
      ["createInvitation", CREATE_INVITATION, "tenant", {}],
      ["endTenancy", END_TENANCY, "tenant", {}],
    ];
    let ids: Record<Target, string>;

    beforeEach(async () => {
      const { propertyId } = await harness
        .prisma()
        .unit.findUniqueOrThrow({ where: { id: unit } });
      const { tenantId } = await invited();
      await read(manager, UPDATE_TENANT, {
        id: tenantId,
        input: { name: "Before", email: "before@example.test" },
      });
      ids = { property: propertyId, unit, tenant: tenantId };
    });

    it.each(BY_ID)(
      "%s answers another manager as if the id did not exist, and changes nothing",
      async (_name, query, target, variables) => {
        const other = await createUser(UserRole.PROPERTY_MANAGER);
        await createUnit(other, "House B");
        const before = await read(manager, PROPERTIES);

        const theirs = await graphql(other, query, {
          ...variables,
          id: ids[target],
        });
        const unknown = await graphql(other, query, {
          ...variables,
          id: randomUUID(),
        });

        expect(codeOf(theirs)).toBe("NOT_FOUND");
        expect(theirs).toEqual(unknown);
        await expect(read(manager, PROPERTIES)).resolves.toEqual(before);
        await expect(openInvitations(ids.tenant)).resolves.toBe(1);
      },
    );

    it("managedProperties lists only the manager's own", async () => {
      const other = await createUser(UserRole.PROPERTY_MANAGER);
      const theirs = await createUnit(other, "House B");

      const properties = await read<PropertyResult[]>(other, PROPERTIES);

      expect(properties).toHaveLength(1);
      expect(properties[0]).toMatchObject({
        name: "House B",
        units: [{ id: theirs, tenants: [] }],
      });
    });

    it.each<[string, string, Target, object]>([
      ...BY_ID,
      [
        "createProperty",
        CREATE_PROPERTY,
        "property",
        { input: PROPERTY_INPUT },
      ],
      ["managedProperties", PROPERTIES, "property", {}],
    ])("%s needs a manager", async (_name, query, target, variables) => {
      const all = { ...variables, id: ids[target] };
      const before = await read(manager, PROPERTIES);
      const people = [
        await createUser(UserRole.TENANT),
        await createUser(null),
        `requests-${randomUUID()}`,
      ];

      for (const uid of people) {
        expect(codeOf(await graphql(uid, query, all))).toBe("FORBIDDEN");
      }
      expect(codeOf(await graphql(null, query, all))).toBe("UNAUTHORIZED");
      await expect(read(manager, PROPERTIES)).resolves.toEqual(before);
    });
  });

  describe("AC2 and AC3: accepting", () => {
    it("gives a new account the role and the unit, ready to submit", async () => {
      const { tenantId, token } = await invited();
      const person = await createUser(null);

      const body = await accept(person, token);

      const { id } = await accountOf(person);
      expect(body.data?.acceptInvitation).toMatchObject({ id, role: "TENANT" });
      await expect(unitsOf(person)).resolves.toEqual([unit]);
      await expect(tenantOf(tenantId)).resolves.toMatchObject({
        access: "ACTIVE",
        invitationExpiresAt: null,
      });
      await expect(harness.submit(person, unit)).resolves.toMatchObject({
        status: "SUBMITTED",
      });
    });

    it("adds a unit to an account that is a tenant already", async () => {
      const second = await createUnit(manager, "House B");
      const person = await createUser(null);
      await accept(person, (await invited()).token);

      await accept(person, (await invited(second)).token);

      await expect(unitsOf(person)).resolves.toEqual([unit, second]);
    });

    it("accepts a person again who moved out before", async () => {
      const person = await createUser(null);
      const first = await invited();
      await accept(person, first.token);
      await read(manager, END_TENANCY, { id: first.tenantId });

      const body = await accept(person, (await invited()).token);

      expect(body.errors).toBeUndefined();
      await expect(unitsOf(person)).resolves.toEqual([unit]);
    });

    it("refuses an account that was never set up", async () => {
      const { tenantId, token } = await invited();

      const body = await accept(`requests-${randomUUID()}`, token);

      expect(codeOf(body)).toBe("FORBIDDEN");
      const signedOut = await graphql(null, ACCEPT_INVITATION, { token });
      expect(codeOf(signedOut)).toBe("UNAUTHORIZED");
      await expect(openInvitations(tenantId)).resolves.toBe(1);
    });
  });

  describe("AC4: one link, once, for 7 days", () => {
    it("stores only the hash and shows the expiry", async () => {
      const before = Date.now();
      const { tenantId, token, expiresAt } = await invited();

      const rows = await harness
        .prisma()
        .invitation.findMany({ where: { tenantId } });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.tokenHash).toBe(
        createHash("sha256").update(token).digest("hex"),
      );
      expect(JSON.stringify(rows)).not.toContain(token);
      const validFor = new Date(expiresAt).getTime() - before;
      expect(validFor).toBeGreaterThanOrEqual(7 * DAY);
      expect(validFor).toBeLessThan(7 * DAY + 60_000);
      await expect(tenantOf(tenantId)).resolves.toMatchObject({
        access: "INVITED",
        invitationExpiresAt: expiresAt,
      });
    });

    it("answers every link without access the same, and gives nothing", async () => {
      const used = await invited();
      await accept(await createUser(null), used.token);
      const replaced = await invited();
      await invite(replaced.tenantId);
      const ended = await invited();
      await read(manager, END_TENANCY, { id: ended.tenantId });
      const expired = await invited();
      await expire(expired.tenantId);
      const person = await createUser(null);

      for (const token of [
        used.token,
        replaced.token,
        ended.token,
        expired.token,
        randomBytes(32).toString("base64url"),
        `${replaced.token}=`,
        "no token\u0000",
        "",
      ]) {
        const body = await accept(person, token);
        expect(errorOf(body)).toEqual({
          code: "NOT_FOUND",
          message: INVALID_LINK,
        });
      }
      await expect(accountOf(person)).resolves.toMatchObject({ role: null });
      await expect(tenantOf(expired.tenantId)).resolves.toMatchObject({
        access: "INVITATION_EXPIRED",
      });
    });

    it("lets a new link replace an expired one", async () => {
      const { tenantId } = await invited();
      await expire(tenantId);
      const { token } = await invite(tenantId);
      const person = await createUser(null);

      await accept(person, token);

      await expect(unitsOf(person)).resolves.toEqual([unit]);
    });

    it("succeeds again for the same account, also after expiry, but not after the end", async () => {
      const { tenantId, token } = await invited();
      const person = await createUser(null);
      const first = await accept(person, token);
      expect(first.errors).toBeUndefined();
      await expire(tenantId);

      await expect(accept(person, token)).resolves.toEqual(first);

      await read(manager, END_TENANCY, { id: tenantId });
      expect(errorOf(await accept(person, token))).toEqual({
        code: "NOT_FOUND",
        message: INVALID_LINK,
      });
      await expect(unitsOf(person)).resolves.toEqual([]);
    });

    it.each([
      ["has access", false, "This tenant already has access."],
      ["moved out", true, "This tenancy has ended."],
    ])(
      "creates no link for a tenant who %s",
      async (_case, movedOut, message) => {
        const { tenantId, token } = await invited();
        await accept(await createUser(null), token);
        if (movedOut) await read(manager, END_TENANCY, { id: tenantId });

        expect(
          errorOf(await graphql(manager, CREATE_INVITATION, { id: tenantId })),
        ).toEqual({ code: "CONFLICT", message });
      },
    );

    it("keeps the link and the access when the details change", async () => {
      const { tenantId, token } = await invited();
      const input = { name: "New Name", email: SIGN_IN.email };
      await expect(
        read(manager, UPDATE_TENANT, { id: tenantId, input }),
      ).resolves.toMatchObject({ access: "INVITED" });
      const person = await createUser(null);
      await accept(person, token);

      // The address decides who may accept, not who has access already.
      const moved = { ...input, email: "new@example.test" };
      await expect(
        read(manager, UPDATE_TENANT, { id: tenantId, input: moved }),
      ).resolves.toMatchObject({ access: "ACTIVE" });
      expect((await accept(person, token)).errors).toBeUndefined();
      await expect(unitsOf(person)).resolves.toEqual([unit]);
    });

    it("links one of two people who open the same link at once", async () => {
      const { tenantId, token } = await invited();
      const people = [await createUser(null), await createUser(null)];

      const bodies = await atTheSameMoment(
        [tenantId],
        ...people.map((person) => () => accept(person, token)),
      );

      expect(bodies.map(codeOf).sort()).toEqual(["NOT_FOUND", undefined]);
      const accounts = await Promise.all(people.map(accountOf));
      const roles = accounts.map(({ role }) => role);
      expect(roles).toHaveLength(2);
      expect(roles).toEqual(expect.arrayContaining(["TENANT", null]));
    });

    it("answers a double click of one person with success twice", async () => {
      const { tenantId, token } = await invited();
      const person = await createUser(null);
      const click = () => accept(person, token);

      const bodies = await atTheSameMoment([tenantId], click, click);

      expect(bodies.map(codeOf)).toEqual([undefined, undefined]);
      await expect(unitsOf(person)).resolves.toEqual([unit]);
    });

    it("leaves one open link when several are created at once", async () => {
      const tenantId = await newTenant();
      const create = () => invite(tenantId);

      const links = await atTheSameMoment([tenantId], create, create, create);

      await expect(openInvitations(tenantId)).resolves.toBe(1);
      const person = await createUser(null);
      const codes = [];
      for (const { token } of links) {
        codes.push(codeOf(await accept(person, token)));
      }
      expect(codes.filter((code) => code === undefined)).toHaveLength(1);
    });

    it.each(["accept", "create"])(
      "gives access or a new link, never both, when %s comes first",
      async (first) => {
        const { tenantId, token } = await invited();
        const person = await createUser(null);
        const calls = [
          () => accept(person, token),
          () => graphql(manager, CREATE_INVITATION, { id: tenantId }),
        ];
        if (first === "create") calls.reverse();

        const bodies = await atTheSameMoment([tenantId], ...calls);

        const { access } = await tenantOf(tenantId);
        const accepted = access === "ACTIVE";
        await expect(openInvitations(tenantId)).resolves.toBe(accepted ? 0 : 1);
        expect(bodies.map(codeOf).filter(Boolean)).toEqual([
          accepted ? "CONFLICT" : "NOT_FOUND",
        ]);
        await expect(accountOf(person)).resolves.toMatchObject({
          role: accepted ? "TENANT" : null,
        });
      },
    );
  });

  describe("AC5: ending a tenancy", () => {
    it("stops every tenant operation with the next request; the manager keeps the requests", async () => {
      const { tenantId, token } = await invited();
      const person = await createUser(null);
      await accept(person, token);
      const input = inputFor(unit);
      const { id } = await read<{ id: string }>(person, SUBMIT, { input });

      await expect(
        read(manager, END_TENANCY, { id: tenantId }),
      ).resolves.toMatchObject({ access: "ENDED", invitationExpiresAt: null });

      await expect(unitsOf(person)).resolves.toEqual([]);
      await expect(read(person, MY_REQUESTS)).resolves.toEqual([]);
      expect(codeOf(await graphql(person, MY_REQUEST, { id }))).toBe(
        "NOT_FOUND",
      );
      // A new one, and the repeat of the one that was stored.
      for (const again of [inputFor(unit), input]) {
        expect(codeOf(await graphql(person, SUBMIT, { input: again }))).toBe(
          "NOT_FOUND",
        );
      }
      await expect(
        read(manager, MANAGED_REQUEST, { id }),
      ).resolves.toMatchObject({ id });
      await expect(read(manager, MANAGED_REQUESTS)).resolves.toMatchObject({
        totalCount: 1,
      });
    });

    it("keeps the first date when it is repeated", async () => {
      const tenantId = await newTenant();
      const endedAt = async () =>
        (
          await harness
            .prisma()
            .tenant.findUniqueOrThrow({ where: { id: tenantId } })
        ).endedAt;
      await read(manager, END_TENANCY, { id: tenantId });
      const first = await endedAt();

      await expect(
        read(manager, END_TENANCY, { id: tenantId }),
      ).resolves.toMatchObject({ access: "ENDED" });
      expect(first).toBeInstanceOf(Date);
      await expect(endedAt()).resolves.toEqual(first);
    });

    it.each(["accept", "end"])(
      "leaves no access behind when %s comes first at the same moment",
      async (first) => {
        const { tenantId, token } = await invited();
        const person = await createUser(UserRole.TENANT);
        const calls = [
          () => accept(person, token),
          () => graphql(manager, END_TENANCY, { id: tenantId }),
        ];
        if (first === "end") calls.reverse();

        await atTheSameMoment([tenantId], ...calls);

        await expect(tenantOf(tenantId)).resolves.toMatchObject({
          access: "ENDED",
        });
        await expect(openInvitations(tenantId)).resolves.toBe(0);
        await expect(unitsOf(person)).resolves.toEqual([]);
        expect(codeOf(await accept(person, token))).toBe("NOT_FOUND");
      },
    );
  });

  describe("AC7 and AC8: who cannot accept", () => {
    it("refuses a manager, also with a link that does not exist", async () => {
      const { tenantId, token } = await invited();
      const other = await createUser(UserRole.PROPERTY_MANAGER);

      for (const link of [token, "unknown"]) {
        expect(codeOf(await accept(other, link))).toBe("CONFLICT");
      }
      await expect(accountOf(other)).resolves.toMatchObject({
        role: "PROPERTY_MANAGER",
      });
      await expect(openInvitations(tenantId)).resolves.toBe(1);
    });

    it("refuses a second tenancy of the unit and keeps that link open", async () => {
      const person = await createUser(null);
      await accept(person, (await invited()).token);
      const second = await invited();

      expect(errorOf(await accept(person, second.token))).toEqual({
        code: "CONFLICT",
        message: "You already have access to this home.",
      });
      await expect(openInvitations(second.tenantId)).resolves.toBe(1);

      const flatmate = await createUser(null);
      await accept(flatmate, second.token);
      await expect(unitsOf(flatmate)).resolves.toEqual([unit]);
    });

    // Writing the role locks a new account anyway; a tenant's needs the explicit lock.
    it.each([
      ["a new account", null],
      ["a tenant", UserRole.TENANT],
    ])(
      "gives %s one of two invitations of a unit accepted at once",
      async (_case, role) => {
        const one = await invited();
        const two = await invited();
        const person = await createUser(role);

        const bodies = await atTheSameMoment(
          [one.tenantId, two.tenantId],
          () => accept(person, one.token),
          () => accept(person, two.token),
        );

        expect(bodies.map(codeOf).sort()).toEqual(["CONFLICT", undefined]);
        const { id } = await accountOf(person);
        await expect(
          harness.prisma().tenant.count({
            where: { unitId: unit, userId: id, endedAt: null },
          }),
        ).resolves.toBe(1);
      },
    );
  });

  describe("AC6: when the database fails", () => {
    const secrets = () => [...tokens, ...Object.values(TENANT_INPUT)];
    const failures: [string, (text: string) => Error, string][] = [
      ["unknown", (text) => new Error(text), "INTERNAL_SERVER_ERROR"],
      [
        "unmapped",
        (text) =>
          new Prisma.PrismaClientKnownRequestError(text, {
            code: "P2010",
            clientVersion: "test",
            meta: { row: text },
          }),
        "INTERNAL_SERVER_ERROR",
      ],
      [
        "unreachable",
        (text) =>
          new Prisma.PrismaClientKnownRequestError(text, {
            code: "P1001",
            clientVersion: "test",
          }),
        "SERVICE_UNAVAILABLE",
      ],
    ];

    it.each(failures)(
      "tells neither the client nor the log anything (%s)",
      async (_name, error, code) => {
        const { tenantId, token } = await invited();
        const person = await createUser(null);
        const prisma = harness.prisma();
        const text = `Failing row contains (${secrets().join(", ")})`;
        const input = TENANT_INPUT;
        const calls: [object, string, () => Promise<GraphqlBody>][] = [
          [prisma, "$transaction", () => accept(person, token)],
          [
            prisma,
            "$transaction",
            () => graphql(manager, CREATE_INVITATION, { id: tenantId }),
          ],
          [
            prisma,
            "$transaction",
            () => graphql(manager, END_TENANCY, { id: tenantId }),
          ],
          [
            prisma.tenant,
            "create",
            () => graphql(manager, ADD_TENANT, { id: unit, input }),
          ],
          [
            prisma.tenant,
            "update",
            () => graphql(manager, UPDATE_TENANT, { id: tenantId, input }),
          ],
        ];

        for (const [target, method, call] of calls) {
          const spy = jest
            .spyOn(target as Record<string, () => Promise<unknown>>, method)
            .mockRejectedValueOnce(error(text));
          const body = await call();
          spy.mockRestore();

          expect(codeOf(body)).toBe(code);
          for (const secret of secrets()) {
            expect(JSON.stringify(body)).not.toContain(secret);
          }
        }
        // The log is checked after every test. This proves that it was written.
        expect(written.join("\n")).toContain(
          code === "SERVICE_UNAVAILABLE"
            ? "The database is unavailable."
            : "Could not store a change of a property or tenant",
        );
        await expect(tenantOf(tenantId)).resolves.toMatchObject({
          access: "INVITED",
        });
      },
    );
  });
});
