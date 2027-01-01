import { setTimeout as realDelay } from "node:timers/promises";
import { Logger } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import type { HttpAdapterHost } from "@nestjs/core";
import { Subject } from "rxjs";

import type { Configuration } from "@config";
import {
  MailError,
  SEND_TIMEOUT_MS,
  type MailClient,
} from "@infrastructure/mail";
import {
  LAST_ATTEMPT,
  LOCK_SECONDS,
  type EmailClaim,
  type EmergencyEmailQueue,
} from "./emergency-email-queue.service";
import { EmergencyEmailWorker } from "./emergency-email-worker.service";

jest.mock("node:timers/promises", () => ({ setTimeout: jest.fn() }));
const delay = jest.mocked(realDelay);
const anything: unknown = expect.anything();

const claimed: EmailClaim = {
  taskId: "task-1",
  requestId: "request-1",
  attempt: 1,
  to: "zz-manager@example.test",
  isLimitReached: false,
  emergency: {
    requestId: "request-1",
    hazards: ["FIRE"],
    propertyName: "House A",
    propertyAddress: "1 Test Street",
    homeLabel: "Unit 1",
    raisedAt: new Date("2030-01-01T09:00:00.000Z"),
    isLastForNow: false,
  },
};
const ids = { requestId: "request-1", taskId: "task-1" };

