import { setTimeout as realDelay } from "node:timers/promises";
import { Logger } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import type { HttpAdapterHost } from "@nestjs/core";
import { Subject } from "rxjs";

import type { Configuration } from "@config";
import { AiClient, AiError } from "@infrastructure/ai";
import type { TriageOutput } from "../domain";
import {
  PHOTO_LIMITS_MS,
  type RequestPhotosService,
} from "../services/request-photos.service";
import {
  LOCK_SECONDS,
  type TriageClaim,
  type TriageQueue,
} from "./triage-queue.service";
import { TriageWorker } from "./triage-worker.service";

jest.mock("node:timers/promises", () => ({ setTimeout: jest.fn() }));
const delay = jest.mocked(realDelay);
const anything: unknown = expect.anything();

const claimWith = (attempt: number, hasReason = false): TriageClaim => ({
  taskId: "task-1",
  requestId: "request-1",
  attempt,
  hasReason,
  subject: {
    description: "zz-text",
    safetyRules: [],
    clarifications: [],
  },
  photoKeys: [],
});

const output: TriageOutput = {
  category: "PLUMBING",
  urgency: "ROUTINE",
  confidence: "HIGH",
  hazards: [],
  suspectedCause: "A worn washer.",
  safetyConcerns: [],
  questions: [],
};

