import { getApps, initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  indexedDBLocalPersistence,
  initializeAuth,
  type Auth,
} from "firebase/auth";

import { env } from "~/env";

export const isFirebaseConfigured = env.firebase !== null;

let auth: Auth | null = null;

/** Null on the server and when sign-in is not set up. */
export function getFirebaseAuth(): Auth | null {
  if (typeof window === "undefined" || !env.firebase) return null;

  // Not getAuth: it also loads the code for popup and redirect sign-in.
  auth ??= initializeAuth(getApps()[0] ?? initializeApp(env.firebase), {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  });

  return auth;
}
