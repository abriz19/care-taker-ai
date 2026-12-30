"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type RefObject,
} from "react";

import {
  checkAddress,
  type AddressCheck,
} from "~/components/modules/auth/credentials";
import { SignOutButton } from "~/components/modules/auth/SignOutButton";
import { Button } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import type { useConfirmationEmail } from "./use-confirmation-email";

export function ConfirmAddress({
  uid,
  email,
  accountRef,
  confirmation: { delivery, isPausing, send },
  onConfirmed,
}: {
  uid: string;
  email: string | null;
  /** The text that names the account, for the focus. */
  accountRef: RefObject<HTMLParagraphElement | null>;
  confirmation: ReturnType<typeof useConfirmationEmail>;
  onConfirmed: () => void;
}) {
  const [answer, setAnswer] = useState<AddressCheck | "checking" | null>(null);
  const pauseId = useId();

  // Coming back to the tab with a click on the button starts two checks at
  // once. The click waits for the one that runs, so that it gets its answer.
  const running = useRef<Promise<AddressCheck> | null>(null);
  const check = useCallback(() => {
    running.current ??= checkAddress(uid).finally(() => {
      running.current = null;
    });

    return running.current;
  }, [uid]);

  useEffect(() => {
    // Nobody asked, so only a confirmed address changes the page.
    const checkQuietly = async () => {
      if (document.visibilityState !== "visible") return;
      const { status } = await check();
      if (status === "confirmed") onConfirmed();
    };
    const handleReturn = () => void checkQuietly();
    window.addEventListener("focus", handleReturn);
    document.addEventListener("visibilitychange", handleReturn);

    return () => {
      window.removeEventListener("focus", handleReturn);
      document.removeEventListener("visibilitychange", handleReturn);
    };
  }, [check, onConfirmed]);

  const handleCheck = async () => {
    setAnswer("checking");
    const result = await check();
    setAnswer(result);
    if (result.status === "confirmed") onConfirmed();
  };

  const handleSend = () => {
    setAnswer(null);
    void send();
  };

  const isChecking = answer === "checking";
  const isUnconfirmed = !isChecking && answer?.status === "unconfirmed";
  const failure =
    !isChecking && answer?.status === "failed"
      ? answer.message
      : delivery.status === "failed"
        ? delivery.message
        : null;
  const cannotSend = isPausing || delivery.status === "sending";

  return (
    <Card aria-label="Confirm your email address">
      <p ref={accountRef} tabIndex={-1} className="focus:outline-none">
        Your email address <strong className="break-all">{email}</strong> has to
        be confirmed before you can accept the invitation.
      </p>
      {/* Always there, so screen readers announce what appears in them. */}
      <div role="status" className="space-y-2">
        {delivery.status === "sending" && <p>Sending the email…</p>}
        {delivery.status === "sent" && (
          <p>An email with a link is on its way to this address.</p>
        )}
        {isUnconfirmed && (
          <p>
            The address is not confirmed yet. Open the link in the email first,
            then try again.
          </p>
        )}
      </div>
      {failure && (
        <p role="alert" className="text-sm text-red-700">
          {failure}
        </p>
      )}
      {delivery.status === "none" && (
        <p>Choose “Send the email” to get an email with a link.</p>
      )}
      <p>
        Open the link in the email: the page behind it confirms your address.
        Then come back to this tab. Or open the invitation link again, also on
        another device, and sign in there.
      </p>
      <p>
        If you get such an email without asking for it on this page, do not
        click the link.
      </p>
      <p>
        No email? Look in the spam folder, and check that the address above is
        right. If it is wrong, use another account.
      </p>
      {/* The buttons are not disabled while they work: that loses the focus. */}
      <Button
        className="w-full aria-disabled:opacity-50"
        aria-disabled={isChecking}
        onClick={() => void handleCheck()}
      >
        {isChecking ? "Checking…" : "I have confirmed it"}
      </Button>
      <div className="space-y-1">
        <Button
          className="aria-disabled:opacity-50"
          aria-disabled={cannotSend}
          aria-describedby={isPausing ? pauseId : undefined}
          onClick={handleSend}
        >
          {delivery.status === "sent"
            ? "Send the email again"
            : "Send the email"}
        </Button>
        {isPausing && (
          <p id={pauseId} className="text-sm text-slate-600">
            You can send it again one minute after the last one.
          </p>
        )}
      </div>
      <SignOutButton>Use another account</SignOutButton>
      <p className="text-sm text-slate-600">
        The invitation itself is checked after this step. If it has expired by
        then, ask your property manager for a new link. Your account stays.
      </p>
    </Card>
  );
}
