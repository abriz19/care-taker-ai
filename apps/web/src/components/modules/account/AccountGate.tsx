"use client";

import type { ReactNode } from "react";

import type { UserRole } from "@abriz/types";

import { SignOutButton } from "~/components/modules/auth/SignOutButton";
import { Button } from "~/components/ui/Button";
import { LoadingPage } from "~/components/ui/LoadingPage";
import { Redirect } from "~/components/ui/Redirect";
import { NotLinked } from "./NotLinked";
import { SignInAgain, SignInAgainNotice } from "./SignInAgain";
import { useAccount } from "./use-account";

const AREAS: Record<UserRole, string> = {
  TENANT: "/requests",
  PROPERTY_MANAGER: "/manage",
};

/**
 * Shows the children, below a header with the sign-out button, to one role and
 * sends everybody else where they belong.
 * Without `role` nobody stays: the start page uses it to send people on.
 *
 * This is for orientation only. The backend decides who may see which data.
 */
export function AccountGate({
  role,
  children,
}: {
  role?: UserRole;
  children?: ReactNode;
}) {
  const account = useAccount();

  switch (account.status) {
    case "loading":
      return <LoadingPage />;
    case "unconfigured":
    case "signed-out":
      return <Redirect to="/sign-in" />;
    case "refused":
      return <SignInAgain />;
    case "failed":
      return (
        <main className="mx-auto max-w-md space-y-4 px-4 py-16">
          <h1 className="text-2xl font-semibold">
            Your account could not be loaded
          </h1>
          <p role="alert" className="text-red-700">
            {account.message}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={account.retry}>Try again</Button>
            <SignOutButton />
          </div>
        </main>
      );
    case "not-linked":
      return <NotLinked email={account.email} />;
    case "linked":
      return account.role === role ? (
        <>
          <header className="flex items-center justify-end gap-2 border-b border-slate-200 bg-white px-4 py-2">
            <SignOutButton />
          </header>
          <SignInAgainNotice key={account.id} />
          {children}
        </>
      ) : (
        <Redirect to={AREAS[account.role]} />
      );
  }
}
