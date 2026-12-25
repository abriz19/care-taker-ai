"use client";

import { useState } from "react";

import { LoadingPage } from "~/components/ui/LoadingPage";
import { Redirect } from "~/components/ui/Redirect";
import { PasswordResetForm } from "./PasswordResetForm";
import { SignInForm } from "./SignInForm";
import { useSession } from "./use-session";

export function SignIn() {
  const session = useSession();
  const [email, setEmail] = useState("");
  const [isResetting, setIsResetting] = useState(false);

  if (session.status === "loading") return <LoadingPage />;
  if (session.status === "signed-in") return <Redirect to="/" />;

  return (
    <main className="mx-auto max-w-md space-y-6 px-4 py-16">
      <h1 className="text-2xl font-semibold">
        {isResetting ? "Reset your password" : "Sign in"}
      </h1>
      {session.status === "unconfigured" ? (
        <p>Sign-in is not set up on this website yet.</p>
      ) : isResetting ? (
        <PasswordResetForm
          email={email}
          onEmailChange={setEmail}
          onBack={() => setIsResetting(false)}
        />
      ) : (
        <SignInForm
          email={email}
          onEmailChange={setEmail}
          onForgotPassword={() => setIsResetting(true)}
        />
      )}
    </main>
  );
}
