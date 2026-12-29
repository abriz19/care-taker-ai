import "reflect-metadata";

import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { INestApplication, LoggerService } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { UserRole } from "@prisma/client";
import {
  getIntrospectionQuery,
  parse,
  print,
  separateOperations,
} from "graphql";
import { generateKeyPair, SignJWT, type KeyLike } from "jose";
import request from "supertest";
import type { App } from "supertest/types";

import { FIREBASE_JWKS } from "@infrastructure/auth";
import { PrismaService } from "@infrastructure/prisma";
import { AppModule, configureApp } from "../src/app";

const PROJECT_ID = "integration-test";
const HOUR = 60 * 60 * 1000;

const UNIT = "unit { id label propertyName propertyAddress }";
const TENANT_FIELDS = `
  id status description permissionToEnter accessInstructions
  contactName contactPhone contactEmail createdAt updatedAt ${UNIT}
  visitWindows { startsAt endsAt } safetyGuidance { title steps }`;
const MANAGED_FIELDS = `
  id status urgency category hazards safetyRules description permissionToEnter
  accessInstructions contactName contactPhone contactEmail ${UNIT}
  visitWindows { startsAt endsAt }
  activities { type byUser fromStatus toStatus note }`;

const SUBMIT = `mutation ($input: SubmitMaintenanceRequestInput!) {
  submitMaintenanceRequest(input: $input) { ${TENANT_FIELDS} }
}`;
const MY_UNITS = "{ myUnits { id label propertyName propertyAddress } }";
const MY_REQUESTS = `{ myMaintenanceRequests { ${TENANT_FIELDS} } }`;
const MY_REQUEST = `query ($id: ID!) {
  myMaintenanceRequest(id: $id) { ${TENANT_FIELDS} }
}`;
const MANAGED_REQUESTS = `query ($filter: ManagedRequestFilter, $page: Int! = 1) {
  managedMaintenanceRequests(filter: $filter, page: $page) {
    totalCount items { id status urgency category description createdAt ${UNIT} }
  }
}`;
const MANAGED_REQUEST = `query ($id: ID!) {
  managedMaintenanceRequest(id: $id) { ${MANAGED_FIELDS} }
}`;

interface GraphqlBody {
  data?: Record<string, unknown> | null;
  errors?: {
    message: string;
    extensions: { code: string; errors?: Record<string, string[]> };
  }[];
}
interface RequestResult {
  id: string;
  status: string;
  safetyGuidance: { title: string }[];
}
interface PageResult {
  totalCount: number;
  items: { id: string }[];
}

