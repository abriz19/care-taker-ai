import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type * as GenAi from "@google/genai" with {
  "resolution-mode": "import",
};

import type { Configuration } from "@config";
import { AiError } from "./ai-error";

// The package has a CommonJS build but declares its types as ESM only, so
// TypeScript refuses a normal import, and Jest cannot run a dynamic one.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { GoogleGenAI } = require("@google/genai") as typeof GenAi;

/** Fixed here, because the SDK would take another address from its environment. */
const BASE_URL = "https://generativelanguage.googleapis.com/";

export interface JsonRequest {
  instructions: string;
  text: string;
  jpegs: Buffer[];
  /** A JSON Schema. The model can ignore parts of it, so check the answer. */
  schema: Record<string, unknown>;
}

/** Gemini. One call is one attempt: the caller decides about a retry. */
@Injectable()
export class AiClient {
  readonly model: string;
  protected readonly timeoutMs: number = 45_000;
  private readonly client: GenAi.GoogleGenAI | undefined;

  constructor(config: ConfigService<Configuration, true>) {
    const { apiKey, model } = config.get("ai", { infer: true });

    this.model = model;
    // Both are set so that no variable of the SDK's own can send the text to another product or address.
    if (apiKey) {
      this.client = new GoogleGenAI({
        apiKey,
        vertexai: false,
        httpOptions: { baseUrl: BASE_URL },
      });
    }
  }

  /** The parsed answer, or undefined when it is not JSON. */
  async generateJson(request: JsonRequest): Promise<unknown> {
    const answer = await this.ask(request);
    if (!answer?.trim()) throw new AiError("REFUSED");

    try {
      return JSON.parse(answer);
    } catch {
      return undefined;
    }
  }

  private async ask({
    instructions,
    text,
    jpegs,
    schema,
  }: JsonRequest): Promise<string | undefined> {
    if (!this.client) throw new AiError("NOT_CONFIGURED");

    try {
      const call = this.client.interactions.create(
        {
          model: this.model,
          system_instruction: instructions,
          input: [
            { type: "text", text },
            ...jpegs.map((jpeg) => ({
              type: "image" as const,
              mime_type: "image/jpeg",
              data: jpeg.toString("base64"),
            })),
          ],
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema,
          },
          // Google keeps the text and the answer by default.
          store: false,
        },
        // The SDK would repeat a failed call four times on its own.
        { timeout_ms: this.timeoutMs, retries: { strategy: "none" } },
      );

      return (await this.inTime(call)).output_text;
    } catch (error) {
      throw toAiError(error);
    }
  }

  /**
   * The SDK's own timeout can be lost when an answer stalls after its headers.
   * The race also handles a late error of the call that was given up.
   */
  private async inTime<T>(call: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new AiError("UNAVAILABLE", "timeout")),
        this.timeoutMs,
      );
    });

    try {
      return await Promise.race([call, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Drops the SDK's error, which can quote the request and its headers. */
function toAiError(error: unknown): AiError {
  if (error instanceof AiError) return error;

  const { name, status } = error as { name?: unknown; status?: unknown };
  if (typeof status !== "number") {
    return new AiError(
      "UNAVAILABLE",
      name === "APIConnectionTimeoutError" ? "timeout" : "network",
    );
  }
  const isRejected =
    status >= 400 && status < 500 && status !== 408 && status !== 429;

  return new AiError(isRejected ? "REJECTED" : "UNAVAILABLE", status);
}
