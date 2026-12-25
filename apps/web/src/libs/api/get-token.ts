import { getFirebaseAuth } from "~/libs/firebase";

/** The ID token of the signed-in person. Null when signed out or not set up. */
export async function getToken(): Promise<string | null> {
  const auth = getFirebaseAuth();
  if (!auth) return null;

  // After a reload, currentUser is null until the stored session is restored.
  await auth.authStateReady();

  return auth.currentUser ? auth.currentUser.getIdToken() : null;
}