describe("maintenance requests", () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let privateKey: KeyLike;
  let startApp: () => Promise<INestApplication<App>>;
  const logged: string[] = [];
  const uids: string[] = [];

  // Two managers with one property and unit each, and a tenant in each unit.
  let managerA: string;
  let managerB: string;
  let tenantA: string;
  let tenantB: string;
  let unitA: string;
  let unitB: string;

  beforeAll(async () => {
    process.env.FIREBASE_PROJECT_ID = PROJECT_ID;
    const keys = await generateKeyPair("RS256");
    privateKey = keys.privateKey;

    const record = (...parts: unknown[]) => {
      logged.push(JSON.stringify(parts));
    };
    const logger: LoggerService = {
      log: record,
      error: record,
      warn: record,
      debug: record,
      verbose: record,
      fatal: record,
    };
    startApp = async () => {
      const module = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(FIREBASE_JWKS)
        .useValue(() => Promise.resolve(keys.publicKey))
        .compile();
      const started = module.createNestApplication<INestApplication<App>>({
        logger,
      });
      configureApp(started);

      return started.init();
    };
    app = await startApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    logged.length = 0;
    managerA = await createUser(UserRole.PROPERTY_MANAGER);
    managerB = await createUser(UserRole.PROPERTY_MANAGER);
    tenantA = await createUser(UserRole.TENANT);
    tenantB = await createUser(UserRole.TENANT);
    unitA = await createUnit(managerA, "House A");
    unitB = await createUnit(managerB, "House B");
    await rent(tenantA, unitA);
    await rent(tenantB, unitB);
  });

  // Runs after a failed test too, and only removes what these uids own.
  afterEach(async () => {
    const users = { firebaseUid: { in: uids } };
    const property = { manager: users };

    await prisma.maintenanceRequest.deleteMany({
      where: { unit: { property } },
    });
    await prisma.tenant.deleteMany({ where: { unit: { property } } });
    await prisma.unit.deleteMany({ where: { property } });
    await prisma.property.deleteMany({ where: property });
    await prisma.user.deleteMany({ where: users });
    uids.length = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  const createUser = async (role: UserRole | null) => {
    const firebaseUid = `requests-${randomUUID()}`;
    uids.push(firebaseUid);
    await prisma.user.create({ data: { firebaseUid, role } });

    return firebaseUid;
  };

  const createUnit = async (managerUid: string, name: string) => {
    const unit = await prisma.unit.create({
      data: {
        label: "Unit 1",
        property: {
          create: {
            name,
            address: `1 Secret Street, ${name}`,
            manager: { connect: { firebaseUid: managerUid } },
          },
        },
      },
    });

    return unit.id;
  };

  const rent = (uid: string, unitId: string) =>
    prisma.tenant.create({
      data: {
        name: "Test Tenant",
        email: "tenant@example.test",
        unit: { connect: { id: unitId } },
        user: { connect: { firebaseUid: uid } },
      },
    });

  const moveOut = (uid: string, unitId: string) =>
    prisma.tenant.updateMany({
      where: { unitId, user: { firebaseUid: uid } },
      data: { endedAt: new Date() },
    });

  const token = (uid: string) =>
    new SignJWT({})
      .setProtectedHeader({ alg: "RS256" })
      .setSubject(uid)
      .setIssuer(`https://securetoken.google.com/${PROJECT_ID}`)
      .setAudience(PROJECT_ID)
      .setExpirationTime("5m")
      .sign(privateKey);

  const graphql = async (
    uid: string | null,
    query: string,
    variables: object = {},
    target = app,
  ) => {
    const call = request(target.getHttpServer()).post("/graphql");
    if (uid) call.set("authorization", `Bearer ${await token(uid)}`);

    return (await call.send({ query, variables })).body as GraphqlBody;
  };

  const codeOf = ({ errors }: GraphqlBody) => errors?.[0]?.extensions.code;

  const read = async <T>(
    uid: string,
    query: string,
    variables?: object,
  ): Promise<T> => {
    const { data, errors } = await graphql(uid, query, variables);
    expect(errors).toBeUndefined();

    return Object.values(data ?? {})[0] as T;
  };

  const inputFor = (unitId: string, change: object = {}) => ({
    submissionId: randomUUID(),
    unitId,
    description: "The kitchen tap drips.",
    photoUploadIds: [],
    reportedHazards: [],
    visitWindows: [
      {
        startsAt: new Date(Date.now() + HOUR).toISOString(),
        endsAt: new Date(Date.now() + 3 * HOUR).toISOString(),
      },
    ],
    permissionToEnter: true,
    accessInstructions: "The key is under the blue pot.",
    contactName: "Alexandra Example",
    contactPhone: "+1 555 010 0199",
    contactEmail: "alexandra@example.test",
    ...change,
  });

  const submit = (uid: string, unitId: string, change?: object) =>
    read<RequestResult>(uid, SUBMIT, { input: inputFor(unitId, change) });

  describe("submit", () => {
    it("stores what the tenant sent and reads it back", async () => {
      const input = inputFor(unitA);
      const {
        submissionId: _submissionId,
        unitId: _unitId,
        photoUploadIds: _photoUploadIds,
        reportedHazards: _reportedHazards,
        ...content
      } = input;

      const submitted = await read<RequestResult>(tenantA, SUBMIT, { input });

      expect(submitted).toMatchObject({
        ...content,
        status: "SUBMITTED",
        unit: { id: unitA, label: "Unit 1", propertyName: "House A" },
        safetyGuidance: [],
      });
      await expect(
        read(tenantA, MY_REQUEST, { id: submitted.id }),
      ).resolves.toEqual(submitted);
      await expect(read(tenantA, MY_REQUESTS)).resolves.toEqual([submitted]);
    });

    it("writes empty hazard lists and one history entry when no rule fires", async () => {
      const { id } = await submit(tenantA, unitA);

      await expect(
        prisma.maintenanceRequest.count({
          where: { id, safetyRules: { isEmpty: true } },
        }),
      ).resolves.toBe(1);
      await expect(
        read(managerA, MANAGED_REQUEST, { id }),
      ).resolves.toMatchObject({
        urgency: null,
        hazards: [],
        safetyRules: [],
        activities: [
          {
            type: "SUBMITTED",
            byUser: true,
            fromStatus: null,
            toStatus: "SUBMITTED",
            note: null,
          },
        ],
      });
    });

    it("answers a dangerous description with an emergency and guidance", async () => {
      const submitted = await submit(tenantA, unitA, { description: " Fire " });

      expect(submitted).toMatchObject({
        status: "EMERGENCY",
        description: "Fire",
        safetyGuidance: [{ title: "Possible fire" }],
      });
      await expect(
        read(managerA, MANAGED_REQUEST, { id: submitted.id }),
      ).resolves.toMatchObject({
        urgency: "EMERGENCY",
        hazards: ["FIRE"],
        safetyRules: ["FIRE_OR_SMOKE"],
        activities: [
          { type: "SUBMITTED", byUser: true, toStatus: "SUBMITTED" },
          {
            type: "SAFETY_CHECKED",
            byUser: false,
            fromStatus: "SUBMITTED",
            toStatus: "EMERGENCY",
            note: "FIRE_OR_SMOKE",
          },
        ],
      });
    });

    it("answers a ticked hazard with an emergency and guidance", async () => {
      await expect(
        submit(tenantA, unitA, { reportedHazards: ["GAS_LEAK"] }),
      ).resolves.toMatchObject({
        status: "EMERGENCY",
        safetyGuidance: [{ title: "Possible gas leak" }],
      });
    });

    it("returns the first request for a repeated submit, with its guidance", async () => {
      const early = Date.now() + HOUR;
      const visit = (start: number) => ({
        startsAt: new Date(start).toISOString(),
        endsAt: new Date(start + HOUR).toISOString(),
      });
      const input = inputFor(unitA, {
        reportedHazards: ["GAS_LEAK", "FIRE"],
        visitWindows: [visit(early), visit(early + 5 * HOUR)],
      });
      const first = await read<RequestResult>(tenantA, SUBMIT, { input });

      await expect(
        read(tenantA, SUBMIT, {
          input: {
            ...input,
            reportedHazards: ["FIRE", "GAS_LEAK"],
            visitWindows: [visit(early + 5 * HOUR), visit(early)],
          },
        }),
      ).resolves.toEqual(first);
      expect(first.safetyGuidance).toHaveLength(2);
      await expect(
        prisma.activityLog.count({ where: { requestId: first.id } }),
      ).resolves.toBe(2);
    });

    it("answers a danger added to the same form as a new request, with guidance", async () => {
      const input = inputFor(unitA);
      const first = await read<RequestResult>(tenantA, SUBMIT, { input });

      const second = await read<RequestResult>(tenantA, SUBMIT, {
        input: { ...input, description: "The tap drips. I smell gas." },
      });

      expect(second.id).not.toBe(first.id);
      expect(second).toMatchObject({
        status: "EMERGENCY",
        safetyGuidance: [{ title: "Possible gas leak" }],
      });
      await expect(
        read(tenantA, MY_REQUEST, { id: first.id }),
      ).resolves.toEqual(first);
    });

    it("stores an emergency without the visits that cannot be used", async () => {
      const [good] = inputFor(unitA).visitWindows;
      const past = {
        startsAt: "2020-01-01T09:00:00Z",
        endsAt: "2020-01-01T10:00:00Z",
      };

      await expect(
        submit(tenantA, unitA, {
          description: "Fire",
          visitWindows: [past, good],
        }),
      ).resolves.toMatchObject({ status: "EMERGENCY", visitWindows: [good] });
      await expect(
        submit(tenantA, unitA, { description: "Fire", visitWindows: [past] }),
      ).resolves.toMatchObject({ status: "EMERGENCY", visitWindows: [] });
    });

    it.each([
      ["text", { description: "I smell gas." }],
      ["a ticked box", { reportedHazards: ["GAS_LEAK"] }],
    ])("stores a danger by %s without any visit", async (_name, danger) => {
      const submitted = await submit(tenantA, unitA, {
        ...danger,
        visitWindows: [],
      });

      expect(submitted).toMatchObject({
        status: "EMERGENCY",
        visitWindows: [],
        safetyGuidance: [{ title: "Possible gas leak" }],
      });
      await expect(
        read(tenantA, MY_REQUEST, { id: submitted.id }),
      ).resolves.toEqual(submitted);
    });

    it("refuses an ordinary report without a visit, and stores nothing", async () => {
      const { errors } = await graphql(tenantA, SUBMIT, {
        input: inputFor(unitA, { visitWindows: [] }),
      });

      expect(errors?.[0]?.extensions).toMatchObject({
        code: "UNPROCESSABLE_ENTITY",
        errors: {
          visitWindows: ["visitWindows must contain at least 1 elements"],
        },
      });
      await expect(
        prisma.maintenanceRequest.count({ where: { unitId: unitA } }),
      ).resolves.toBe(0);
    });

    it.each([["2030-01-01T09:00:00"], ["2030-01-01"], [1893488400000]])(
      "names the field of the visit time %j, which has no UTC offset",
      async (startsAt) => {
        const { errors } = await graphql(tenantA, SUBMIT, {
          input: inputFor(unitA, {
            visitWindows: [{ startsAt, endsAt: "2030-01-01T10:00:00Z" }],
          }),
        });

        expect(errors?.[0]?.extensions).toMatchObject({
          code: "UNPROCESSABLE_ENTITY",
          errors: { "visitWindows.0.startsAt": [expect.any(String)] },
        });
      },
    );

    it("creates one request for simultaneous submits", async () => {
      const input = inputFor(unitA, { reportedHazards: ["GAS_LEAK"] });

      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          read<RequestResult>(tenantA, SUBMIT, { input }),
        ),
      );

      const [first] = results;
      expect(first?.safetyGuidance).toHaveLength(1);
      for (const result of results) expect(result).toEqual(first);
      await expect(
        prisma.maintenanceRequest.findMany({
          where: { unitId: unitA },
          select: { id: true },
        }),
      ).resolves.toEqual([{ id: first?.id }]);
      await expect(
        prisma.activityLog.count({ where: { requestId: first?.id } }),
      ).resolves.toBe(2);
    });

    it("keeps the same submission id of two tenants apart", async () => {
      const submissionId = randomUUID();
      const first = await submit(tenantA, unitA, { submissionId });
      const second = await submit(tenantB, unitB, { submissionId });

      expect(second.id).not.toBe(first.id);
    });

    it("refuses another tenant's unit like one that does not exist", async () => {
      const other = await graphql(tenantA, SUBMIT, { input: inputFor(unitB) });
      const missing = await graphql(tenantA, SUBMIT, {
        input: inputFor(randomUUID()),
      });

      expect(codeOf(other)).toBe("NOT_FOUND");
      expect(codeOf(missing)).toBe("NOT_FOUND");
      expect(other.errors?.[0]?.message).toBe(missing.errors?.[0]?.message);
    });

    it("names the field of a visit in the past", async () => {
      const { errors } = await graphql(tenantA, SUBMIT, {
        input: inputFor(unitA, {
          visitWindows: [
            {
              startsAt: "2020-01-01T09:00:00.000Z",
              endsAt: "2020-01-01T10:00:00.000Z",
            },
          ],
        }),
      });

      expect(errors?.[0]?.extensions).toMatchObject({
        code: "UNPROCESSABLE_ENTITY",
        errors: { "visitWindows.0.endsAt": [expect.any(String)] },
      });
    });
  });

  describe("access", () => {
    it.each<[string, string, UserRole]>([
      ["myUnits", MY_UNITS, UserRole.TENANT],
      ["myMaintenanceRequests", MY_REQUESTS, UserRole.TENANT],
      ["myMaintenanceRequest", MY_REQUEST, UserRole.TENANT],
      ["submitMaintenanceRequest", SUBMIT, UserRole.TENANT],
      [
        "managedMaintenanceRequests",
        MANAGED_REQUESTS,
        UserRole.PROPERTY_MANAGER,
      ],
      ["managedMaintenanceRequest", MANAGED_REQUEST, UserRole.PROPERTY_MANAGER],
    ])(
      "%s refuses no token, the wrong role and no role",
      async (_name, query, role) => {
        const { id } = await submit(tenantA, unitA);
        const variables = { id, input: inputFor(unitA) };
        const wrongRole = role === UserRole.TENANT ? managerA : tenantA;
        const noRole = await createUser(null);

        expect(codeOf(await graphql(null, query, variables))).toBe(
          "UNAUTHORIZED",
        );
        expect(codeOf(await graphql(wrongRole, query, variables))).toBe(
          "FORBIDDEN",
        );
        expect(codeOf(await graphql(noRole, query, variables))).toBe(
          "FORBIDDEN",
        );
      },
    );

    it("applies a changed role on the next call", async () => {
      await prisma.user.update({
        where: { firebaseUid: tenantA },
        data: { role: null },
      });

      expect(codeOf(await graphql(tenantA, MY_UNITS))).toBe("FORBIDDEN");
    });

    it("hides a request from another tenant and another manager", async () => {
      const { id } = await submit(tenantA, unitA);

      expect(codeOf(await graphql(tenantB, MY_REQUEST, { id }))).toBe(
        "NOT_FOUND",
      );
      expect(codeOf(await graphql(managerB, MANAGED_REQUEST, { id }))).toBe(
        "NOT_FOUND",
      );
      await expect(read(tenantB, MY_REQUESTS)).resolves.toEqual([]);
      await expect(read(managerB, MANAGED_REQUESTS)).resolves.toEqual({
        totalCount: 0,
        items: [],
      });
    });

    it("hides a request from another tenant of the same unit", async () => {
      const { id } = await submit(tenantA, unitA);
      await rent(tenantB, unitA);

      expect(codeOf(await graphql(tenantB, MY_REQUEST, { id }))).toBe(
        "NOT_FOUND",
      );
      await expect(read(tenantB, MY_REQUESTS)).resolves.toEqual([]);
    });

    it("refuses an id that is not a UUID", async () => {
      const variables = { id: "1" };

      expect(codeOf(await graphql(tenantA, MY_REQUEST, variables))).toBe(
        "BAD_REQUEST",
      );
      expect(codeOf(await graphql(managerA, MANAGED_REQUEST, variables))).toBe(
        "BAD_REQUEST",
      );
    });

    it("ends the tenant's access with the tenancy, and keeps the manager's", async () => {
      const input = inputFor(unitA);
      const { id } = await read<RequestResult>(tenantA, SUBMIT, { input });
      await moveOut(tenantA, unitA);

      await expect(read(tenantA, MY_UNITS)).resolves.toEqual([]);
      await expect(read(tenantA, MY_REQUESTS)).resolves.toEqual([]);
      expect(codeOf(await graphql(tenantA, MY_REQUEST, { id }))).toBe(
        "NOT_FOUND",
      );
      // A repeated submit and a new one.
      expect(codeOf(await graphql(tenantA, SUBMIT, { input }))).toBe(
        "NOT_FOUND",
      );
      expect(
        codeOf(await graphql(tenantA, SUBMIT, { input: inputFor(unitA) })),
      ).toBe("NOT_FOUND");
      await expect(
        read(managerA, MANAGED_REQUEST, { id }),
      ).resolves.toMatchObject({ id });
    });

    it("stores a new request when the same form names another unit after a move", async () => {
      const input = inputFor(unitA);
      const first = await read<RequestResult>(tenantA, SUBMIT, { input });
      await rent(tenantA, unitB);
      await moveOut(tenantA, unitA);

      const second = await read<RequestResult>(tenantA, SUBMIT, {
        input: { ...input, unitId: unitB },
      });

      expect(second.id).not.toBe(first.id);
      expect(second).toMatchObject({ unit: { id: unitB } });
    });

    it("serves every unit a person rents", async () => {
      await rent(tenantA, unitB);
      const first = await submit(tenantA, unitA);
      const second = await submit(tenantA, unitB);

      const units = await read<{ id: string }[]>(tenantA, MY_UNITS);
      const requests = await read<RequestResult[]>(tenantA, MY_REQUESTS);

      expect(units.map(({ id }) => id)).toEqual([unitA, unitB]);
      expect(requests.map(({ id }) => id)).toEqual([second.id, first.id]);
    });
  });

  describe("manager list", () => {
    const idsOf = ({ items }: PageResult) => items.map(({ id }) => id);

    it("puts emergencies first, then the newest", async () => {
      const older = await submit(tenantA, unitA);
      const emergency = await submit(tenantA, unitA, { description: "Fire" });
      const newer = await submit(tenantA, unitA);

      const page = await read<PageResult>(managerA, MANAGED_REQUESTS);

      expect(page.totalCount).toBe(3);
      expect(idsOf(page)).toEqual([emergency.id, newer.id, older.id]);
    });

    it("sorts by urgency within a status, unknown last", async () => {
      const ids: string[] = [];
      for (const urgency of ["ROUTINE", null, "URGENT"] as const) {
        const { id } = await submit(tenantA, unitA);
        ids.push(id);
        await prisma.maintenanceRequest.update({
          where: { id },
          data: { urgency },
        });
      }
      const [routine, unknown, urgent] = ids;

      const page = await read<PageResult>(managerA, MANAGED_REQUESTS);

      expect(idsOf(page)).toEqual([urgent, routine, unknown]);
    });

    it("filters by status and urgency, and counts the same rows", async () => {
      const calm = await submit(tenantA, unitA);
      const emergency = await submit(tenantA, unitA, { description: "Fire" });
      const list = (filter: object) =>
        read<PageResult>(managerA, MANAGED_REQUESTS, { filter });

      await expect(list({ status: "SUBMITTED" })).resolves.toMatchObject({
        totalCount: 1,
        items: [{ id: calm.id }],
      });
      await expect(
        list({ status: "EMERGENCY", urgency: "EMERGENCY" }),
      ).resolves.toMatchObject({
        totalCount: 1,
        items: [{ id: emergency.id }],
      });
      await expect(
        list({ status: "SUBMITTED", urgency: "EMERGENCY" }),
      ).resolves.toEqual({ totalCount: 0, items: [] });
      await expect(
        list({ status: null, urgency: null }),
      ).resolves.toMatchObject({ totalCount: 2 });
    });

    it("returns 25 per page", async () => {
      const tenant = await prisma.user.findUniqueOrThrow({
        where: { firebaseUid: tenantA },
      });
      await prisma.maintenanceRequest.createMany({
        data: Array.from({ length: 27 }, () => ({
          unitId: unitA,
          tenantUserId: tenant.id,
          submissionId: randomUUID(),
          description: "The kitchen tap drips.",
          permissionToEnter: true,
          contactName: "Test Tenant",
          contactPhone: "555 0100",
          hazards: [],
          safetyRules: [],
        })),
      });

      const pages = await Promise.all(
        [1, 2, 3].map((page) =>
          read<PageResult>(managerA, MANAGED_REQUESTS, { page }),
        ),
      );

      expect(pages.map(({ items }) => items.length)).toEqual([25, 2, 0]);
      expect(pages.map(({ totalCount }) => totalCount)).toEqual([27, 27, 27]);
      expect(new Set(pages.flatMap(idsOf)).size).toBe(27);
    });

    it("refuses a page below 1 and survives a very high one", async () => {
      expect(
        codeOf(await graphql(managerA, MANAGED_REQUESTS, { page: 0 })),
      ).toBe("UNPROCESSABLE_ENTITY");
      await expect(
        read(managerA, MANAGED_REQUESTS, { page: 2 ** 31 - 1 }),
      ).resolves.toEqual({ totalCount: 0, items: [] });
    });
  });

  describe("query limit", () => {
    const TOO_MANY = "recursively requests too many selections";
    let production: INestApplication<App>;

    beforeAll(async () => {
      const { NODE_ENV } = process.env;
      process.env.NODE_ENV = "production";
      try {
        production = await startApp();
      } finally {
        process.env.NODE_ENV = NODE_ENV;
      }
    });
    afterAll(() => production.close());

    const messagesOf = ({ errors }: GraphqlBody) =>
      (errors ?? []).map(({ message }) => message).join("\n");

    /** Each alias counts ten: itself, the fragment and its eight fields. */
    const aliases = (count: number) => {
      const units = Array.from(
        { length: count },
        (_, n) => `u${n}: myUnits { ...F }`,
      );

      return `{ ${units.join(" ")} } fragment F on Unit { a: id b: id c: id d: id e: id f: id g: id h: id }`;
    };

    it("allows 100 selections in production, counted through fragments", async () => {
      const allowed = await graphql(tenantA, aliases(10), {}, production);
      const refused = await graphql(tenantA, aliases(11), {}, production);

      expect(allowed.errors).toBeUndefined();
      expect(messagesOf(refused)).toContain(TOO_MANY);
      expect(refused.data).toBeUndefined();
    });

    it("allows 500 elsewhere", async () => {
      const allowed = await graphql(tenantA, aliases(50));
      const refused = await graphql(tenantA, aliases(51));

      expect(allowed.errors).toBeUndefined();
      expect(messagesOf(refused)).toContain(TOO_MANY);
    });

    const folder = join(__dirname, "../../../packages/types/src/operations");
    const operations = separateOperations(
      parse(
        readdirSync(folder)
          .filter((file) => file.endsWith(".graphql"))
          .map((file) => readFileSync(join(folder, file), "utf8"))
          .join("\n"),
      ),
    );

    it("finds the operations of the clients", () => {
      expect(Object.keys(operations)).toEqual(
        expect.arrayContaining(["Me", "ManagedMaintenanceRequest"]),
      );
    });

    it.each(Object.entries(operations))(
      "lets %s through in production",
      async (_name, document) => {
        // No token and no variables: whatever is refused, it is not the document.
        const body = await graphql(null, print(document), {}, production);

        expect(codeOf(body)).not.toBe("GRAPHQL_VALIDATION_FAILED");
        expect(messagesOf(body)).not.toContain(TOO_MANY);
      },
    );

    it("lets the introspection query through outside production", async () => {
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

      expect(body.errors).toBeUndefined();
      expect(body.data).toHaveProperty("__schema");
    });
  });

  it("keeps personal data out of the logs", async () => {
    const input = inputFor(unitA, { description: "Smoke in the hallway" });
    const { id } = await read<RequestResult>(tenantA, SUBMIT, { input });
    await read(managerA, MANAGED_REQUEST, { id });
    await graphql(tenantA, SUBMIT, { input: { ...input, unitId: unitB } });
    await graphql(tenantA, SUBMIT, {
      input: { ...input, contactPhone: `${input.contactPhone} x` },
    });

    const output = logged.join("\n");
    expect(output).toContain("Request completed");
    for (const secret of [
      input.description,
      input.contactName,
      input.contactPhone,
      input.contactEmail,
      input.accessInstructions,
      "Secret Street",
    ]) {
      expect(output).not.toContain(secret);
    }
  });
});
