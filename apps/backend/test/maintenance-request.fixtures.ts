import { randomUUID } from "node:crypto";
import {
  ServiceUnavailableException,
  type INestApplication,
  type LoggerService,
  type Type,
} from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import type { HttpAdapterHost } from "@nestjs/core";
import { Test } from "@nestjs/testing";
import { UserRole, type ScheduledTask } from "@prisma/client";
import { generateKeyPair, SignJWT, type KeyLike } from "jose";
import { NEVER } from "rxjs";
import request from "supertest";
import type { App } from "supertest/types";

import type { Configuration } from "@config";
import { AiClient, AiError, type JsonRequest } from "@infrastructure/ai";
import { FIREBASE_JWKS } from "@infrastructure/auth";
import { PrismaService } from "@infrastructure/prisma";
import { ObjectStorage } from "@infrastructure/storage";
import { AppModule, configureApp } from "../src/app";
import { RequestPhotosService } from "../src/modules/maintenance-request/services/request-photos.service";
import { TriageQueue } from "../src/modules/maintenance-request/worker/triage-queue.service";
import { TriageWorker } from "../src/modules/maintenance-request/worker/triage-worker.service";

const PROJECT_ID = "integration-test";
/** The claims of Firebase in every token, unless a test asks for others. */
export const SIGN_IN = {
  email: "tenant@example.test",
  email_verified: true,
  auth_time: Math.floor(Date.now() / 1000),
};
export const HOUR = 60 * 60 * 1000;

const UNIT = "unit { id label propertyName propertyAddress }";
export const TENANT_FIELDS = `
  id status description permissionToEnter accessInstructions
  contactName contactPhone contactEmail createdAt updatedAt ${UNIT}
  visitWindows { startsAt endsAt } safetyGuidance { title steps }`;

export const SUBMIT = `mutation ($input: SubmitMaintenanceRequestInput!) {
  submitMaintenanceRequest(input: $input) { ${TENANT_FIELDS} }
}`;
export const MY_UNITS = "{ myUnits { id } }";
export const MY_REQUESTS = `{ myMaintenanceRequests { ${TENANT_FIELDS} } }`;
export const MY_REQUEST = `query ($id: ID!) {
  myMaintenanceRequest(id: $id) { ${TENANT_FIELDS} }
}`;
export const MANAGED_REQUESTS = `query ($filter: ManagedRequestFilter, $page: Int! = 1) {
  managedMaintenanceRequests(filter: $filter, page: $page) {
    totalCount items { id status urgency description createdAt ${UNIT} }
  }
}`;
export const MANAGED_REQUEST = `query ($id: ID!) {
  managedMaintenanceRequest(id: $id) {
    id status urgency category hazards safetyRules description permissionToEnter
    accessInstructions contactName contactPhone contactEmail ${UNIT}
    visitWindows { startsAt endsAt }
    activities { type byUser fromStatus toStatus note }
  }
}`;

export interface GraphqlBody {
  data?: Record<string, unknown> | null;
  errors?: {
    message: string;
    extensions: { code: string; errors?: Record<string, string[]> };
  }[];
}
export interface RequestResult {
  id: string;
  status: string;
  description: string;
  accessInstructions: string | null;
  contactEmail: string | null;
  visitWindows: { startsAt: string; endsAt: string }[];
  safetyGuidance: { title: string; steps: string[] }[];
}
export interface PageResult {
  totalCount: number;
  items: { id: string }[];
}

export const codeOf = ({ errors }: GraphqlBody) => errors?.[0]?.extensions.code;

