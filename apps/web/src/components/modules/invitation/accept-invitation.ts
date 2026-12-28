import { z } from "zod";

import { createApiClient, toApiError } from "@abriz/shared";
import {
  AcceptInvitationDocument,
  SyncCurrentUserDocument,
} from "@abriz/types";

import { env } from "~/env";
import { getFirebaseAuth } from "~/libs/firebase";

const GIVE_UP_AFTER = 30_000;

/** Where the backend's code stands in the cause of an ApiError. */
const answerSchema = z.object({
  response: z.object({
    errors: z.array(z.object({ extensions: z.object({ code: z.string() }) })),
  }),
});

/** The backend has decided: the same account gets the same answer again. */
function isRefusal(cause: unknown): boolean {
  const code =
    answerSchema.safeParse(cause).data?.response.errors[0]?.extensions.code;

  return code === "NOT_FOUND" || code === "CONFLICT";
}

/**
 * Links the invitation to the account with this uid, and to no other. Returns
 * the message to show, or null when it worked. A repeat is safe.
 *
 * Only the message gets out: the error quotes the request, with the token.
 */
export async function acceptInvitation(
  token: string,
  uid: string,
): Promise<string | null> {
  const user = getFirebaseAuth()?.currentUser;
  if (user?.uid !== uid) {
    return "Another account is signed in now. Reload the page and check the account.";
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
    // First, because an account that the backend does not know is refused.
    await client.request(SyncCurrentUserDocument, {});
    await client.request(AcceptInvitationDocument, { token });

    return null;
  } catch (error) {
    const { kind, message, cause } = toApiError(error);

    if (kind === "unauthorized") {
      return "Your sign-in is no longer valid. Choose “Use another account” and sign in again.";
    }
    if (isRefusal(cause)) return message;

    if (giveUp.signal.aborted) {
      return "The server did not answer in time. Your home may already be linked to this account, so accept again with this account before you use another one.";
    }

    return `${message} Your invitation is not lost: accept it again on this page.`;
  } finally {
    clearTimeout(timer);
  }
}
