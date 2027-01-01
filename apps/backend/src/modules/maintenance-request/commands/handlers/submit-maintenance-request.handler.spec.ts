import {
  ConflictException,
  ForbiddenException,
  Logger,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { Prisma, RequestStatus, SafetyHazard } from "@prisma/client";

import type { PrismaService } from "@infrastructure/prisma";
import type { UserAccessService } from "@shared/user";
import type { RequestPhotosService } from "../../services/request-photos.service";
import { submissionKey } from "../../services/submission-key";
import type { TenantRequestService } from "../../services/tenant-request.service";
import {
  SubmitMaintenanceRequestCommand,
  type SubmitMaintenanceRequestPayload,
} from "../impl/submit-maintenance-request.command";
import { SubmitMaintenanceRequestHandler } from "./submit-maintenance-request.handler";

const HOUR = 60 * 60 * 1000;
const stored = { id: "request-1" };
const SECRET = "Failing row contains (555 0100)";

describe("SubmitMaintenanceRequestHandler", () => {
  const requireRole = jest.fn();
  const findUnit = jest.fn();
  const find = jest.fn();
  const create = jest.fn();
  const update = jest.fn();
  const $transaction = jest.fn();
  const keep = jest.fn();
  const handler = new SubmitMaintenanceRequestHandler(
    { unit: { findFirst: findUnit }, $transaction } as unknown as PrismaService,
    { requireRole } as unknown as UserAccessService,
    { find } as unknown as TenantRequestService,
    { keep } as unknown as RequestPhotosService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    requireRole.mockResolvedValue("user-1");
    findUnit.mockResolvedValue({ id: "unit-1" });
    find.mockResolvedValueOnce(null).mockResolvedValue(stored);
    keep.mockResolvedValue({ kept: [], skipped: [] });
    create.mockResolvedValue({
      id: "request-1",
      status: RequestStatus.SUBMITTED,
    });
    $transaction.mockImplementation((run: (tx: unknown) => unknown) =>
      run({ maintenanceRequest: { create, update } }),
    );
  });

  const payloadWith = (
    change: Partial<SubmitMaintenanceRequestPayload>,
  ): SubmitMaintenanceRequestPayload => ({
    submissionId: "submission-1",
    unitId: "unit-1",
    description: "The kitchen tap drips.",
    photoUploadIds: [],
    reportedHazards: [],
    visitWindows: [
      {
        startsAt: new Date(Date.now() + HOUR),
        endsAt: new Date(Date.now() + 2 * HOUR),
      },
    ],
    permissionToEnter: true,
    contactName: "Test Tenant",
    contactPhone: "555 0100",
    ...change,
  });

  const submit = (change: Partial<SubmitMaintenanceRequestPayload> = {}) =>
    handler.execute(
      new SubmitMaintenanceRequestCommand(
        { firebaseUid: "uid-1" },
        payloadWith(change),
      ),
    );

  const past = [
    {
      startsAt: new Date(Date.now() - 2 * HOUR),
      endsAt: new Date(Date.now() - HOUR),
    },
  ];

  it("stores a request without a hazard as submitted, with empty hazard lists", async () => {
    await expect(submit()).resolves.toBe(stored);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantUserId: "user-1",
          hazards: [],
          safetyRules: [],
        }) as unknown,
      }),
    );
    expect(update).not.toHaveBeenCalled();
  });

  it.each(["The kitchen tap drips.", "Fire"])(
    "stores the triage task together with the request: %s",
    async (description) => {
      await submit({ description });

      const [[{ data }]] = create.mock.calls as [
        [{ data: { id: string; tasks: unknown } }],
      ];
      expect(data.tasks).toEqual({
        create: { type: "TRIAGE_REQUEST", dedupeKey: `triage:${data.id}:1` },
      });
    },
  );

  it("raises an emergency with each hazard and rule once", async () => {
    await submit({
      description: "Fire! There is a burning smell.",
      reportedHazards: [SafetyHazard.FIRE],
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          hazards: [SafetyHazard.FIRE],
          safetyRules: ["FIRE_OR_SMOKE", "BURNT_SMELL", "REPORTED_FIRE"],
        }) as unknown,
      }),
    );
    const [[{ data }]] = update.mock.calls as [
      [{ data: { activities: { create: { id: string } } } }],
    ];
    const { id } = data.activities.create;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(update).toHaveBeenCalledWith({
      where: { id: "request-1" },
      data: {
        status: "EMERGENCY",
        urgency: "EMERGENCY",
        tasks: {
          create: {
            type: "NOTIFY_EMERGENCY",
            dedupeKey: `emergency:request-1:${id}`,
          },
        },
        activities: {
          create: {
            id,
            type: "SAFETY_CHECKED",
            fromStatus: "SUBMITTED",
            toStatus: "EMERGENCY",
            note: "FIRE_OR_SMOKE, BURNT_SMELL, REPORTED_FIRE",
          },
        },
      },
    });
  });

  it.each([
    ["a missing role", new ForbiddenException()],
    ["a session that no longer counts", new UnauthorizedException()],
  ])(
    "answers %s before anything else, without a log line",
    async (_, refusal) => {
      const log = jest.spyOn(Logger.prototype, "error").mockImplementation();
      requireRole.mockRejectedValue(refusal);

      await expect(
        submit({ description: "Fire", visitWindows: [] }),
      ).rejects.toBe(refusal);
      expect(findUnit).not.toHaveBeenCalled();
      expect(log).not.toHaveBeenCalled();
    },
  );

  it("refuses a unit the tenant does not rent now, also for a repeated submit", async () => {
    const log = jest.spyOn(Logger.prototype, "error").mockImplementation();
    findUnit.mockResolvedValue(null);

    await expect(submit()).rejects.toBeInstanceOf(NotFoundException);
    expect(log).not.toHaveBeenCalled();
    expect(findUnit).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "unit-1",
          tenants: { some: { userId: "user-1", endedAt: null } },
        },
      }),
    );
    expect(find).not.toHaveBeenCalled();
    expect($transaction).not.toHaveBeenCalled();
  });

  it("returns the first request of a repeated submit, even when its visit has passed", async () => {
    find.mockReset().mockResolvedValue(stored);

    await expect(submit({ visitWindows: past })).resolves.toBe(stored);
    expect($transaction).not.toHaveBeenCalled();
  });

  it("refuses a visit in the past on a first submit, without a log line", async () => {
    const log = jest.spyOn(Logger.prototype, "error").mockImplementation();

    await expect(submit({ visitWindows: past })).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    expect($transaction).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it("reads the answer inside the transaction", async () => {
    await submit();

    expect(find).toHaveBeenLastCalledWith(
      "user-1",
      { id: "request-1" },
      expect.objectContaining({ maintenanceRequest: { create, update } }),
    );
    expect(find).toHaveBeenCalledTimes(2);
  });

  it("stores an emergency without the visits that cannot be used", async () => {
    await expect(
      submit({ description: "Fire", visitWindows: past }),
    ).resolves.toBe(stored);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          visitWindows: { create: [] },
        }) as unknown,
      }),
    );
  });

  it("looks a repeat up by everything the tenant sent, unusable visits included", async () => {
    const change = { description: "Fire", visitWindows: past };
    await submit(change);

    const submissionId = submissionKey(payloadWith(change));
    expect(find).toHaveBeenNthCalledWith(1, "user-1", { submissionId });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ submissionId }) as unknown,
      }),
    );
  });

  const uniqueViolation = (index: string) =>
    new Prisma.PrismaClientKnownRequestError(SECRET, {
      code: "P2002",
      clientVersion: "test",
      meta: { driverAdapterError: { cause: { constraint: { index } } } },
    });

  it("returns the first request when a simultaneous submit stored it", async () => {
    const log = jest.spyOn(Logger.prototype, "error").mockImplementation();
    create.mockRejectedValue(
      uniqueViolation("maintenance_requests_tenant_user_id_submission_id_key"),
    );

    await expect(submit()).resolves.toBe(stored);
    expect(log).not.toHaveBeenCalled();
  });

  it("does not take another unique value for a repeated submit", async () => {
    jest.spyOn(Logger.prototype, "error").mockImplementation();
    create.mockRejectedValue(
      uniqueViolation("maintenance_photos_object_key_key"),
    );

    await expect(submit()).rejects.toBeInstanceOf(ConflictException);
  });

  describe("a failed submit", () => {
    const unreachable = () =>
      new Prisma.PrismaClientInitializationError(SECRET, "test", "P1001");
    const failures: [string, () => void, object, number][] = [
      [
        "while storing",
        () => create.mockRejectedValue(new Error(SECRET)),
        { error: "Error" },
        500,
      ],
      [
        "at the commit",
        () =>
          $transaction.mockImplementation(
            async (run: (tx: unknown) => Promise<unknown>) => {
              await run({ maintenanceRequest: { create, update } });
              throw new Error(SECRET);
            },
          ),
        { error: "Error" },
        500,
      ],
      [
        "without a database, at the role check",
        () => requireRole.mockRejectedValue(unreachable()),
        {
          error: "PrismaClientInitializationError",
          code: "P1001",
          tenantUserId: undefined,
        },
        503,
      ],
      [
        "without a database, at the unit check",
        () => findUnit.mockRejectedValue(unreachable()),
        { error: "PrismaClientInitializationError", code: "P1001" },
        503,
      ],
      [
        "without a database, before storing",
        () => find.mockReset().mockRejectedValue(unreachable()),
        { error: "PrismaClientInitializationError", code: "P1001" },
        503,
      ],
      [
        "because the tenancy ended meanwhile",
        () => find.mockReset().mockResolvedValue(null),
        { error: "NotFoundException" },
        404,
      ],
    ];

    it.each(failures)(
      "%s leaves one line to trace it, without tenant text",
      async (_case, fail, expected, status) => {
        const log = jest.spyOn(Logger.prototype, "error").mockImplementation();
        fail();

        const payload = payloadWith({ description: "Fire" });
        const error: unknown = await submit(payload).catch(
          (reason: unknown) => reason,
        );

        expect(error).toMatchObject({ status });
        expect((error as Error).stack).not.toContain(SECRET);
        expect(log.mock.calls).toEqual([
          [
            {
              message: "Could not store a maintenance request",
              submissionId: "submission-1",
              storedSubmissionId: submissionKey(payload),
              unitId: "unit-1",
              tenantUserId: "user-1",
              rules: ["FIRE_OR_SMOKE"],
              ...expected,
            },
          ],
        ]);
      },
    );
  });
});
