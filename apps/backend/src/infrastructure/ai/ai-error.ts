/**
 * NOT_CONFIGURED: no key. UNAVAILABLE: network, timeout, 429 or 5xx, so a later
 * attempt can work. REJECTED: any other 4xx. REFUSED: blocked or empty answer.
 */
export type AiFailure =
  "NOT_CONFIGURED" | "UNAVAILABLE" | "REJECTED" | "REFUSED";

/** Holds nothing that the SDK or Google wrote, so it can be logged. */
export class AiError extends Error {
  constructor(
    readonly failure: AiFailure,
    /** The HTTP status, or what happened instead of an answer. */
    readonly detail?: number | "timeout" | "network",
  ) {
    super(`The AI call failed: ${failure}`);
    this.name = AiError.name;
  }
}