export const inputFor = (unitId: string, change: object = {}) => ({
  submissionId: randomUUID(),
  unitId,
  description: "The kitchen tap drips.",
  photoUploadIds: [] as string[],
  reportedHazards: [] as string[],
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

/** What Gemini would send. */
export const aiAnswer = (change: object = {}) => ({
  category: "PLUMBING",
  urgency: "URGENT",
  confidence: "HIGH",
  hazards: [],
  suspectedCause: "zz-cause written by the AI",
  safetyConcerns: ["zz-concern"],
  questions: [],
  ...change,
});

/** Triage tasks and emails lie in one table, but each test is about one of them. */
export const splitTasks = <T extends { tasks: ScheduledTask[] }>({
  tasks,
  ...request
}: T) => ({
  ...request,
  tasks: tasks.filter(({ type }) => type === "TRIAGE_REQUEST"),
  emailTasks: tasks.filter(({ type }) => type === "NOTIFY_EMERGENCY"),
});

/** The settings a worker reads. An empty key switches the AI off. */
export const aiConfigWith = (apiKey = "test-key") =>
  ({ get: () => ({ apiKey }) }) as unknown as ConfigService<
    Configuration,
    true
  >;

/** Stands in for Gemini. It replies by a marker in the description, so rows of other runs change nothing. */
export function createFakeAi() {
  const replies = new Map<string, () => Promise<unknown>>();
  const sent: JsonRequest[] = [];
  const client = {
    model: "test-model",
    generateJson: (request: JsonRequest): Promise<unknown> => {
      sent.push(request);
      const reply = [...replies].find(([marker]) =>
        request.text.includes(marker),
      );

      return reply ? reply[1]() : Promise.reject(new AiError("NOT_CONFIGURED"));
    },
  } as unknown as AiClient;

  return { replies, sent, client };
}

type StorageMethod = keyof ObjectStorage;

/** Stands in for the bucket, in memory. `failing` and `hanging` hold methods, or "method key". */
export function createFakeStorage() {
  const objects = new Map<string, Buffer>();
  const calls: { method: StorageMethod; key: string }[] = [];
  const failing = new Set<string>();
  const hanging = new Set<string>();
  const hooks: { onCall?: (method: StorageMethod, key: string) => unknown } =
    {};

  const run = async <T>(
    method: StorageMethod,
    key: string,
    work: () => T,
  ): Promise<T> => {
    calls.push({ method, key });
    await hooks.onCall?.(method, key);
    const isIn = (set: Set<string>) =>
      set.has("all") || set.has(method) || set.has(`${method} ${key}`);
    if (isIn(hanging)) await new Promise(() => undefined);
    if (isIn(failing)) {
      throw new ServiceUnavailableException("Photo uploads are not available.");
    }

    return work();
  };
  const read = (key: string) => {
    const bytes = objects.get(key);
    if (!bytes) throw new ServiceUnavailableException("Nothing there");

    return bytes;
  };

  const client = {
    createUploadUrl: (key: string, contentType: string, maxBytes: number) =>
      run("createUploadUrl", key, () => ({
        url: `https://storage.test/${key}`,
        headers: [
          { name: "Content-Type", value: contentType },
          { name: "x-goog-content-length-range", value: `1,${maxBytes}` },
        ],
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      })),
    createDownloadUrl: (key: string) =>
      run("createDownloadUrl", key, () => `https://storage.test/${key}?signed`),
    copy: (from: string, to: string) =>
      run("copy", from, () => {
        const bytes = objects.get(from);
        if (bytes) objects.set(to, bytes);

        return bytes !== undefined;
      }),
    inspect: (key: string) =>
      run("inspect", key, () => ({
        sizeBytes: read(key).length,
        firstBytes: read(key).subarray(0, 16),
      })),
    download: (key: string) => run("download", key, () => read(key)),
  } as unknown as ObjectStorage;

  return { objects, calls, failing, hanging, hooks, client };
}

/**
 * The real application against the test database, with helpers that only ever
 * remove the rows of the accounts they created. The triage worker stays off,
 * because the app does not listen.
 */
export function createHarness(
  logger: LoggerService | false = false,
  ai?: AiClient,
  storage = createFakeStorage(),
) {
  const uids: string[] = [];
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let privateKey: KeyLike;

  const start = async () => {
    // These tests write rows: refuse anything that is not the test database.
    const database = new URL(process.env.DATABASE_URL ?? "").pathname;
    if (!database.endsWith("_test")) {
      throw new Error("The integration tests need a test database.");
    }
    process.env.FIREBASE_PROJECT_ID = PROJECT_ID;
    const keys = await generateKeyPair("RS256");
    privateKey = keys.privateKey;

    const builder = Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(FIREBASE_JWKS)
      .useValue(() => Promise.resolve(keys.publicKey))
      .overrideProvider(ObjectStorage)
      .useValue(storage.client);
    if (ai) builder.overrideProvider(AiClient).useValue(ai);
    const module = await builder.compile();

    app = module.createNestApplication({ logger });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  };

  const cleanUp = async () => {
    const users = { firebaseUid: { in: uids } };
    // By tenant as well: a test can move a property to another manager.
    await prisma.maintenanceRequest.deleteMany({
      where: {
        OR: [{ unit: { property: { manager: users } } }, { tenantUser: users }],
      },
    });
    const property = { manager: users };
    await prisma.tenant.deleteMany({ where: { unit: { property } } });
    await prisma.unit.deleteMany({ where: { property } });
    await prisma.property.deleteMany({ where: property });
    await prisma.user.deleteMany({ where: users });
    uids.length = 0;
  };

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

  /** A manager with one property and unit, and a tenant who rents it. */
  const household = async (name: string) => {
    const manager = await createUser(UserRole.PROPERTY_MANAGER);
    const tenant = await createUser(UserRole.TENANT);
    const unit = await createUnit(manager, name);
    await rent(tenant, unit);

    return { manager, tenant, unit };
  };

  const token = (
    uid: string,
    change: { expiresAt?: string | number; claims?: object } = {},
  ) =>
    new SignJWT({ ...SIGN_IN, ...change.claims })
      .setProtectedHeader({ alg: "RS256" })
      .setSubject(uid)
      .setIssuer(`https://securetoken.google.com/${PROJECT_ID}`)
      .setAudience(PROJECT_ID)
      .setExpirationTime(change.expiresAt ?? "5m")
      .sign(privateKey);

  const http = () => request(app.getHttpServer());

  const graphqlWith = async (
    authorization: string | null,
    query: string,
    variables: object = {},
  ) => {
    const call = http().post("/graphql");
    if (authorization) call.set("authorization", authorization);

    return (await call.send({ query, variables })).body as GraphqlBody;
  };

  const graphql = async (
    uid: string | null,
    query: string,
    variables?: object,
  ) => graphqlWith(uid ? `Bearer ${await token(uid)}` : null, query, variables);

  const read = async <T>(
    uid: string,
    query: string,
    variables?: object,
  ): Promise<T> => {
    const { data, errors } = await graphql(uid, query, variables);
    expect(errors).toBeUndefined();

    return Object.values(data ?? {})[0] as T;
  };

  const submit = (uid: string, unitId: string, change?: object) =>
    read<RequestResult>(uid, SUBMIT, { input: inputFor(unitId, change) });

  return {
    start,
    storage,
    cleanUp,
    stop: () => app.close(),
    prisma: () => prisma,
    get: <T>(provider: Type<T>) => app.get<T>(provider),
    http,
    token,
    createUser,
    createUnit,
    rent,
    moveOut,
    household,
    graphql,
    graphqlWith,
    read,
    submit,
  };
}

/** Requests whose AI answers a test decides, and a worker that runs when the test says so. */
export function createTriage() {
  const { replies, sent, client } = createFakeAi();
  const logged: unknown[] = [];
  const log = (message: unknown) => void logged.push(message);
  const harness = createHarness({ log, error: log, warn: log }, client);
  const { prisma } = harness;

  const worker = (apiKey?: string) =>
    new TriageWorker(
      new TriageQueue(prisma()),
      client,
      harness.get(RequestPhotosService),
      { listen$: NEVER } as unknown as HttpAdapterHost,
      aiConfigWith(apiKey),
    );

  return {
    ...harness,
    sent,
    logged,
    worker,
    work: async () => {
      const own = worker();
      while (await own.runNext());
    },
    /** One reply per call of the AI; the last one stays. */
    submitWith: async (
      home: { tenant: string; unit: string },
      [...next]: (() => Promise<unknown>)[],
      description = "The kitchen tap drips.",
      change: object = {},
    ) => {
      const marker = randomUUID();
      replies.set(marker, () => {
        const reply = next.length > 1 ? next.shift() : next[0];

        return reply ? reply() : Promise.reject(new Error("No reply"));
      });
      const { id } = await harness.submit(home.tenant, home.unit, {
        ...change,
        description: `${description} ${marker}`,
      });

      return id;
    },
    stored: async (id: string) =>
      splitTasks(
        await prisma().maintenanceRequest.findUniqueOrThrow({
          where: { id },
          include: {
            tasks: { orderBy: { createdAt: "asc" } },
            triageResults: { orderBy: { round: "asc" } },
            clarifications: { orderBy: [{ round: "asc" }, { key: "asc" }] },
            activities: { orderBy: { createdAt: "asc" } },
          },
        }),
      ),
    userIdOf: async (firebaseUid: string) =>
      (await prisma().user.findUniqueOrThrow({ where: { firebaseUid } })).id,
    /** By the database clock, like the queue. */
    makeDue: (id: string) => prisma().$executeRaw`
      UPDATE scheduled_tasks
      SET run_at = now() - interval '1 second', locked_until = NULL
      WHERE request_id = ${id}::uuid`,
    /** Starts the calls in this order while the row is locked, so that all of them wait for it. */
    atOnce: async <T>(id: string, calls: (() => Promise<T>)[]) => {
      const running: Promise<T>[] = [];
      await prisma().$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT id FROM maintenance_requests WHERE id = ${id}::uuid FOR UPDATE`;
        for (const call of calls) {
          running.push(call());
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
      });

      return Promise.all(running);
    },
  };
}
