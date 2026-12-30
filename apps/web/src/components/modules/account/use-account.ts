import { useEffect, useState } from "react";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";

import { toApiError } from "@abriz/shared";
import { SyncCurrentUserDocument, type UserRole } from "@abriz/types";

import { useSession } from "~/components/modules/auth/use-session";
import { apiClient } from "~/libs/api/client";

export type AccountState =
  | { status: "loading" }
  | { status: "unconfigured" }
  | { status: "signed-out" }
  /** The backend no longer accepts this sign-in: only a new one helps. */
  | { status: "refused" }
  | { status: "failed"; message: string; retry: () => void }
  | { status: "not-linked"; email: string | null }
  | { status: "linked"; id: string; role: UserRole };

const isRefusal = (error: unknown) =>
  error !== null && toApiError(error).kind === "unauthorized";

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
  if (isRefusal(error)) return { status: "refused" };
  if (error) {
    return {
      status: "failed",
      message: error.message,
      retry: () => void refetch(),
    };
  }

  return { status: "loading" };
}

/**
 * Whether the backend refused the sign-in after the account was loaded, in
 * whatever the open page asks for. It stays true: a query without data forgets
 * its error at every new try, but only a new sign-in helps.
 */
export function useIsRefusedSince(): boolean {
  const cache = useQueryClient().getQueryCache();
  const [isRefused, setIsRefused] = useState(() =>
    cache.getAll().some(({ state }) => isRefusal(state.error)),
  );

  useEffect(
    () =>
      cache.subscribe((event) => {
        if (event.type !== "updated" || event.action.type !== "error") return;
        if (isRefusal(event.action.error)) setIsRefused(true);
      }),
    [cache],
  );

  return isRefused;
}
