"use client";

import { useActionState, useEffect, useRef } from "react";

import { Button } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import { Field } from "~/components/ui/Field";
import { Input } from "~/components/ui/Input";
import { requestPasswordReset } from "./credentials";

type State = { status: "idle" | "sent" } | { status: "failed"; error: string };

export function PasswordResetForm({
  email,
  onEmailChange,
  onBack,
}: {
  email: string;
  onEmailChange: (email: string) => void;
  onBack: () => void;
}) {
  const [state, submit, isPending] = useActionState(
    async (): Promise<State> => {
      const error = await requestPasswordReset(email);

      return error ? { status: "failed", error } : { status: "sent" };
    },
    { status: "idle" },
  );
  const emailRef = useRef<HTMLInputElement>(null);
  const sentRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (isPending) return;
    if (state.status === "failed") emailRef.current?.focus();
    if (state.status === "sent") sentRef.current?.focus();
  }, [state, isPending]);

  return (
    <Card aria-label="Reset your password">
      {state.status === "sent" ? (
        <p ref={sentRef} role="status" tabIndex={-1}>
          If there is an account for this email address, we have sent a message
          with a link to set a new password. If it does not arrive, check the
          address and your spam folder.
        </p>
      ) : (
        <form action={submit} className="space-y-4">
          <Field
            label="Email address"
            hint="We send you a link to set a new password."
          >
            <Input
              ref={emailRef}
              type="email"
              name="email"
              autoComplete="username"
              autoFocus
              required
              value={email}
              onChange={(event) => onEmailChange(event.target.value)}
            />
          </Field>
          {state.status === "failed" && !isPending && (
            <p role="alert" className="text-sm text-red-700">
              {state.error}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={isPending}>
            {isPending ? "Sending…" : "Send link"}
          </Button>
        </form>
      )}
      <Button
        className="bg-transparent px-0 text-slate-900 underline hover:bg-transparent"
        onClick={onBack}
      >
        Back to sign in
      </Button>
    </Card>
  );
}
