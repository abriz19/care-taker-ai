"use client";

import { useActionState, useEffect, useRef } from "react";

import { Button } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import { Field } from "~/components/ui/Field";
import { Input } from "~/components/ui/Input";
import { signIn } from "./credentials";

export function SignInForm({
  email,
  onEmailChange,
  onForgotPassword,
}: {
  email: string;
  onEmailChange: (email: string) => void;
  onForgotPassword: () => void;
}) {
  const [error, submit, isPending] = useActionState(
    (_previous: string | null, form: FormData) => {
      const password = form.get("password");

      return signIn(email, typeof password === "string" ? password : "");
    },
    null,
  );
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (error && !isPending) passwordRef.current?.focus();
  }, [error, isPending]);

  return (
    <Card aria-label="Sign in">
      <form action={submit} className="space-y-4">
        <Field label="Email address">
          <Input
            type="email"
            name="email"
            autoComplete="username"
            autoFocus
            required
            value={email}
            onChange={(event) => onEmailChange(event.target.value)}
          />
        </Field>
        <Field label="Password">
          <Input
            ref={passwordRef}
            type="password"
            name="password"
            autoComplete="current-password"
            required
          />
        </Field>
        {/* Hidden while pending, so a repeated error is announced again. */}
        {error && !isPending && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={isPending}>
          {isPending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <Button
        className="bg-transparent px-0 text-slate-900 underline hover:bg-transparent"
        onClick={onForgotPassword}
      >
        Forgot password
      </Button>
    </Card>
  );
}
