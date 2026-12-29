"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

import { isAddressConfirmed } from "~/components/modules/auth/credentials";
import { AcceptInvitation } from "./AcceptInvitation";
import { ConfirmAddress } from "./ConfirmAddress";
import { useConfirmationEmail } from "./use-confirmation-email";

/** Two steps for one account: confirm its email address, then accept. */
export function SignedIn({
  token,
  uid,
  email,
  isNewAccount,
  accountRef,
  onAccepted,
}: {
  token: string;
  uid: string;
  email: string | null;
  /** Created on this page, which sends the first email by itself. */
  isNewAccount: boolean;
  /** The text that names the account, for the focus. */
  accountRef: RefObject<HTMLParagraphElement | null>;
  onAccepted: () => void;
}) {
  const [isConfirmed, setIsConfirmed] = useState(() => isAddressConfirmed(uid));
  // The backend can refuse for another reason than the address. Once is enough
  // to find out, or a person with a confirmed address would go in circles.
  const [wasSentBack, setWasSentBack] = useState(false);
  const sendBack = () => {
    setWasSentBack(true);
    setIsConfirmed(false);
  };
  // Here and not in the step, so that going back to it sends no other email.
  const confirmation = useConfirmationEmail(uid, isNewAccount && !isConfirmed);

  // The step that takes the place of the other one gets the focus.
  const shown = useRef(isConfirmed);
  useEffect(() => {
    if (shown.current === isConfirmed) return;
    shown.current = isConfirmed;
    accountRef.current?.focus();
  }, [isConfirmed, accountRef]);

  return isConfirmed ? (
    <AcceptInvitation
      // Another link starts without the old message.
      key={token}
      token={token}
      uid={uid}
      email={email}
      accountRef={accountRef}
      onAccepted={onAccepted}
      onUnconfirmed={wasSentBack ? null : sendBack}
    />
  ) : (
    <ConfirmAddress
      uid={uid}
      email={email}
      accountRef={accountRef}
      confirmation={confirmation}
      onConfirmed={() => setIsConfirmed(true)}
    />
  );
}
