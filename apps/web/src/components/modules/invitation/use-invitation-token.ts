import { useSyncExternalStore } from "react";

/** 32 bytes as base64url. A messenger may have added something behind it. */
const TOKEN = /^#([\w-]{43})(?![\w-])/;

const readToken = () => TOKEN.exec(window.location.hash)?.[1] ?? null;

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);

  return () => window.removeEventListener("hashchange", onChange);
}

/**
 * The token after the # of the link. It is read where it stands and copied
 * nowhere, so a reload or a failure does not lose it.
 *
 * Null when the link is incomplete, undefined while the page is prerendered.
 */
export const useInvitationToken = (): string | null | undefined =>
  useSyncExternalStore(subscribe, readToken, () => undefined);

export function removeTokenFromAddress() {
  window.history.replaceState(null, "", window.location.pathname);
}
