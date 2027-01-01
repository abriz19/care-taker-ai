/**
 * NOT_CONFIGURED: a setting is missing. UNAVAILABLE: network, timeout or a 4xx
 * reply. REJECTED: the server refused the sign-in, the address or the email.
 */
export type MailFailure = "NOT_CONFIGURED" | "UNAVAILABLE" | "REJECTED";

/** Holds nothing that the library or the server wrote, so it can be logged. */
export class MailError extends Error {
  constructor(
    readonly failure: MailFailure,
    /** The SMTP code, or what happened instead of a reply. */
    readonly detail?: number | "timeout" | "network",
  ) {
    super(`The email was not sent: ${failure}`);
    this.name = MailError.name;
  }
}