describe("EmergencyEmailWorker", () => {
  const claim = jest.fn();
  const finish = jest.fn();
  const hold = jest.fn();
  const send = jest.fn();
  let missing: string[];
  let listen$: Subject<void>;
  let worker: EmergencyEmailWorker;
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;
  let endStopWait: () => void;

  beforeEach(() => {
    jest.resetAllMocks();
    warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
    error = jest.spyOn(Logger.prototype, "error").mockImplementation();
    claim.mockResolvedValue(null);
    finish.mockResolvedValue(false);
    // A pause lasts until the worker stops. The wait at the stop has no signal.
    delay.mockImplementation(
      (_ms, _value, options) =>
        new Promise((resolve, reject) => {
          if (!options?.signal) endStopWait = () => resolve(undefined);
          options?.signal?.addEventListener("abort", () =>
            reject(new Error("Stopped")),
          );
        }),
    );
    missing = [];
    listen$ = new Subject();
    worker = new EmergencyEmailWorker(
      { claim, finish, hold } as unknown as EmergencyEmailQueue,
      { send } as unknown as MailClient,
      { listen$ } as unknown as HttpAdapterHost,
      {
        get: () => ({
          isOn: missing.length === 0,
          isEmpty: missing.length === 5,
          missing,
          webUrl: "https://app.example.test",
        }),
      } as unknown as ConfigService<Configuration, true>,
    );
  });

  it("sends the email of a claim to the manager", async () => {
    claim.mockResolvedValue(claimed);

    await expect(worker.runNext()).resolves.toBe(true);

    expect(send).toHaveBeenCalledWith({
      to: "zz-manager@example.test",
      subject: "Emergency: Possible fire, House A, Unit 1",
      text: expect.stringContaining(
        "https://app.example.test/manage/request-1",
      ) as unknown,
      html: expect.any(String) as unknown,
    });
    expect(finish).toHaveBeenCalledWith(claimed, "SENT");
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it.each([
    [new MailError("UNAVAILABLE", "timeout"), "UNAVAILABLE", "timeout"],
    [new MailError("REJECTED", 550), "REJECTED", 550],
    [new Error("zz-server-text"), "UNAVAILABLE", undefined],
  ])(
    "ends %s as %s and logs no text of it",
    async (thrown, failure, detail) => {
      claim.mockResolvedValue(claimed);
      send.mockRejectedValue(thrown);

      await worker.runNext();

      expect(finish).toHaveBeenCalledWith(claimed, failure);
      expect(warn.mock.calls).toEqual([
        [
          {
            message: "An email about an emergency was not sent",
            ...ids,
            attempt: 1,
            failure,
            ...(detail !== undefined && { detail }),
          },
        ],
      ]);
    },
  );

  it("sends nothing without the settings, also when the address is missing", async () => {
    missing = ["MAIL_HOST"];
    claim.mockResolvedValue({ ...claimed, to: null });

    await worker.runNext();

    expect(send).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledWith(anything, "NOT_CONFIGURED");
  });

  it.each([null, ""])("sends nothing to the address %j", async (to) => {
    claim.mockResolvedValue({ ...claimed, to });

    await worker.runNext();

    expect(send).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledWith(anything, "NO_ADDRESS");
  });

  it("sends nothing over the limit", async () => {
    const over = { ...claimed, isLimitReached: true };
    claim.mockResolvedValue(over);

    await worker.runNext();

    expect(send).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledWith(over, "LIMIT_REACHED");
    expect(warn.mock.calls).toEqual([
      [expect.objectContaining({ ...ids, failure: "LIMIT_REACHED" })],
    ]);
    expect(error).not.toHaveBeenCalled();
  });

  it("ends a task whose attempts were all lost, without another send", async () => {
    claim.mockResolvedValue({ ...claimed, attempt: LAST_ATTEMPT + 1 });

    await worker.runNext();

    expect(send).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledWith(anything, "GAVE_UP");
  });

  it("logs an error with ids only when no attempt follows", async () => {
    claim.mockResolvedValue(claimed);
    send.mockRejectedValue(new MailError("UNAVAILABLE"));
    finish.mockResolvedValue(true);

    await worker.runNext();

    expect(error.mock.calls).toEqual([
      [
        {
          message: "Gave up on the email about an emergency",
          ...ids,
          attempt: 1,
        },
      ],
    ]);
  });

  describe("when the end of a send cannot be stored", () => {
    const failure = new Error("Failing row contains zz-text");
    const other = { ...claimed, taskId: "task-2" };

    it("repeats only that until it is stored, keeps the claim and logs it once", async () => {
      claim.mockResolvedValue(claimed);
      finish.mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);
      delay.mockResolvedValue(undefined);

      await expect(worker.runNext()).resolves.toBe(true);

      expect(send).toHaveBeenCalledTimes(1);
      expect(finish.mock.calls).toEqual([
        [claimed, "SENT"],
        [claimed, "SENT"],
        [claimed, "SENT"],
      ]);
      expect(hold.mock.calls).toEqual([[claimed], [claimed]]);
      expect(delay).toHaveBeenCalledWith(2_000, undefined, anything);
      expect(error.mock.calls).toEqual([
        [
          {
            message: "Could not store what became of an email, trying again",
            ...ids,
            error: "Error",
            code: undefined,
          },
        ],
      ]);
    });

    it("claims nothing while the database is away, because the lock may run out", async () => {
      claim.mockResolvedValue(claimed);
      finish.mockRejectedValueOnce(failure);
      hold.mockRejectedValue(failure);
      let goOn: () => void = () => undefined;
      delay.mockReturnValueOnce(
        new Promise((resolve) => {
          goOn = () => resolve(undefined);
        }),
      );
      const running = worker.runNext();
      await new Promise(setImmediate);

      await expect(worker.runNext()).resolves.toBe(false);
      expect(claim).toHaveBeenCalledTimes(1);

      goOn();
      await running;
      await expect(worker.runNext()).resolves.toBe(true);
      expect(claim).toHaveBeenCalledTimes(2);
    });

    describe("because the database does not answer", () => {
      const never = new Promise<never>(() => undefined);
      const wait = (ms: number) =>
        new Promise((resolve) => setTimeout(resolve, ms));

      beforeEach(() => {
        Object.assign(worker, { storeLimitMs: 20 });
        claim.mockResolvedValue(claimed);
      });

      it("tries again after a time limit", async () => {
        finish.mockReturnValueOnce(never);
        delay.mockResolvedValue(undefined);

        await expect(worker.runNext()).resolves.toBe(true);

        expect(send).toHaveBeenCalledTimes(1);
        expect(finish).toHaveBeenCalledTimes(2);
        expect(hold).toHaveBeenCalledTimes(1);
        expect(error.mock.calls).toEqual([
          [expect.objectContaining({ ...ids, error: "TimeoutError" })],
        ]);
      });

      it("claims nothing while the claim is being renewed, nor after that failed", async () => {
        finish.mockReturnValueOnce(never);
        hold.mockReturnValue(never);
        const running = worker.runNext();
        await wait(30);
        expect(hold).toHaveBeenCalledTimes(1);
        expect(delay).not.toHaveBeenCalled();

        await expect(worker.runNext()).resolves.toBe(false);
        await wait(30);
        expect(delay).toHaveBeenCalledWith(2_000, undefined, anything);
        await expect(worker.runNext()).resolves.toBe(false);
        expect(claim).toHaveBeenCalledTimes(1);

        await worker.onModuleDestroy();
        await running;
      });

      it("allows 10 seconds, so that the claim still holds when they are over", () => {
        const { storeLimitMs } = new EmergencyEmailWorker(
          ...([] as unknown as ConstructorParameters<
            typeof EmergencyEmailWorker
          >),
        ) as unknown as { storeLimitMs: number };

        expect(storeLimitMs).toBe(10_000);
        expect(LOCK_SECONDS * 1000).toBeGreaterThan(
          SEND_TIMEOUT_MS + storeLimitMs,
        );
      });
    });

    it("goes on with other emails while the claim holds", async () => {
      claim.mockResolvedValueOnce(claimed).mockResolvedValueOnce(other);
      finish.mockRejectedValueOnce(failure);
      const running = worker.runNext();
      await new Promise(setImmediate);

      await expect(worker.runNext()).resolves.toBe(true);

      expect(finish).toHaveBeenLastCalledWith(other, "SENT");
      await worker.onModuleDestroy();
      await running;
    });

    it("tries a last time when it stops, and then ends", async () => {
      claim.mockResolvedValue(claimed);
      finish.mockRejectedValue(failure);
      const running = worker.runNext();
      await new Promise(setImmediate);
      expect(finish).toHaveBeenCalledTimes(1);

      await worker.onModuleDestroy();
      await running;

      expect(finish).toHaveBeenCalledTimes(2);
    });
  });

  it("sends three at a time, so that a slow one does not hold up the next", async () => {
    const ends: (() => void)[] = [];
    claim.mockResolvedValue(claimed);
    send.mockImplementation(
      () => new Promise<void>((resolve) => ends.push(resolve)),
    );
    worker.start();
    await new Promise(setImmediate);
    expect(send).toHaveBeenCalledTimes(3);

    let isStopped = false;
    const stop = worker.onModuleDestroy().then(() => {
      isStopped = true;
    });
    ends[0]?.();
    ends[1]?.();
    await new Promise(setImmediate);
    expect(isStopped).toBe(false);

    ends[2]?.();
    await stop;
    expect(finish).toHaveBeenCalledTimes(3);
  });

  describe("at the start", () => {
    const start = async () => {
      worker.start();
      await new Promise(setImmediate);
      await worker.onModuleDestroy();
    };

    it("says nothing about complete settings", async () => {
      await start();

      expect(warn).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    });

    it("logs the names of the missing settings when some are set", async () => {
      missing = ["MAIL_PASSWORD", "WEB_URL"];

      await start();

      expect(error.mock.calls).toEqual([
        [
          {
            message:
              "Email is only half set up, so managers get no emails about emergencies",
            missing: ["MAIL_PASSWORD", "WEB_URL"],
          },
        ],
      ]);
      expect(warn).not.toHaveBeenCalled();
    });

    it("warns when none is set", async () => {
      missing = [
        "MAIL_HOST",
        "MAIL_USER",
        "MAIL_PASSWORD",
        "MAIL_FROM",
        "WEB_URL",
      ];

      await start();

      expect(warn.mock.calls).toEqual([
        ["Email is not set up, so managers get no emails about emergencies"],
      ]);
      expect(error).not.toHaveBeenCalled();
    });
  });

  it("has a claim that outlasts the longest send, with 20 seconds to spare", () => {
    expect(LOCK_SECONDS * 1000).toBeGreaterThanOrEqual(
      SEND_TIMEOUT_MS + 20_000,
    );
  });

  it("starts when the server listens, not before, and looks every 2 seconds", async () => {
    worker.onModuleInit();
    await new Promise(setImmediate);
    expect(claim).not.toHaveBeenCalled();

    listen$.next();
    await new Promise(setImmediate);

    expect(claim).toHaveBeenCalledTimes(3);
    expect(delay).toHaveBeenCalledWith(2_000, undefined, anything);
    await worker.onModuleDestroy();
  });

  it("pauses after a database error and goes on, without logging its message", async () => {
    claim.mockRejectedValueOnce(new Error("Can't reach zz-text"));
    delay.mockResolvedValueOnce(undefined);

    worker.start();
    await new Promise(setImmediate);

    expect(delay).toHaveBeenNthCalledWith(1, 10_000, undefined, anything);
    expect(claim).toHaveBeenCalledTimes(4);
    expect(JSON.stringify(error.mock.calls)).not.toContain("zz-text");
    await worker.onModuleDestroy();
  });

  describe("when it stops during a send", () => {
    let sent: () => void;
    let isStopped: boolean;
    let stop: Promise<void>;

    beforeEach(async () => {
      claim.mockResolvedValueOnce(claimed);
      send.mockReturnValue(
        new Promise<void>((resolve) => {
          sent = resolve;
        }),
      );
      worker.start();
      await new Promise(setImmediate);
      isStopped = false;
      stop = worker.onModuleDestroy().then(() => {
        isStopped = true;
      });
      await new Promise(setImmediate);
    });

    it("waits for it, stores its end and claims no more", async () => {
      expect(isStopped).toBe(false);
      const { length } = claim.mock.calls;

      sent();
      await stop;

      expect(finish).toHaveBeenCalledWith(claimed, "SENT");
      expect(claim).toHaveBeenCalledTimes(length);
    });

    it("waits no longer than 5 seconds, and leaves the claim as it is", async () => {
      expect(delay).toHaveBeenLastCalledWith(5_000, undefined, { ref: false });

      endStopWait();
      await stop;

      expect(finish).not.toHaveBeenCalled();
    });
  });
});
