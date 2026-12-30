import "reflect-metadata";

import { format } from "node:util";
import { Prisma } from "@prisma/client";

import { AppEnvironment } from "@config";
import { createLogger } from "@infrastructure/logging";
import { TenantRequestService } from "../src/modules/maintenance-request/services/tenant-request.service";
import {
  codeOf,
  createHarness,
  inputFor,
  MANAGED_REQUEST,
  MANAGED_REQUESTS,
  MY_REQUEST,
  MY_REQUESTS,
  SUBMIT,
  type RequestResult,
} from "./maintenance-request.fixtures";

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/;

/** AC7 and AC10: what a production process writes to stdout, stderr and the console. */
describe("maintenance request logs", () => {
  // The logger that main.ts gives a production server.
  const harness = createHarness(createLogger(AppEnvironment.PRODUCTION));
  const { household, graphql, read, http, token } = harness;
  let written: string[] = [];

  // Markers that cannot appear by chance. The unit's address holds "Secret Street".
  const personal = {
    description: "Smoke in the hallway, zz-description",
    accessInstructions: "zz-access under the blue pot",
    contactName: "Zz-Name Example",
    contactPhone: "+1 555 010 0177",
    contactEmail: "zz-mail@example.test",
  };
  const SECRETS = [
    "zz-description",
    "zz-access",
    "Zz-Name",
    "010 0177",
    "zz-mail",
    "Secret Street",
  ];
  const everything = `${SECRETS.join(" ")} ${JSON.stringify(personal)}`;

  beforeAll(async () => {
    await harness.start();
  });
  beforeEach(() => {
    written = [];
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
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await harness.cleanUp();
  });
  afterAll(harness.stop);

  const expectNoPersonalData = () => {
    const output = written.join("\n");
    // Proof that the capture saw the process writing.
    expect(output).toContain("Request completed");
    for (const secret of SECRETS) expect(output).not.toContain(secret);
  };

  it("after successful calls", async () => {
    const { manager, tenant, unit } = await household("House A");
    const input = inputFor(unit, personal);
    const { id } = await read<RequestResult>(tenant, SUBMIT, { input });
    await read(tenant, SUBMIT, { input });
    await read(tenant, MY_REQUEST, { id });
    await read(tenant, MY_REQUESTS);
    await read(manager, MANAGED_REQUEST, { id });
    await read(manager, MANAGED_REQUESTS);

    expectNoPersonalData();
  });

  it("after refused calls", async () => {
    const { manager, tenant, unit } = await household("House A");
    const other = await household("House B");
    const input = inputFor(unit, personal);
    const bodies = [
      await graphql(null, SUBMIT, { input }),
      await graphql(manager, SUBMIT, { input }),
      await graphql(other.tenant, SUBMIT, { input }),
      // Not a danger, so a visit is needed.
      await graphql(tenant, SUBMIT, {
        input: {
          ...input,
          description: "The tap drips, zz-description",
          visitWindows: [],
        },
      }),
      await graphql(tenant, SUBMIT, {
        input: { ...input, contactPhone: `${everything}` },
      }),
      await graphql(tenant, SUBMIT, {
        input: { ...input, contactName: `${everything}\u0000` },
      }),
      await graphql(tenant, SUBMIT, {
        input: { ...input, extra: everything },
      }),
      await graphql(tenant, SUBMIT, {
        input: { ...input, contactPhone: { value: everything } },
      }),
      // Literals in the document, then a syntax error.
      await graphql(
        tenant,
        `mutation { submitMaintenanceRequest(input: { contactName: "${SECRETS.join(" ")}" `,
      ),
      await graphql(tenant, `{ myUnits { id "${SECRETS.join(" ")}" } }`),
    ];
    for (const body of bodies) expect(body.errors).toBeDefined();

    expectNoPersonalData();
  });

  it("after a body that is not JSON, too large or sent in the URL", async () => {
    const { tenant } = await household("House A");
    const authorization = `Bearer ${await token(tenant)}`;
    const send = (body: string) =>
      http()
        .post("/graphql")
        .set("authorization", authorization)
        .set("content-type", "application/json")
        .send(body);

    await send(`{"variables": {"contactName": "${everything}`);
    await send(`${everything}`);
    await send(JSON.stringify({ query: everything.repeat(1000) }));
    await http()
      .get("/graphql")
      .query({ query: "{ myUnits { id } }", note: everything })
      .set("authorization", authorization);

    expectNoPersonalData();
  });

  const databaseErrors: [string, () => Error, string][] = [
    ["an unknown error", () => new Error(everything), "INTERNAL_SERVER_ERROR"],
    [
      "an unmapped database error",
      () =>
        new Prisma.PrismaClientKnownRequestError(everything, {
          code: "P2000",
          clientVersion: "test",
          meta: { row: everything },
        }),
      "INTERNAL_SERVER_ERROR",
    ],
    [
      "an invalid query",
      () =>
        new Prisma.PrismaClientValidationError(everything, {
          clientVersion: "test",
        }),
      "INTERNAL_SERVER_ERROR",
    ],
    [
      "a missing relation",
      () =>
        new Prisma.PrismaClientKnownRequestError(everything, {
          code: "P2003",
          clientVersion: "test",
        }),
      "BAD_REQUEST",
    ],
    [
      "an unreachable database",
      () =>
        new Prisma.PrismaClientKnownRequestError(everything, {
          code: "P1001",
          clientVersion: "test",
        }),
      "SERVICE_UNAVAILABLE",
    ],
    [
      "a database that cannot be opened",
      () => new Prisma.PrismaClientInitializationError(everything, "test"),
      "SERVICE_UNAVAILABLE",
    ],
  ];

  it.each(databaseErrors)(
    "after %s while storing, and tells the client nothing of it",
    async (_name, error, code) => {
      const { tenant, unit } = await household("House A");
      const transaction = jest
        .spyOn(harness.prisma(), "$transaction")
        .mockRejectedValueOnce(error());

      const body = await graphql(tenant, SUBMIT, {
        input: inputFor(unit, personal),
      });

      expect(transaction).toHaveBeenCalled();
      expect(codeOf(body)).toBe(code);
      for (const secret of SECRETS) {
        expect(JSON.stringify(body)).not.toContain(secret);
      }
      expectNoPersonalData();
      // The failure itself is logged, so the capture did see the error path.
      if (code !== "BAD_REQUEST") {
        expect(written.join("\n")).toContain(
          code === "SERVICE_UNAVAILABLE"
            ? "The database is unavailable."
            : "Could not store a maintenance request",
        );
      }
    },
  );

  /** The one line the submit writes when it fails. */
  const failureLine = () => {
    const lines = written
      .flatMap((chunk) => chunk.split("\n"))
      .filter((line) => line.includes("Could not store a maintenance request"));
    expect(lines).toHaveLength(1);

    return (JSON.parse(lines[0] ?? "") as { message: Record<string, unknown> })
      .message;
  };

  const userId = async (firebaseUid: string) =>
    (await harness.prisma().user.findUniqueOrThrow({ where: { firebaseUid } }))
      .id;

  /** A danger without a visit: the submit that must never be lost unseen. */
  const urgent = (unit: string) =>
    inputFor(unit, {
      ...personal,
      reportedHazards: ["GAS_LEAK"],
      visitWindows: [],
    });

  const unreachable = () =>
    new Prisma.PrismaClientKnownRequestError(everything, {
      code: "P1001",
      clientVersion: "test",
    });

  it.each<[string, () => jest.SpyInstance, boolean]>([
    [
      "looking up the account",
      () => jest.spyOn(harness.prisma().user, "findUnique"),
      false,
    ],
    [
      "looking up the unit",
      () => jest.spyOn(harness.prisma().unit, "findFirst"),
      true,
    ],
    [
      "looking for an earlier copy",
      () => jest.spyOn(harness.prisma().maintenanceRequest, "findFirst"),
      true,
    ],
    ["storing", () => jest.spyOn(harness.prisma(), "$transaction"), true],
  ])(
    "traces a submit that fails while %s",
    async (_name, failing, knowsUser) => {
      const { tenant, unit } = await household("House A");
      const tenantUserId = await userId(tenant);
      const input = urgent(unit);
      const spy = failing().mockRejectedValueOnce(unreachable());

      const body = await graphql(tenant, SUBMIT, { input });

      expect(spy).toHaveBeenCalled();
      expect(codeOf(body)).toBe("SERVICE_UNAVAILABLE");
      const line = failureLine();
      expect(line).toMatchObject({
        submissionId: input.submissionId,
        unitId: unit,
        rules: expect.arrayContaining(["REPORTED_GAS_LEAK"]) as unknown,
        code: "P1001",
      });
      expect(line.storedSubmissionId).toMatch(UUID);
      expect(line.tenantUserId).toBe(knowsUser ? tenantUserId : undefined);
      expectNoPersonalData();

      // The logged key is the one the row gets once the database is back.
      spy.mockRestore();
      const { id } = await read<RequestResult>(tenant, SUBMIT, { input });
      const row = await harness
        .prisma()
        .maintenanceRequest.findUniqueOrThrow({ where: { id } });
      expect(row.submissionId).toBe(line.storedSubmissionId);
    },
  );

  it("says of failed answers only whether they held a danger", async () => {
    const { tenant, unit } = await household("House A");
    const { id } = await harness.submit(tenant, unit);
    const { clarifications } = await harness
      .prisma()
      .maintenanceRequest.update({
        where: { id },
        data: {
          status: "NEEDS_INFORMATION",
          clarifications: { create: { round: 1, key: "WHERE_EXACTLY" } },
        },
        select: { clarifications: true },
      });
    jest
      .spyOn(harness.get(TenantRequestService), "find")
      .mockRejectedValueOnce(unreachable());

    const body = await graphql(
      tenant,
      `
        mutation ($input: AnswerClarificationsInput!) {
          answerClarifications(input: $input) {
            id
          }
        }
      `,
      {
        input: {
          requestId: id,
          answers: clarifications.map((asked) => ({
            clarificationId: asked.id,
            answer: personal.description,
          })),
        },
      },
    );

    expect(codeOf(body)).toBe("SERVICE_UNAVAILABLE");
    const output = written.join("\n");
    expect(output).toContain("Could not store the answers of a tenant");
    expect(output).toContain('"danger":true');
    expect(output).not.toContain("FIRE_OR_SMOKE");
    expectNoPersonalData();
  });

  it("stores nothing when the answer cannot be read, and says so in the log", async () => {
    const { tenant, unit } = await household("House A");
    const input = urgent(unit);
    const tenantRequests = harness.get(TenantRequestService);
    const find = tenantRequests.find.bind(tenantRequests);
    let calls = 0;
    // The second read is the one inside the transaction, after the insert.
    jest.spyOn(tenantRequests, "find").mockImplementation((...args) => {
      calls += 1;
      return calls === 2 ? Promise.reject(unreachable()) : find(...args);
    });

    const body = await graphql(tenant, SUBMIT, { input });

    expect(calls).toBe(2);
    expect(codeOf(body)).toBe("SERVICE_UNAVAILABLE");
    await expect(
      harness.prisma().maintenanceRequest.count({ where: { unitId: unit } }),
    ).resolves.toBe(0);
    expect(failureLine()).toMatchObject({ submissionId: input.submissionId });
    expectNoPersonalData();
  });

  it("traces a submit when no database can be reached at all", async () => {
    const { tenant, unit } = await household("House A");
    const input = urgent(unit);
    const { DATABASE_URL } = process.env;
    const offline = createHarness(createLogger(AppEnvironment.PRODUCTION));
    // A closed local port: the real driver fails on the first query.
    process.env.DATABASE_URL =
      "postgresql://nobody:nothing@127.0.0.1:1/unreachable_test";
    try {
      await offline.start();
      const body = await offline.graphql(tenant, SUBMIT, { input });

      expect(codeOf(body)).toBe("SERVICE_UNAVAILABLE");
      const line = failureLine();
      expect(line).toMatchObject({
        submissionId: input.submissionId,
        unitId: unit,
        rules: expect.arrayContaining(["REPORTED_GAS_LEAK"]) as unknown,
      });
      expect(line.storedSubmissionId).toMatch(UUID);
      expect(line.code).toEqual(expect.any(String));
      expectNoPersonalData();
    } finally {
      process.env.DATABASE_URL = DATABASE_URL;
      await offline.stop();
    }
  });

  it("writes no failure line for an answer the tenant can act on", async () => {
    const { manager, tenant, unit } = await household("House A");
    const other = await household("House B");

    await graphql(manager, SUBMIT, { input: inputFor(unit, personal) });
    await graphql(tenant, SUBMIT, { input: inputFor(other.unit, personal) });
    await graphql(tenant, SUBMIT, {
      input: inputFor(unit, { description: "Tap.", visitWindows: [] }),
    });

    expect(written.join("\n")).not.toContain("Could not store");
    expectNoPersonalData();
  });
});
