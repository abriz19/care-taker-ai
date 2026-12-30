import { z } from "zod";

import { createApiClient, toApiError } from "@abriz/shared";
import {
  AcceptInvitationDocument,
  SyncCurrentUserDocument,
} from "@abriz/types";

import {
  ACCOUNT_CHANGED,
  KEEPS_HAPPENING,
} from "~/components/modules/auth/credentials";
import { env } from "~/env";
import { getFirebaseAuth } from "~/libs/firebase";

const GIVE_UP_AFTER = 30_000;

/** Where the backend's code stands in the cause of an ApiError. */
const answerSchema = z.object({
  response: z.object({
    errors: z.array(z.object({ extensions: z.object({ code: z.string() }) })),
  }),
});

const codeOf = (cause: unknown) =>
  answerSchema.safeParse(cause).data?.response.errors[0]?.extensions.code;

export type Acceptance =
  | { status: "accepted" }
  /** The backend wants the email address of the account confirmed first. */
  | { status: "unconfirmed"; message: string }
  | { status: "failed"; message: string };

const failed = (message: string): Acceptance => ({ status: "failed", message });

/**
 * Links the invitation to the account with this uid, and to no other. A repeat
 * is safe.
 *
 * Only the message gets out: the error quotes the request, with the token.
 */
export async function acceptInvitation(
  token: string,
  uid: string,
): Promise<Acceptance> {
  const user = getFirebaseAuth()?.currentUser;
  if (user?.uid !== uid) {
    return failed(ACCOUNT_CHANGED);
  }

  // Not the app's client, which signs each request as whoever is signed in
  // then: another tab can change the account between the click and the request.
  // Giving up sends nothing more, but a server that already has the request can
  // still link this account.
  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), GIVE_UP_AFTER);
  const client = createApiClient({
    url: env.NEXT_PUBLIC_API_URL,
    getToken: () => user.getIdToken(),
    fetch: (input, init) => fetch(input, { ...init, signal: giveUp.signal }),
  });

  try {
    // The address can have been confirmed after this token was issued.
    const { claims } = await user.getIdTokenResult();
    if (!claims.email_verified) await user.getIdToken(true);

    // First, because an account that the backend does not know is refused.
    await client.request(SyncCurrentUserDocument, {});
    await client.request(AcceptInvitationDocument, { token });

    return { status: "accepted" };
  } catch (error) {
    const { kind, message, cause } = toApiError(error);

    if (kind === "unauthorized") {
      return failed(
        `Your sign-in is no longer valid. Choose “Use another account” and sign in again. ${KEEPS_HAPPENING}`,
      );
    }
    const code = codeOf(cause);
    if (code === "FORBIDDEN") return { status: "unconfirmed", message };
    // The backend has decided: this account gets the same answer again.
    if (code === "NOT_FOUND" || code === "CONFLICT") return failed(message);

    if (giveUp.signal.aborted) {
      return failed(
        "The server did not answer in time. Your home may already be linked to this account, so accept again with this account before you use another one.",
      );
    }

    return failed(
      `${message} Your invitation is not lost: accept it again on this page.`,
    );
  } finally {
    clearTimeout(timer);
  }
}
