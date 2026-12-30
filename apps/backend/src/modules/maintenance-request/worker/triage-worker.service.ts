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
import { AiClient, AiError, type AiFailure } from "@infrastructure/ai";
import { parseTriageOutput, type TriageOutput } from "../domain";
import { RequestPhotosService } from "../services/request-photos.service";
import { triagePrompt } from "../services/triage-prompt";
import { describeError } from "../services/write-errors";
import {
  LAST_ATTEMPT,
  QUICK_ATTEMPTS,
  TriageQueue,
  type TriageClaim,
  type TriageFailure,
} from "./triage-queue.service";

const POLL_MS = 2_000;
const PAUSE_AFTER_ERROR_MS = 10_000;
const ADD_MISSING_EVERY_MS = 60_000;

const STOPPED = Symbol("stopped");

const FAILURES: Record<AiFailure, TriageFailure> = {
  NOT_CONFIGURED: {
    failure: "AI_NOT_CONFIGURED",
    quick: false,
    hourly: true,
    called: false,
  },
  UNAVAILABLE: {
    failure: "AI_UNAVAILABLE",
    quick: true,
    hourly: true,
    called: true,
  },
  REJECTED: {
    failure: "AI_UNAVAILABLE",
    quick: false,
    hourly: true,
    called: true,
  },
  REFUSED: {
    failure: "AI_REFUSED",
    quick: false,
    hourly: false,
    called: true,
  },
};
const INVALID_OUTPUT: TriageFailure = {
  failure: "AI_INVALID_OUTPUT",
  quick: true,
  hourly: false,
  called: true,
};

/** Assesses one request after the other. Several processes can run it at once. */
@Injectable()
export class TriageWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TriageWorker.name);
  private readonly stopping = new AbortController();
  private running: Promise<void> | undefined;

  constructor(
    private readonly queue: TriageQueue,
    private readonly ai: AiClient,
    private readonly photos: RequestPhotosService,
    private readonly httpAdapterHost: HttpAdapterHost,
    private readonly config: ConfigService<Configuration, true>,
  ) {}

  /** Starts with the server. Tests and scripts do not listen, so there it stays off. */
  onModuleInit(): void {
    this.httpAdapterHost.listen$.subscribe(() => this.start());
  }

  start(): void {
    this.running ??= this.run();
  }

  /**
   * Waits for a running transaction, not for a running download or AI call. That request
   * can be claimed again at once.
   */
  async onModuleDestroy(): Promise<void> {
    this.stopping.abort();
    await this.running;
  }

  /** Handles one task. False when none is due. */
  async runNext(): Promise<boolean> {
    const claim = await this.queue.claim();
    if (!claim) return false;

    try {
      const result = await this.assess(claim);
      if (result === STOPPED) await this.queue.release(claim);
      else await this.queue.finish(claim, result, this.ai.model);
    } catch (error) {
      // Nothing was stored, so the task is claimed again when its lock has run out.
      this.logger.error({
        message: "Could not store a triage result",
        requestId: claim.requestId,
        taskId: claim.taskId,
        ...describeError(error),
      });
    }

    return true;
  }

  private async run(): Promise<void> {
    let addMissingAt = 0;

    while (!this.stopping.signal.aborted) {
      try {
        if (Date.now() >= addMissingAt) {
          await this.queue.addMissing();
          addMissingAt = Date.now() + ADD_MISSING_EVERY_MS;
        }
        if (!(await this.runNext())) await this.pause(POLL_MS);
      } catch (error) {
        this.logger.error({
          message: "The triage worker could not read its tasks",
          ...describeError(error),
        });
        await this.pause(PAUSE_AFTER_ERROR_MS);
      }
    }
  }

  private async assess(
    claim: TriageClaim,
  ): Promise<TriageOutput | TriageFailure | typeof STOPPED> {
    // The attempts before this one ended without a word, so the process may have died of them.
    const isOver = claim.attempt > LAST_ATTEMPT;
    if (isOver || (claim.attempt > QUICK_ATTEMPTS && !claim.hasReason)) {
      return this.failed(claim, "CRASHED", {
        failure: "AI_UNAVAILABLE",
        quick: false,
        hourly: !isOver,
        called: false,
      });
    }

    // Before the photos: without a key they would be loaded for nothing, and a
    // storage that is down as well would hide the reason.
    if (!this.config.get("ai", { infer: true }).apiKey) {
      return this.failed(claim, "NOT_CONFIGURED", FAILURES.NOT_CONFIGURED);
    }

    let jpegs: Buffer[] | typeof STOPPED;
    try {
      jpegs = await this.unlessStopped(this.photos.load(claim.photoKeys));
    } catch {
      // Never assessed without them: the manager would not know that a photo was not seen.
      return this.failed(claim, "PHOTO_UNAVAILABLE", FAILURES.UNAVAILABLE);
    }
    if (jpegs === STOPPED) return STOPPED;

    try {
      const answer = await this.unlessStopped(
        this.ai.generateJson(triagePrompt(claim.subject, jpegs)),
      );
      if (answer === STOPPED) return STOPPED;

      const output = parseTriageOutput(answer);
      if (output) return output;

      return this.failed(claim, "INVALID_OUTPUT", INVALID_OUTPUT);
    } catch (error) {
      const { failure, detail } =
        error instanceof AiError ? error : new AiError("UNAVAILABLE");

      return this.failed(claim, failure, FAILURES[failure], detail);
    }
  }

  /** Ids, the failure and the HTTP status only: the answer and the request can hold personal data. */
  private failed(
    { requestId, taskId, attempt }: TriageClaim,
    failure: string,
    result: TriageFailure,
    detail?: AiError["detail"],
  ): TriageFailure {
    this.logger.warn({
      message: "A triage attempt failed",
      requestId,
      taskId,
      attempt,
      failure,
      ...(detail !== undefined && { detail }),
    });

    return result;
  }

  private unlessStopped<T>(work: Promise<T>): Promise<T | typeof STOPPED> {
    const { signal } = this.stopping;

    return new Promise((resolve, reject) => {
      const stop = () => resolve(STOPPED);
      if (signal.aborted) stop();
      signal.addEventListener("abort", stop, { once: true });
      void work
        .then(resolve, reject)
        .finally(() => signal.removeEventListener("abort", stop));
    });
  }

  private async pause(ms: number): Promise<void> {
    // Rejects when it is stopped, which is what ends the pause.
    await delay(ms, undefined, { signal: this.stopping.signal }).catch(
      () => undefined,
    );
  }
}