describe("TriageWorker", () => {
  const addMissing = jest.fn();
  const claim = jest.fn();
  const finish = jest.fn();
  const release = jest.fn();
  const generateJson = jest.fn();
  const load = jest.fn();
  let apiKey: string;
  let listen$: Subject<void>;
  let worker: TriageWorker;
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;

  beforeEach(() => {
    jest.resetAllMocks();
    warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
    error = jest.spyOn(Logger.prototype, "error").mockImplementation();
    claim.mockResolvedValue(null);
    load.mockResolvedValue([]);
    // A pause lasts until the worker stops, unless a test ends it.
    delay.mockImplementation(
      (_ms, _value, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () =>
            reject(new Error("Stopped")),
          );
        }),
    );
    apiKey = "test-key";
    listen$ = new Subject();
    worker = new TriageWorker(
      { addMissing, claim, finish, release } as unknown as TriageQueue,
      { model: "test-model", generateJson } as unknown as AiClient,
      { load } as unknown as RequestPhotosService,
      { listen$ } as unknown as HttpAdapterHost,
      { get: () => ({ apiKey }) } as unknown as ConfigService<
        Configuration,
        true
      >,
    );
  });
  afterEach(() => worker.onModuleDestroy());

  it("stores a valid answer", async () => {
    claim.mockResolvedValue(claimWith(1));
    generateJson.mockResolvedValue(output);

    await expect(worker.runNext()).resolves.toBe(true);

    expect(finish).toHaveBeenCalledWith(claimWith(1), output, "test-model");
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["NOT_CONFIGURED", "AI_NOT_CONFIGURED", false, true, false],
    ["UNAVAILABLE", "AI_UNAVAILABLE", true, true, true],
    ["REJECTED", "AI_UNAVAILABLE", false, true, true],
    ["REFUSED", "AI_REFUSED", false, false, true],
  ] as const)(
    "ends %s as %s, quick retries: %s, hourly ones: %s, called: %s",
    async (failure, reason, quick, hourly, called) => {
      claim.mockResolvedValue(claimWith(2));
      generateJson.mockRejectedValue(new AiError(failure));

      await worker.runNext();

      expect(finish).toHaveBeenCalledWith(
        claimWith(2),
        { failure: reason, quick, hourly, called },
        "test-model",
      );
      expect(warn.mock.calls).toEqual([
        [
          {
            message: "A triage attempt failed",
            requestId: "request-1",
            taskId: "task-1",
            attempt: 2,
            failure,
          },
        ],
      ]);
    },
  );

  it.each([
    ["no JSON", undefined],
    ["another shape", { ...output, urgency: "zz-text" }],
  ])("retries an invalid answer: %s", async (_case, answer) => {
    claim.mockResolvedValue(claimWith(1));
    generateJson.mockResolvedValue(answer);

    await worker.runNext();

    expect(finish).toHaveBeenCalledWith(
      claimWith(1),
      {
        failure: "AI_INVALID_OUTPUT",
        quick: true,
        hourly: false,
        called: true,
      },
      "test-model",
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain("zz-text");
  });

  it("treats an unexpected error of the client as unavailable, without its message", async () => {
    claim.mockResolvedValue(claimWith(1));
    generateJson.mockRejectedValue(new Error("zz-text"));

    await worker.runNext();

    expect(finish).toHaveBeenCalledWith(
      claimWith(1),
      {
        failure: "AI_UNAVAILABLE",
        quick: true,
        hourly: true,
        called: true,
      },
      "test-model",
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain("zz-text");
  });

  describe("with photos", () => {
    const claimed = { ...claimWith(1), photoKeys: ["zz-key-1", "zz-key-2"] };

    it("sends them with the report, in their order", async () => {
      const jpegs = [Buffer.from("1"), Buffer.from("2")];
      claim.mockResolvedValue(claimed);
      load.mockResolvedValue(jpegs);
      generateJson.mockResolvedValue(output);

      await worker.runNext();

      expect(load).toHaveBeenCalledWith(["zz-key-1", "zz-key-2"]);
      expect(generateJson).toHaveBeenCalledWith(
        expect.objectContaining({ jpegs }),
      );
    });

    it("does not ask the AI without a photo that cannot be read, and logs no key", async () => {
      claim.mockResolvedValue(claimed);
      load.mockRejectedValue(new Error("No zz-key-1"));

      await worker.runNext();

      expect(generateJson).not.toHaveBeenCalled();
      expect(finish).toHaveBeenCalledWith(
        claimed,
        {
          failure: "AI_UNAVAILABLE",
          quick: true,
          hourly: true,
          called: true,
        },
        "test-model",
      );
      expect(warn.mock.calls).toEqual([
        [expect.objectContaining({ failure: "PHOTO_UNAVAILABLE" })],
      ]);
      expect(JSON.stringify(warn.mock.calls)).not.toContain("zz-key");
    });

    it("loads none and makes no call without a key", async () => {
      apiKey = "";
      claim.mockResolvedValue(claimed);
      load.mockRejectedValue(new Error("Storage is off"));

      await worker.runNext();

      expect(load).not.toHaveBeenCalled();
      expect(generateJson).not.toHaveBeenCalled();
      expect(finish).toHaveBeenCalledWith(
        claimed,
        {
          failure: "AI_NOT_CONFIGURED",
          quick: false,
          hourly: true,
          called: false,
        },
        "test-model",
      );
      expect(warn.mock.calls).toEqual([
        [expect.objectContaining({ failure: "NOT_CONFIGURED" })],
      ]);
    });

    it("stops during a download and releases the claim", async () => {
      claim.mockResolvedValue(claimed);
      load.mockReturnValue(new Promise(() => undefined));
      worker.start();
      await new Promise(setImmediate);
      expect(load).toHaveBeenCalledTimes(1);

      await worker.onModuleDestroy();

      expect(release).toHaveBeenCalledWith(claimed);
      expect(generateJson).not.toHaveBeenCalled();
    });

    it("has a claim that outlasts the downloads and the AI call, with 30 seconds to spare", () => {
      const { timeoutMs } = new AiClient({
        get: () => ({ apiKey: "", model: "" }),
      } as unknown as ConfigService<Configuration, true>) as unknown as {
        timeoutMs: number;
      };

      expect(LOCK_SECONDS * 1000).toBeGreaterThanOrEqual(
        PHOTO_LIMITS_MS.triage + timeoutMs + 30_000,
      );
    });
  });

  it.each<[string, TriageClaim, boolean]>([
    [
      "gives the reason after 3 crashes, and goes on hourly",
      claimWith(4),
      true,
    ],
    ["ends after a crash of the last attempt", claimWith(28, true), false],
  ])("%s, without a call", async (_case, claimed, hourly) => {
    claim.mockResolvedValue(claimed);

    await worker.runNext();

    expect(generateJson).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledWith(
      claimed,
      { failure: "AI_UNAVAILABLE", quick: false, hourly, called: false },
      "test-model",
    );
  });

  it.each([4, 27])("calls the AI in the hourly attempt %i", async (attempt) => {
    claim.mockResolvedValue(claimWith(attempt, true));
    generateJson.mockResolvedValue(output);

    await worker.runNext();

    expect(finish).toHaveBeenCalledWith(
      claimWith(attempt, true),
      output,
      "test-model",
    );
  });

  it("survives a result that cannot be stored, and logs no message of it", async () => {
    claim.mockResolvedValue(claimWith(1));
    generateJson.mockResolvedValue(output);
    finish.mockRejectedValue(new Error("Failing row contains zz-text"));

    await expect(worker.runNext()).resolves.toBe(true);

    expect(error.mock.calls).toEqual([
      [
        {
          message: "Could not store a triage result",
          requestId: "request-1",
          taskId: "task-1",
          error: "Error",
          code: undefined,
        },
      ],
    ]);
  });

  it("starts when the server listens, not before", async () => {
    worker.onModuleInit();
    await new Promise(setImmediate);
    expect(claim).not.toHaveBeenCalled();

    listen$.next();
    await new Promise(setImmediate);

    expect(addMissing).toHaveBeenCalledTimes(1);
    expect(claim).toHaveBeenCalledTimes(1);
  });

  it("pauses after a database error and goes on, without logging its message", async () => {
    addMissing.mockRejectedValueOnce(new Error("Can't reach zz-text"));
    delay.mockResolvedValueOnce(undefined);
    worker.start();
    await new Promise(setImmediate);

    expect(delay).toHaveBeenNthCalledWith(1, 10_000, undefined, anything);
    expect(addMissing).toHaveBeenCalledTimes(2);
    expect(claim).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(error.mock.calls)).not.toContain("zz-text");
  });

  it.each([429, "timeout", "network"] as const)(
    "logs %s as what happened to the call",
    async (detail) => {
      claim.mockResolvedValue(claimWith(1));
      generateJson.mockRejectedValue(new AiError("UNAVAILABLE", detail));

      await worker.runNext();

      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({ failure: "UNAVAILABLE", detail }),
      );
    },
  );

  it("stops during an AI call without storing anything or claiming more", async () => {
    claim.mockResolvedValue(claimWith(1));
    generateJson.mockReturnValue(new Promise(() => undefined));
    worker.start();
    await new Promise(setImmediate);
    expect(generateJson).toHaveBeenCalledTimes(1);

    await worker.onModuleDestroy();

    expect(release).toHaveBeenCalledWith(claimWith(1));
    expect(finish).not.toHaveBeenCalled();
    expect(claim).toHaveBeenCalledTimes(1);
  });

  it("waits for a result that is being stored when it stops", async () => {
    claim.mockResolvedValueOnce(claimWith(1));
    generateJson.mockResolvedValue(output);
    let stored: () => void = () => undefined;
    finish.mockReturnValue(
      new Promise<void>((resolve) => {
        stored = resolve;
      }),
    );
    worker.start();
    await new Promise(setImmediate);

    let isStopped = false;
    const stop = worker.onModuleDestroy().then(() => {
      isStopped = true;
    });
    await new Promise(setImmediate);
    expect(isStopped).toBe(false);

    stored();
    await stop;
    expect(claim).toHaveBeenCalledTimes(1);
  });
});
