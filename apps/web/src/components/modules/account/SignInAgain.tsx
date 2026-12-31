"use client";

import { useEffect, useRef } from "react";

import { KEEPS_HAPPENING } from "~/components/modules/auth/credentials";
import { SignOutButton } from "~/components/modules/auth/SignOutButton";
import { useIsRefusedSince } from "./use-account";

const TITLE = "Please sign in again";
const REASON = "Your sign-in is no longer valid.";

/** Instead of a page. Signing out leads to the sign-in page. */
export function SignInAgain() {
  const reasonRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    reasonRef.current?.focus();
  }, []);

  return (
    <main className="mx-auto max-w-md space-y-4 px-4 py-16">
      <h1 className="text-2xl font-semibold">{TITLE}</h1>
      <div ref={reasonRef} role="alert" tabIndex={-1} className="space-y-2">
        <p className="text-red-700">{REASON}</p>
        <p>{KEEPS_HAPPENING}</p>
      </div>
      <SignOutButton>Sign in again</SignOutButton>
    </main>
  );
}

/**
 * Above a page that is open already. The page stays, because somebody may have
 * typed something there, and so does the focus.
 */
export function SignInAgainNotice() {
  if (!useIsRefusedSince()) return null;

  return (
    <div className="mx-auto max-w-2xl px-4 pt-6">
      <div className="space-y-3 rounded-lg border-2 border-red-700 bg-white p-4">
        <div role="alert" className="space-y-2">
          <div className="text-red-700">
            <p className="font-semibold">{TITLE}</p>
            <p>{REASON}</p>
          </div>
          <p>{KEEPS_HAPPENING}</p>
          <p>
            Signing in again discards what you entered on this page and have not
            sent, including photos. Copy your text first if you want to keep it.
          </p>
        </div>
        <SignOutButton>Sign in again</SignOutButton>
      </div>
    </div>
  );
}
