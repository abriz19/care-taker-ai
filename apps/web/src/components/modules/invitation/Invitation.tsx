"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { NOT_SET_UP } from "~/components/modules/auth/credentials";
import { useSession } from "~/components/modules/auth/use-session";
import { LoadingPage } from "~/components/ui/LoadingPage";
import { AccountForms } from "./AccountForms";
import { openPage } from "./open-page";
import { SignedIn } from "./SignedIn";
import {
  removeTokenFromAddress,
  useInvitationToken,
} from "./use-invitation-token";

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-md space-y-6 px-4 py-16">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {children}
    </main>
  );
}

export function Invitation() {
  const token = useInvitationToken();
  const session = useSession();
  const [isAccepted, setIsAccepted] = useState(false);
  const [createdUid, setCreatedUid] = useState<string | null>(null);

  // The forms had the focus, so the card that takes their place gets it.
  const accountRef = useRef<HTMLParagraphElement>(null);
  const hadForms = useRef(false);
  useEffect(() => {
    if (session.status === "signed-in" && hadForms.current) {
      accountRef.current?.focus();
    }
    hadForms.current = session.status === "signed-out";
  }, [session.status]);

  const handleAccepted = () => {
    setIsAccepted(true);
    removeTokenFromAddress();
    openPage("/requests");
  };

  if (isAccepted || token === undefined) return <LoadingPage />;
  if (token === null) {
    return (
      <Page title="This invitation link is incomplete">
        <p>
          The last part of the link is missing. Open the link in the message
          again, or copy all of it into the address bar.
        </p>
        <p>If that does not help, ask your property manager for a new link.</p>
      </Page>
    );
  }

  switch (session.status) {
    case "loading":
      return <LoadingPage />;
    case "unconfigured":
      return (
        <Page title="Your invitation">
          <p>{NOT_SET_UP}</p>
        </Page>
      );
    case "signed-out":
      return (
        <Page title="Your invitation">
          <p>
            Your property manager invites you to report problems in your home on
            this website. You need an account for it.
          </p>
          <AccountForms onCreated={setCreatedUid} />
        </Page>
      );
    case "signed-in":
      return (
        <Page title="Your invitation">
          <SignedIn
            key={session.uid}
            isNewAccount={session.uid === createdUid}
            token={token}
            uid={session.uid}
            email={session.email}
            accountRef={accountRef}
            onAccepted={handleAccepted}
          />
        </Page>
      );
  }
}
