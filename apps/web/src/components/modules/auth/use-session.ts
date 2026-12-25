import { useCallback, useSyncExternalStore } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { onAuthStateChanged, signOut } from "firebase/auth";

import { getFirebaseAuth, isFirebaseConfigured } from "~/libs/firebase";

export type Session =
  | { status: "loading" }
  | { status: "unconfigured" }
  | { status: "signed-out" }
  | { status: "signed-in"; uid: string; email: string | null };

const INITIAL_SESSION: Session = {
  status: isFirebaseConfigured ? "loading" : "unconfigured",
};

// One Firebase listener for the page, however many components use the session.
let session = INITIAL_SESSION;
let isListening = false;
const listeners = new Set<() => void>();
const queryClients = new Set<QueryClient>();

const uidOf = (value: Session) =>
  value.status === "signed-in" ? value.uid : null;

function startListening() {
  const auth = getFirebaseAuth();
  if (!auth || isListening) return;
  isListening = true;

  onAuthStateChanged(auth, (user) => {
    const next: Session = user
      ? { status: "signed-in", uid: user.uid, email: user.email }
      : { status: "signed-out" };
    // Before the listeners, so nobody is rendered with another person's data.
    if (session.status !== "loading" && uidOf(session) !== uidOf(next)) {
      queryClients.forEach((queryClient) => queryClient.clear());
    }
    session = next;
    listeners.forEach((listener) => listener());
  });
}

const getSession = () => session;
const getInitialSession = () => INITIAL_SESSION;

export function useSession(): Session {
  const queryClient = useQueryClient();
  const subscribe = useCallback(
    (onChange: () => void) => {
      queryClients.add(queryClient);
      listeners.add(onChange);
      startListening();

      return () => {
        listeners.delete(onChange);
      };
    },
    [queryClient],
  );

  return useSyncExternalStore(subscribe, getSession, getInitialSession);
}

export function useSignOut(): () => Promise<void> {
  const queryClient = useQueryClient();

  return useCallback(async () => {
    const auth = getFirebaseAuth();
    if (auth) await signOut(auth);
    queryClient.clear();
  }, [queryClient]);
}
