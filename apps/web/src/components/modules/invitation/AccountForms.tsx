"use client";

import { useState } from "react";

import { CreateAccountForm } from "~/components/modules/auth/CreateAccountForm";
import { PasswordResetForm } from "~/components/modules/auth/PasswordResetForm";
import { SignInForm } from "~/components/modules/auth/SignInForm";
import { Button } from "~/components/ui/Button";

type Mode = "create" | "sign-in" | "in-use" | "reset";

/** Create an account or sign in. The invitation stays in the address meanwhile. */
export function AccountForms({
  onCreated,
}: {
  onCreated: (uid: string) => void;
}) {
  const [mode, setMode] = useState<Mode>("create");
  const [email, setEmail] = useState("");

  if (mode === "reset") {
    return (
      <>
        <h2 className="text-lg font-semibold">Reset your password</h2>
        <p>
          Once you have set the new password, come back to this page or open the
          invitation link again, and sign in.
        </p>
        <PasswordResetForm
          email={email}
          onEmailChange={setEmail}
          onBack={() => setMode("sign-in")}
        />
      </>
    );
  }

  if (mode === "create") {
    return (
      <>
        <h2 className="text-lg font-semibold">Create an account</h2>
        <CreateAccountForm
          email={email}
          onEmailChange={setEmail}
          onCreated={onCreated}
          onEmailInUse={() => setMode("in-use")}
        />
        <Button onClick={() => setMode("sign-in")}>
          I already have an account
        </Button>
      </>
    );
  }

  return (
    <>
      <h2 className="text-lg font-semibold">Sign in</h2>
      {mode === "in-use" && (
        <p role="alert">
          There already is an account with this email address. Sign in with its
          password. If you have just created it, use the password you chose. If
          you do not know its password, choose “Forgot password”.
        </p>
      )}
      <SignInForm
        email={email}
        onEmailChange={setEmail}
        onForgotPassword={() => setMode("reset")}
      />
      <Button onClick={() => setMode("create")}>Create an account</Button>
    </>
  );
}
