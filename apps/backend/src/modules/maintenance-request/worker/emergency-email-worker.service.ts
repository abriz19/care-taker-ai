import { setTimeout as delay } from "node:timers/promises";
import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { HttpAdapterHost } from "@nestjs/core";

import type { Configuration } from "@config";
import { MailClient, MailError } from "@infrastructure/mail";
import { emergencyEmail } from "../domain";
import { describeError } from "../services/write-errors";
import {
  EmergencyEmailQueue,
  LAST_ATTEMPT,
  type EmailClaim,
  type EmailFailure,
} from "./emergency-email-queue.service";

const LOOPS = 3;
const POLL_MS = 2_000;
const STORE_AGAIN_MS = 2_000;
const PAUSE_AFTER_ERROR_MS = 10_000;
const STOP_WAIT_MS = 5_000;

/**
 * Emails the managers about emergencies, three at a time, so that a slow send
 * does not hold up the next. Apart from `TriageWorker`, so that a slow AI call
 * does not either. Several processes can run it at once.
 */
@Injectable()
export class EmergencyEmailWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmergencyEmailWorker.name);
  /** With the longest send before it, still shorter than the lock of a claim. */
  private readonly storeLimitMs: number = 10_000;
  private readonly stopping = new AbortController();
  /** Emails whose end is not stored and whose lock may run out. */
  private readonly loose = new Set<EmailClaim>();
  private running: Promise<unknown> | undefined;

  constructor(
    private readonly queue: EmergencyEmailQueue,
    private readonly mail: MailClient,
    private readonly httpAdapterHost: HttpAdapterHost,
    private readonly config: ConfigService<Configuration, true>,
  ) {}

  /** Starts with the server. Tests and scripts do not listen, so there it stays off. */
  onModuleInit(): void {
    this.httpAdapterHost.listen$.subscribe(() => this.start());
  }

  start(): void {
    if (this.running) return;

    this.reportSettings();
    this.running = Promise.all(Array.from({ length: LOOPS }, () => this.run()));
  }

  /**
   * Gives running sends a moment to end. After that their claims stay,
   * because the emails may be out already: released, they would surely be sent
   * twice.
   */
  async onModuleDestroy(): Promise<void> {
    this.stopping.abort();
    await Promise.race([
      this.running,
      delay(STOP_WAIT_MS, undefined, { ref: false }),
    ]);
  }

  /** Handles one email. False when none is due. */
  async runNext(): Promise<boolean> {
    // This process would send them again as soon as the database is back.
    if (this.loose.size > 0) return false;

    const claim = await this.queue.claim();
    if (!claim) return false;

    const { requestId, taskId, attempt } = claim;
    if (await this.store(claim, await this.send(claim))) {
      this.logger.error({
        message: "Gave up on the email about an emergency",
        requestId,
        taskId,
        attempt,
      });
    }

    return true;
  }

  /**
   * Repeats only the storing, never the send, until it works or the worker
   * stops. Returns what `finish` does.
   */
  private async store(
    claim: EmailClaim,
    result: "SENT" | EmailFailure,
  ): Promise<boolean> {
    try {
      for (let tries = 1; ; tries += 1) {
        try {
          return await this.inTime(this.queue.finish(claim, result));
        } catch (error) {
          if (tries === 1) {
            this.logger.error({
              message: "Could not store what became of an email, trying again",
              requestId: claim.requestId,
              taskId: claim.taskId,
              ...describeError(error),
            });
          }
        }
        if (this.stopping.signal.aborted) return false;

        await this.hold(claim);
        await this.pause(STORE_AGAIN_MS);
      }
    } finally {
      this.loose.delete(claim);
    }
  }

  /** Works while only the request is locked by somebody, not while the database is away. */
  private async hold(claim: EmailClaim): Promise<void> {
    this.loose.add(claim);
    try {
      await this.inTime(this.queue.hold(claim));
      this.loose.delete(claim);
    } catch {
      // Stays loose, and the next try follows.
    }
  }

  /**
   * A database that disappears without closing its connections never answers.
   * A late end of the call is harmless: both check the attempt.
   */
  private async inTime<T>(call: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        const error = new Error("The database did not answer in time");
        error.name = "TimeoutError";
        reject(error);
      }, this.storeLimitMs);
    });

    try {
      return await Promise.race([call, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** The names only: one of the values is the password. */
  private reportSettings(): void {
    const { isOn, isEmpty, missing } = this.config.get("mail", { infer: true });
    if (isOn) return;

    if (isEmpty) {
      this.logger.warn(
        "Email is not set up, so managers get no emails about emergencies",
      );
    } else {
      this.logger.error({
        message:
          "Email is only half set up, so managers get no emails about emergencies",
        missing,
      });
    }
  }

  private async run(): Promise<void> {
    while (!this.stopping.signal.aborted) {
      try {
        if (!(await this.runNext())) await this.pause(POLL_MS);
      } catch (error) {
        this.logger.error({
          message: "The email worker could not read its tasks",
          ...describeError(error),
        });
        await this.pause(PAUSE_AFTER_ERROR_MS);
      }
    }
  }

  private async send(claim: EmailClaim): Promise<"SENT" | EmailFailure> {
    if (claim.attempt > LAST_ATTEMPT) return this.failed(claim, "GAVE_UP");

    const { isOn, webUrl } = this.config.get("mail", { infer: true });
    if (!isOn) return this.failed(claim, "NOT_CONFIGURED");
    if (!claim.to) return this.failed(claim, "NO_ADDRESS");
    if (claim.isLimitReached) return this.failed(claim, "LIMIT_REACHED");

    try {
      await this.mail.send({
        to: claim.to,
        ...emergencyEmail(claim.emergency, webUrl),
      });

      return "SENT";
    } catch (error) {
      const { failure, detail } =
        error instanceof MailError ? error : new MailError("UNAVAILABLE");

      return this.failed(claim, failure, detail);
    }
  }

  /** Ids, the failure and the SMTP code only: no address, and nothing the server wrote. */
  private failed(
    { requestId, taskId, attempt }: EmailClaim,
    failure: EmailFailure,
    detail?: MailError["detail"],
  ): EmailFailure {
    this.logger.warn({
      message: "An email about an emergency was not sent",
      requestId,
      taskId,
      attempt,
      failure,
      ...(detail !== undefined && { detail }),
    });

    return failure;
  }

  private async pause(ms: number): Promise<void> {
    // Rejects when it is stopped, which is what ends the pause.
    await delay(ms, undefined, { signal: this.stopping.signal }).catch(
      () => undefined,
    );
  }
}
