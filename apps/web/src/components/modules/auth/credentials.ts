import { FirebaseError } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
} from "firebase/auth";

import { getFirebaseAuth } from "~/libs/firebase";

const NO_CONNECTION =
  "No connection. Check your internet connection and try again.";
const INVALID_EMAIL = "Enter a valid email address.";
const TOO_MANY_ATTEMPTS =
  "Too many attempts. Wait a few minutes and try again.";

/** For tenants and managers: an account can be refused for good. */
export const KEEPS_HAPPENING =
  "If this keeps happening, contact your property manager or whoever set up your account.";

export const ACCOUNT_CHANGED =
  "Another account is signed in now. Reload the page and check the account.";
export const NOT_SET_UP = "Sign-in is not set up on this website yet.";

const codeOf = (error: unknown) =>
  error instanceof FirebaseError ? error.code : null;

function signInMessage(error: unknown): string {
  switch (codeOf(error)) {
    // One message for all of these, so it does not tell which addresses exist.
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/user-disabled":
      return "The email address or password is not correct.";
    case "auth/invalid-email":
      return INVALID_EMAIL;
    case "auth/too-many-requests":
      return TOO_MANY_ATTEMPTS;
    case "auth/network-request-failed":
    case "auth/timeout":
      return NO_CONNECTION;
    default:
      return "Signing in did not work. Please try again.";
  }
}

/** Returns the message to show, or null when the person is signed in. */
export async function signIn(
  email: string,
  password: string,
): Promise<string | null> {
  const auth = getFirebaseAuth();
  if (!auth) return signInMessage(null);

  try {
    await signInWithEmailAndPassword(auth, email, password);

    return null;
  } catch (error) {
    return signInMessage(error);
  }
}

export type AccountCreation =
  | { status: "created"; uid: string }
  /** Also when an earlier attempt worked but its answer got lost. */
  | { status: "in-use" }
  | { status: "failed"; field: "email" | "password"; message: string };

/** On success the person is signed in as well. */
export async function createAccount(
  email: string,
  password: string,
): Promise<AccountCreation> {
  const failed = (
    message: string,
    field: "email" | "password" = "password",
  ): AccountCreation => ({ status: "failed", field, message });
  const auth = getFirebaseAuth();
  if (!auth) return failed(NOT_SET_UP);

  try {
    const { user } = await createUserWithEmailAndPassword(
      auth,
      email,
      password,
    );

    return { status: "created", uid: user.uid };
  } catch (error) {
    switch (codeOf(error)) {
      case "auth/email-already-in-use":
        return { status: "in-use" };
      case "auth/invalid-email":
        return failed(INVALID_EMAIL, "email");
      case "auth/weak-password":
      case "auth/password-does-not-meet-requirements":
        return failed(
          "This password is too weak. Choose a longer one, with letters, digits and symbols.",
        );
      case "auth/too-many-requests":
        return failed(TOO_MANY_ATTEMPTS);
      case "auth/network-request-failed":
      case "auth/timeout":
        return failed(NO_CONNECTION);
      default:
        return failed("Creating the account did not work. Please try again.");
    }
  }
}

/** The signed-in person, if it is still the one with this uid. */
function userWith(uid: string) {
  const user = getFirebaseAuth()?.currentUser;

  return user?.uid === uid ? user : null;
}

function confirmationMessage(error: unknown, fallback: string): string {
  switch (codeOf(error)) {
    case "auth/too-many-requests":
      return TOO_MANY_ATTEMPTS;
    case "auth/network-request-failed":
    case "auth/timeout":
      return NO_CONNECTION;
    default:
      return fallback;
  }
}

/** What this browser knows, without asking Firebase. */
export const isAddressConfirmed = (uid: string): boolean =>
  userWith(uid)?.emailVerified ?? false;

/**
 * Sends the email with the link that confirms the address. Returns the message
 * to show, or null when it is on its way.
 *
 * No address to continue to: it would tell Firebase about the invitation.
 */
export async function sendConfirmationEmail(
  uid: string,
): Promise<string | null> {
  const user = userWith(uid);
  if (!user) return ACCOUNT_CHANGED;

  try {
    await sendEmailVerification(user);

    return null;
  } catch (error) {
    return confirmationMessage(
      error,
      "Sending the email did not work. Please try again later.",
    );
  }
}

export type AddressCheck =
  | { status: "confirmed" | "unconfirmed" }
  | { status: "failed"; message: string };

/** Asks Firebase: the address can be confirmed in another tab or on another device. */
export async function checkAddress(uid: string): Promise<AddressCheck> {
  const user = userWith(uid);
  if (!user) return { status: "failed", message: ACCOUNT_CHANGED };

  try {
    await user.reload();
    if (!user.emailVerified) return { status: "unconfirmed" };
    // The backend reads the token, and the old one still says unconfirmed.
    await user.getIdToken(true);

    return { status: "confirmed" };
  } catch (error) {
    return {
      status: "failed",
      message: confirmationMessage(
        error,
        "The check did not work. Please try again.",
      ),
    };
  }
}

/**
 * Returns the message to show, or null for the one answer everybody gets. Other
 * failures count as null too: they could tell whether the address has an account.
 */
export async function requestPasswordReset(
  email: string,
): Promise<string | null> {
  const auth = getFirebaseAuth();
  if (!auth) return null;

  try {
    await sendPasswordResetEmail(auth, email);

    return null;
  } catch (error) {
    switch (codeOf(error)) {
      case "auth/invalid-email":
        return INVALID_EMAIL;
      case "auth/network-request-failed":
      case "auth/timeout":
        return NO_CONNECTION;
      default:
        return null;
    }
  }
}
