"use client";

import { useEffect, useRef, useState } from "react";

import { formatDateTime } from "~/components/modules/managed-requests/labels";
import { Button } from "~/components/ui/Button";
import { Field } from "~/components/ui/Field";
import { Input } from "~/components/ui/Input";
import { quietButton } from "./styles";

export function InvitationLink({
  tenantName,
  link,
  expiresAt,
  onDone,
}: {
  tenantName: string;
  link: string;
  expiresAt: string;
  onDone: () => void;
}) {
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const headingRef = useRef<HTMLParagraphElement>(null);
  const linkRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const handleCopy = async () => {
    try {
      // Missing on pages served over http.
      await navigator.clipboard.writeText(link);
      setCopy("copied");
    } catch {
      setCopy("failed");
      linkRef.current?.focus();
      linkRef.current?.select();
    }
  };

  return (
    <section
      aria-label={`Invitation link for ${tenantName}`}
      className="w-full space-y-3 rounded-md border-2 border-slate-900 bg-white p-4"
    >
      <p
        ref={headingRef}
        tabIndex={-1}
        className="break-words font-semibold focus:outline-none"
      >
        Send this link to {tenantName} and to nobody else
      </p>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        <li>
          It can be accepted only with an account for the email address that you
          entered for this tenant.
        </li>
        <li>It works once, until {formatDateTime(expiresAt)}.</li>
        <li>An earlier link for this tenant no longer works.</li>
        <li>
          It is shown only now. If it gets lost, create a new one: that makes
          this one invalid.
        </li>
      </ul>
      <Field label="Invitation link">
        <Input
          ref={linkRef}
          readOnly
          value={link}
          // Neither kept over a reload nor sent to a spelling service.
          autoComplete="off"
          spellCheck={false}
          onFocus={(event) => event.target.select()}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-4">
        <Button onClick={() => void handleCopy()}>Copy link</Button>
        <Button className={quietButton} onClick={onDone}>
          Done
        </Button>
      </div>
      <p role="status" className="text-sm">
        {copy === "copied" && "The link is copied."}
        {copy === "failed" &&
          "Copying did not work. The link is selected: copy it yourself."}
      </p>
    </section>
  );
}
