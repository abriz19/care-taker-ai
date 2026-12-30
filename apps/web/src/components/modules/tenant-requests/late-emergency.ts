import { useEffect, useLayoutEffect, useRef } from "react";

import type { TenantRequestFieldsFragment } from "@abriz/types";

import { getFirebaseAuth } from "~/libs/firebase";

/** Shows the emergency on this screen. False when leaving it would lose nothing. */
type Take = (request: TenantRequestFieldsFragment) => boolean;

// Only a way to reach the mounted screen, and only for the person it was
// mounted for: on a shared computer nobody may get another one's emergency.
let onScreen: { uid: string | undefined; take: Take } | undefined;

const currentUid = () => getFirebaseAuth()?.currentUser?.uid;

/**
 * For a screen that holds typed text or guidance: an emergency that answers for
 * a page the tenant has left is shown on it, and does not navigate away from it.
 */
export function useTakesLateEmergencies(take: Take) {
  const latest = useRef(take);
  useLayoutEffect(() => {
    latest.current = take;
  });
  useEffect(() => {
    const own = {
      uid: currentUid(),
      take: (request: TenantRequestFieldsFragment) => latest.current(request),
    };
    onScreen = own;

    return () => {
      if (onScreen === own) onScreen = undefined;
    };
  }, []);
}

export const showOnScreen: Take = (request) => {
  if (onScreen && onScreen.uid !== currentUid()) onScreen = undefined;

  return onScreen?.take(request) ?? false;
};
