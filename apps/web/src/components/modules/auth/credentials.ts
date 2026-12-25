import { FirebaseError } from "firebase/app";
import {
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
} from "firebase/auth";

import { getFirebaseAuth } from "~/libs/firebase";

const NO_CONNECTION =
  "No connection. Check your internet connection and try again.";
const INVALID_EMAIL = "Enter a valid email address.";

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
      return "Too many attempts. Wait a few minutes and try again.";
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
