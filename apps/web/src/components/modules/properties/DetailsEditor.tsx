"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

import { toApiError } from "@abriz/shared";

import { Button } from "~/components/ui/Button";
import { Field } from "~/components/ui/Field";
import { Input } from "~/components/ui/Input";
import { Failure } from "./Failure";
import { toProblems, type TextField, type Values } from "./fields";
import { quietButton } from "./styles";
import { useChange, useReturnFocus } from "./use-properties";

interface Details {
  /** Names the form, e.g. "Edit Flat 1". */
  title: string;
  fields: TextField[];
  values?: Values;
  save: (values: Values) => Promise<unknown>;
}

function explain(error: Error, fields: TextField[]) {
  const { kind, fieldErrors, message } = toApiError(error);
  const problems = toProblems(fields, fieldErrors);
  if (Object.keys(problems).length > 0) return { problems };

  // What the backend refuses about a single field belongs to that field.
  const [only, ...others] = fields;
  if (kind === "request" && only && others.length === 0) {
    return { problems: { [only.name]: message } };
  }

  return {
    problems: {},
    message:
      kind === "network"
        ? `${message} We could not confirm that this was saved. Check the list before you try again.`
        : message,
  };
}

function DetailsForm({
  title,
  fields,
  values = {},
  save,
  onClose,
}: Details & { onClose: () => void }) {
  const formRef = useRef<HTMLFormElement>(null);
  const { run, isPending, error } = useChange(save, onClose);
  const { problems, message }: { problems: Values; message?: string } =
    error && !isPending ? explain(error, fields) : { problems: {} };

  // Every failed attempt has a new error, also with the same words.
  useEffect(() => {
    if (!error) return;
    formRef.current
      ?.querySelector<HTMLElement>('[aria-invalid="true"]')
      ?.focus();
  }, [error]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    run(
      Object.fromEntries(
        fields.map(({ name }) => {
          const value = form.get(name);

          return [name, typeof value === "string" ? value : ""];
        }),
      ),
    );
  };

  return (
    <form
      ref={formRef}
      noValidate
      aria-label={title}
      onSubmit={handleSubmit}
      className="w-full space-y-4 rounded-md border border-slate-300 bg-slate-50 p-4"
    >
      <p className="break-words font-medium">{title}</p>
      {fields.map(({ name, label, type = "text", hint }, index) => (
        <Field key={name} label={label} hint={hint} error={problems[name]}>
          <Input
            type={type}
            name={name}
            // The browser would offer the manager's own details.
            autoComplete="off"
            autoFocus={index === 0}
            defaultValue={values[name]}
          />
        </Field>
      ))}
      {message && <Failure>{message}</Failure>}
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={isPending}>
          {isPending ? "Saving…" : "Save"}
        </Button>
        <Button className={quietButton} disabled={isPending} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** A button that opens a form in its place. */
export function DetailsEditor({
  label,
  className,
  ...details
}: Details & {
  /** On the button. The title is its name for screen readers. */
  label: string;
  className?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const buttonRef = useReturnFocus(isOpen);

  return isOpen ? (
    <DetailsForm {...details} onClose={() => setIsOpen(false)} />
  ) : (
    <Button
      ref={buttonRef}
      aria-label={details.title}
      className={className}
      onClick={() => setIsOpen(true)}
    >
      {label}
    </Button>
  );
}
