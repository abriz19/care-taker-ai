import { setTimeout as realDelay } from "node:timers/promises";
import { Logger } from "@nestjs/common";
import type { HttpAdapterHost } from "@nestjs/core";
import { Subject } from "rxjs";

import { AiError, type AiClient } from "@infrastructure/ai";
import type { TriageOutput } from "../domain";
import type { TriageClaim, TriageQueue } from "./triage-queue.service";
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
  let listen$: Subject<void>;
  let worker: TriageWorker;
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;

  beforeEach(() => {
    jest.resetAllMocks();
    warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
    error = jest.spyOn(Logger.prototype, "error").mockImplementation();
    claim.mockResolvedValue(null);
    // A pause lasts until the worker stops, unless a test ends it.
    delay.mockImplementation(
      (_ms, _value, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () =>
            reject(new Error("Stopped")),
          );
        }),
    );
    listen$ = new Subject();
    worker = new TriageWorker(
      { addMissing, claim, finish, release } as unknown as TriageQueue,
      { model: "test-model", generateJson } as unknown as AiClient,
      { listen$ } as unknown as HttpAdapterHost,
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
    ["a text the database refuses", { ...output, suspectedCause: "a\0b" }],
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
