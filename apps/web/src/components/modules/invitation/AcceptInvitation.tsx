"use client";

import { useActionState, useEffect, useRef, type RefObject } from "react";

import { SignOutButton } from "~/components/modules/auth/SignOutButton";
import { Button } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import { acceptInvitation } from "./accept-invitation";

/** Never accepts by itself: on a shared computer somebody else can be signed in. */
export function AcceptInvitation({
  token,
  uid,
  email,
  accountRef,
  onAccepted,
  onUnconfirmed,
}: {
  token: string;
  uid: string;
  email: string | null;
  /** The text that names the account, for the focus. */
  accountRef: RefObject<HTMLParagraphElement | null>;
  onAccepted: () => void;
  /** Null when the address is known to be confirmed: then the answer is shown. */
  onUnconfirmed: (() => void) | null;
}) {
  const [error, accept, isPending] = useActionState(async () => {
    const result = await acceptInvitation(token, uid);
    if (result.status === "accepted") {
      onAccepted();

      return null;
    }
    if (result.status === "unconfirmed" && onUnconfirmed) {
      onUnconfirmed();

      return null;
    }

    return result.message;
  }, null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const account = email ?? "an account without an email address";

  useEffect(() => {
    if (error && !isPending) errorRef.current?.focus();
  }, [error, isPending]);

  return (
    <Card aria-label="Accept the invitation">
      <p ref={accountRef} tabIndex={-1} className="focus:outline-none">
        You are signed in as <strong className="break-all">{account}</strong>.
        One step is left: accept the invitation to link your home to this
        account.
      </p>
      <p>
        If this is not your account, do not accept. Use another account instead.
      </p>
      {error && !isPending && (
        <p
          ref={errorRef}
          role="alert"
          tabIndex={-1}
          className="text-sm text-red-700"
        >
          {error}
        </p>
      )}
      <form action={accept}>
        <Button type="submit" className="w-full break-all" disabled={isPending}>
          {isPending ? "Accepting…" : `Accept as ${account}`}
        </Button>
      </form>
      <SignOutButton disabled={isPending}>Use another account</SignOutButton>
    </Card>
  );
}
