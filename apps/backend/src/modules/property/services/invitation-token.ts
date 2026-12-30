import { createHash, randomBytes } from "node:crypto";

export const createInvitationToken = (): string =>
  randomBytes(32).toString("base64url");

/** What is stored and looked up. The token itself goes only into the link. */
export const hashInvitationToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");
