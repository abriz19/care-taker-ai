import { skipToken, useQuery } from "@tanstack/react-query";

import { SyncCurrentUserDocument, type UserRole } from "@abriz/types";

import { useSession } from "~/components/modules/auth/use-session";
import { apiClient } from "~/libs/api/client";

export type AccountState =
  | { status: "loading" }
  | { status: "unconfigured" }
  | { status: "signed-out" }
  | { status: "failed"; message: string; retry: () => void }
  | { status: "not-linked"; email: string | null }
  | { status: "linked"; id: string; role: UserRole };

/** Who is signed in according to the backend, which creates the user if needed. */
export function useAccount(): AccountState {
  const session = useSession();
  const uid = session.status === "signed-in" ? session.uid : null;

  // A mutation run as a query: it is safe to repeat, and the cache makes it run
  // once per page load and account.
  const { data, error, refetch } = useQuery({
    queryKey: ["account", uid],
    queryFn: uid
      ? () => apiClient.request(SyncCurrentUserDocument, {})
      : skipToken,
    staleTime: Infinity,
    gcTime: Infinity,
    // Offline, fail with a message instead of waiting without one.
    networkMode: "always",
  });

  if (session.status !== "signed-in") return session;
  if (data) {
    const { id, role } = data.syncCurrentUser;

    return role
      ? { status: "linked", id, role }
      : { status: "not-linked", email: session.email };
  }
  if (error) {
    return {
      status: "failed",
      message: error.message,
      retry: () => void refetch(),
    };
  }

  return { status: "loading" };
}
