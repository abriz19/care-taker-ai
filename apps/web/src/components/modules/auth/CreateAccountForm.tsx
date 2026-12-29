"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import { Button } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import { Checkbox } from "~/components/ui/Checkbox";
import { Field } from "~/components/ui/Field";
import { Input } from "~/components/ui/Input";
import { createAccount, type AccountCreation } from "./credentials";

export function CreateAccountForm({
  email,
  onEmailChange,
  onCreated,
  onEmailInUse,
}: {
  email: string;
  onEmailChange: (email: string) => void;
  /** Called also when the page has already replaced this form. */
  onCreated: (uid: string) => void;
  onEmailInUse: () => void;
}) {
  const [result, submit, isPending] = useActionState(
    async (_previous: AccountCreation | null, form: FormData) => {
      const password = form.get("password");
      const creation = await createAccount(
        email,
        typeof password === "string" ? password : "",
      );
      // React now resets the form, which unticks the box as well.
      setIsPasswordShown(false);
      if (creation.status === "created") onCreated(creation.uid);
      if (creation.status === "in-use") onEmailInUse();

      return creation;
    },
    null,
  );
  const [isPasswordShown, setIsPasswordShown] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const failure = result?.status === "failed" && !isPending ? result : null;
  const errorOf = (field: "email" | "password") =>
    failure?.field === field ? (
      <span role="alert">{failure.message}</span>
    ) : undefined;

  useEffect(() => {
    if (!failure) return;
    (failure.field === "email" ? emailRef : passwordRef).current?.focus();
  }, [failure]);

  return (
    <Card aria-label="Create an account">
      <form action={submit} className="space-y-4">
        <Field label="Email address" error={errorOf("email")}>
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
        <Field
          label="Password"
          hint="At least 6 characters. A longer one is safer."
          error={errorOf("password")}
        >
          <Input
            ref={passwordRef}
            type={isPasswordShown ? "text" : "password"}
            name="password"
            autoComplete="new-password"
            // A shown password must not go to a spelling service.
            spellCheck={false}
            autoCapitalize="none"
            required
          />
        </Field>
        <Field label="Show password">
          <Checkbox
            checked={isPasswordShown}
            onChange={(event) => setIsPasswordShown(event.target.checked)}
          />
        </Field>
        <Button type="submit" className="w-full" disabled={isPending}>
          {isPending ? "Creating the account…" : "Create account"}
        </Button>
      </form>
    </Card>
  );
}
