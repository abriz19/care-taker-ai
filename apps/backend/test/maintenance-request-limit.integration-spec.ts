import "reflect-metadata";

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  getIntrospectionQuery,
  parse,
  print,
  separateOperations,
} from "graphql";

import {
  createHarness,
  HOUR,
  inputFor,
  type GraphqlBody,
} from "./maintenance-request.fixtures";

const TOO_MANY = "recursively requests too many selections";

const folder = join(__dirname, "../../../packages/types/src/operations");
const operations = separateOperations(
  parse(
    readdirSync(folder)
      .filter((file) => file.endsWith(".graphql"))
      .map((file) => readFileSync(join(folder, file), "utf8"))
      .join("\n"),
  ),
);

const messagesOf = ({ errors }: GraphqlBody) =>
  (errors ?? []).map(({ message }) => message).join("\n");

const fields = (count: number) =>
  Array.from({ length: count }, (_, n) => `f${n}: id`).join(" ");

/** AC11: the query limit, with the operations really running. */
describe.each([
  ["production", 100],
  ["test", 500],
])("maintenance request query limit in %s", (environment, limit) => {
  const harness = createHarness();
  const { household, createUnit, graphql, read, submit } = harness;

  let home: Awaited<ReturnType<typeof household>>;

  beforeAll(async () => {
    const { NODE_ENV } = process.env;
    process.env.NODE_ENV = environment;
    try {
      await harness.start();
    } finally {
      process.env.NODE_ENV = NODE_ENV;
    }
  });
  beforeEach(async () => {
    home = await household("House A");
  });
  afterEach(harness.cleanUp);
  afterAll(harness.stop);

  it("runs every operation of the clients", async () => {
    const { id } = await submit(home.tenant, home.unit);
    const { id: asking } = await submit(home.tenant, home.unit);
    const { clarifications } = await harness
      .prisma()
      .maintenanceRequest.update({
        where: { id: asking },
        data: {
          status: "NEEDS_INFORMATION",
          clarifications: { create: { round: 1, key: "WHEN_STARTED" } },
        },
        select: { clarifications: true },
      });
    const answers = clarifications.map((asked) => ({
      clarificationId: asked.id,
      answer: "Today",
    }));
    const { id: open } = await submit(home.tenant, home.unit);
    const { updatedAt } = await harness.prisma().maintenanceRequest.update({
      where: { id: open },
      data: { status: "NEEDS_INFORMATION" },
    });
    const { propertyId } = await harness
      .prisma()
      .unit.findUniqueOrThrow({ where: { id: home.unit } });
    const tenant = { name: "Test Tenant", email: "tenant@example.test" };
    const { id: tenantId } = await harness
      .prisma()
      .tenant.create({ data: { ...tenant, unitId: home.unit } });
    const token = "a-token-of-the-test";
    await harness.prisma().invitation.create({
      data: {
        tenant: {
          create: {
            ...tenant,
            unitId: await createUnit(home.manager, "House B"),
          },
        },
        tokenHash: createHash("sha256").update(token).digest("hex"),
        expiresAt: new Date(Date.now() + HOUR),
      },
    });
    const property = { name: "House C", address: "1 Test Street" };
    // By operation: who calls it and with what. A new operation has to be added.
    const calls: Record<string, [string | null, object?]> = {
      Health: [null],
      Me: [home.tenant],
      SyncCurrentUser: [home.tenant],
      MyUnits: [home.tenant],
      MyMaintenanceRequests: [home.tenant],
      MyMaintenanceRequest: [home.tenant, { id }],
      MyMaintenanceRequestStatus: [home.tenant, { id }],
      CreatePhotoUpload: [home.tenant],
      SubmitMaintenanceRequest: [home.tenant, { input: inputFor(home.unit) }],
      ManagedMaintenanceRequests: [home.manager, { page: 1 }],
      ManagedMaintenanceRequest: [home.manager, { id }],
      AnswerClarifications: [
        home.tenant,
        { input: { requestId: asking, answers } },
      ],
      ReviewMaintenanceRequest: [
        home.manager,
        {
          input: {
            requestId: open,
            category: "GENERAL",
            urgency: "ROUTINE",
            seenUpdatedAt: updatedAt,
          },
        },
      ],
      ManagedProperties: [home.manager],
      CreateProperty: [home.manager, { input: property }],
      UpdateProperty: [home.manager, { id: propertyId, input: property }],
      CreateUnit: [home.manager, { propertyId, label: "Unit 2" }],
      UpdateUnit: [home.manager, { id: home.unit, label: "Unit 3" }],
      AddTenant: [home.manager, { unitId: home.unit, input: tenant }],
      UpdateTenant: [home.manager, { id: tenantId, input: tenant }],
      CreateInvitation: [home.manager, { tenantId }],
      EndTenancy: [home.manager, { tenantId }],
      AcceptInvitation: [home.tenant, { token }],
    };
    expect(Object.keys(calls).sort()).toEqual(Object.keys(operations).sort());

    for (const [name, [uid, variables]] of Object.entries(calls)) {
      const document = operations[name];
      if (!document) throw new Error(name);
      const { errors } = await graphql(uid, print(document), variables);
      expect({ name, errors }).toEqual({ name, errors: undefined });
    }
  });

  // myUnits is one selection; the rest are the fields, spreads and fragment fields.
  it.each<[string, (total: number) => string]>([
    ["plain fields", (total) => `{ myUnits { ${fields(total - 1)} } }`],
    [
      "a fragment inside a fragment",
      (total) =>
        `{ myUnits { ...A } } fragment A on Unit { ...B } fragment B on Unit { ${fields(total - 3)} }`,
    ],
    [
      "an inline fragment",
      (total) => `{ myUnits { ... on Unit { ${fields(total - 2)} } } }`,
    ],
  ])("draws the line exactly, counting %s", async (_name, query) => {
    const allowed = await graphql(home.tenant, query(limit));
    const refused = await graphql(home.tenant, query(limit + 1));

    expect(allowed.errors).toBeUndefined();
    expect(messagesOf(refused)).toContain(TOO_MANY);
    expect(refused.data ?? null).toBeNull();
  });

  it("answers fragments that double at every level at once", async () => {
    const chain = Array.from(
      { length: 40 },
      (_, n) => `fragment F${n} on Unit { ...F${n + 1} ...F${n + 1} }`,
    ).join(" ");

    const started = Date.now();
    const body = await graphql(
      home.tenant,
      `
        {
          myUnits {
            ...F0
          }
        }
        ${chain}
        fragment F40 on Unit {
          id
        }
      `,
    );

    expect(messagesOf(body)).toContain(TOO_MANY);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("refuses fragments that include each other", async () => {
    const body = await graphql(
      home.tenant,
      "{ myUnits { ...A } } fragment A on Unit { id ...B } fragment B on Unit { id ...A }",
    );

    expect(body.errors).toBeDefined();
    expect(body.data ?? null).toBeNull();
  });

  it("stores nothing when one request holds too many submits", async () => {
    const copies = Math.ceil(limit / 2) + 1;
    // One shared variable keeps the body small: each copy counts two selections.
    const calls = Array.from(
      { length: copies },
      (_, n) => `s${n}: submitMaintenanceRequest(input: $input) { id }`,
    ).join(" ");

    const body = await graphql(
      home.tenant,
      `mutation ($input: SubmitMaintenanceRequestInput!) { ${calls} }`,
      { input: inputFor(home.unit) },
    );

    expect(messagesOf(body)).toContain(TOO_MANY);
    await expect(
      harness.prisma().maintenanceRequest.count({
        where: { unitId: home.unit },
      }),
    ).resolves.toBe(0);
  });

  it("answers introspection only outside production", async () => {
    const body = await graphql(
      null,
      getIntrospectionQuery({
        specifiedByUrl: true,
        directiveIsRepeatable: true,
        schemaDescription: true,
        inputValueDeprecation: true,
        oneOf: true,
      }),
    );

    if (environment === "production") {
      expect(body.errors).toBeDefined();
      expect(body.data ?? null).toBeNull();
    } else {
      await expect(read(home.tenant, "{ __typename }")).resolves.toBe("Query");
      expect(body.errors).toBeUndefined();
      expect(body.data).toHaveProperty("__schema");
    }
  });
});
