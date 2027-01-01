import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createTransport, type Transporter } from "nodemailer";

import type { Configuration } from "@config";
import { MailError } from "./mail-error";

/** For the whole send: the look-up, the connection, the sign-in and the email. */
export const SEND_TIMEOUT_MS = 30_000;
const TLS_PORT = 465;
/** Nothing leaves the machine, so a test server there needs no certificate. */
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
}

@Injectable()
export class MailClient {
  private readonly timeoutMs: number = SEND_TIMEOUT_MS;
  private readonly from: string;
  private readonly transport: Transporter | undefined;

  constructor(config: ConfigService<Configuration, true>) {
    const { isOn, host, port, user, password, from } = config.get("mail", {
      infer: true,
    });

    this.from = from;
    if (isOn) {
      this.transport = createTransport({
        host,
        port,
        secure: port === TLS_PORT,
        // Without it, a server that offers no TLS would get the password in plain text.
        requireTLS: !LOCAL_HOSTS.includes(host),
        // Set, so that NODE_TLS_REJECT_UNAUTHORIZED cannot turn the check off.
        tls: { rejectUnauthorized: true },
        auth: { user, pass: password },
        // The library would take a text like { path } for a file or an address to read.
        disableFileAccess: true,
        disableUrlAccess: true,
        // Its log contains the addresses.
        logger: false,
        // Closes the connection at once, so that nothing goes on after the time limit.
        socketCloseTimeout: 0,
      });
    }
  }

  /** Resolves when the server has taken the email over. */
  async send({ to, subject, text, html }: Email): Promise<void> {
    if (!this.transport) throw new MailError("NOT_CONFIGURED");

    const signal = AbortSignal.timeout(this.timeoutMs);
    try {
      await this.transport.sendMail({
        // Objects: the library would read a string as a list of addresses.
        from: { name: "", address: this.from },
        to: { name: "", address: to },
        subject,
        text,
        html,
        signal,
      });
    } catch (error) {
      throw toMailError(error, signal.aborted);
    }
  }
}

/** Drops the library's error, which quotes the server and the addresses. */
function toMailError(error: unknown, isTimeout: boolean): MailError {
  if (isTimeout) return new MailError("UNAVAILABLE", "timeout");

  const { code, responseCode, permanent } = error as {
    code?: unknown;
    responseCode?: unknown;
    permanent?: unknown;
  };
  if (typeof responseCode === "number") {
    return new MailError(permanent ? "REJECTED" : "UNAVAILABLE", responseCode);
  }
  // Refused by the library itself: the address cannot be used.
  if (code === "EENVELOPE") return new MailError("REJECTED");

  return new MailError(
    "UNAVAILABLE",
    code === "ETIMEDOUT" ? "timeout" : "network",
  );
}
