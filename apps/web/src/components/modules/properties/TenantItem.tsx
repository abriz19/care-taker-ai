"use client";

import { useEffect, useRef, useState } from "react";

import { toApiError } from "@abriz/shared";
import type { ManagedTenantFieldsFragment } from "@abriz/types";

import { formatDateTime } from "~/components/modules/managed-requests/labels";
import { Button } from "~/components/ui/Button";
import { DetailsEditor } from "./DetailsEditor";
import { Failure } from "./Failure";
import { TENANT_FIELDS } from "./fields";
import { InvitationLink } from "./InvitationLink";
import { quietButton } from "./styles";
import {
  endTenancy,
  updateTenant,
  useChange,
  useInvitation,
  useReturnFocus,
} from "./use-properties";

type Tenant = ManagedTenantFieldsFragment;

function accessText({ access, invitationExpiresAt }: Tenant): string {
  const until = invitationExpiresAt ? formatDateTime(invitationExpiresAt) : "";

  switch (access) {
    case "NOT_INVITED":
      return "Not invited yet";
    case "INVITED":
      return `Invited, the link works until ${until}`;
    case "INVITATION_EXPIRED":
      return `Invitation expired on ${until}`;
    case "ACTIVE":
      return "Active, can send requests";
    case "ENDED":
      return "Moved out, no access";
  }
}

function TenantDetails({ tenant }: { tenant: Tenant }) {
  return (
    <div>
      <p className="break-words font-medium">{tenant.name}</p>
      <p className="break-all text-sm">{tenant.email}</p>
      {tenant.phone && <p className="text-sm">{tenant.phone}</p>}
      <p className="text-sm text-slate-600">{accessText(tenant)}</p>
    </div>
  );
}

function EndTenancy({
  tenant: { id, name, access },
  onEnded,
  onCancel,
}: {
  tenant: Tenant;
  onEnded: () => void;
  onCancel: () => void;
}) {
  const { run, isPending, error } = useChange(() => endTenancy(id), onEnded);
  const questionRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    questionRef.current?.focus();
  }, []);

  return (
    <div
      role="group"
      aria-label={`End the tenancy of ${name}`}
      className="w-full space-y-3 rounded-md border-2 border-red-700 bg-white p-4"
    >
      <p
        ref={questionRef}
        tabIndex={-1}
        className="break-words font-semibold focus:outline-none"
      >
        End the tenancy of {name}?
      </p>
      <p className="text-sm">
        {access === "ACTIVE"
          ? "The tenant’s access to this home stops at once."
          : "An invitation link of this tenant stops working at once."}{" "}
        The requests sent so far stay in your list. This cannot be undone: to
        give access again, add the tenant again.
      </p>
      {error && !isPending && <Failure>{toApiError(error).message}</Failure>}
      <div className="flex flex-wrap items-center gap-4">
        <Button
          className="bg-red-700 hover:bg-red-800"
          disabled={isPending}
          onClick={() => run()}
        >
          {isPending ? "Ending…" : "End tenancy now"}
        </Button>
        <Button className={quietButton} disabled={isPending} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function CurrentTenant({
  tenant,
  onEnded,
}: {
  tenant: Tenant;
  onEnded: () => void;
}) {
  const { id, name, email, phone, access } = tenant;
  const [isEnding, setIsEnding] = useState(false);
  const { invitation, create, dismiss } = useInvitation(id);
  const canInvite = access !== "ACTIVE";
  const inviteLabel =
    access === "NOT_INVITED"
      ? "Create invitation link"
      : "Create a new invitation link";
  const isLinkShown = canInvite && invitation.status === "created";
  const inviteRef = useReturnFocus(isLinkShown);
  const endRef = useReturnFocus(isEnding);

  return (
    <>
      <TenantDetails tenant={tenant} />
      {isLinkShown && (
        <InvitationLink
          tenantName={name}
          link={invitation.link}
          expiresAt={invitation.expiresAt}
          onDone={dismiss}
        />
      )}
      {invitation.status === "failed" && (
        <Failure>{invitation.message}</Failure>
      )}
      {access === "INVITED" && !isLinkShown && (
        <p className="text-sm">
          A new link makes the one you sent before invalid.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {canInvite && !isLinkShown && (
          <Button
            ref={inviteRef}
            aria-label={`${inviteLabel} for ${name}`}
            disabled={invitation.status === "pending"}
            onClick={() => void create()}
          >
            {inviteLabel}
          </Button>
        )}
        <DetailsEditor
          label="Edit"
          title={`Edit ${name}`}
          className={quietButton}
          fields={TENANT_FIELDS}
          values={{ name, email, phone: phone ?? "" }}
          save={(values) => updateTenant(id, values)}
        />
        {isEnding ? (
          <EndTenancy
            tenant={tenant}
            onEnded={onEnded}
            onCancel={() => setIsEnding(false)}
          />
        ) : (
          <Button
            ref={endRef}
            className={quietButton}
            aria-label={`End tenancy of ${name}`}
            onClick={() => setIsEnding(true)}
          >
            End tenancy
          </Button>
        )}
      </div>
    </>
  );
}

export function TenantItem({
  tenant,
  onEnded,
}: {
  tenant: Tenant;
  onEnded: () => void;
}) {
  // Known here also when the list could not be loaded again.
  const [hasEnded, setHasEnded] = useState(false);
  const handleEnded = () => {
    setHasEnded(true);
    onEnded();
  };

  return (
    <li className="space-y-2 border-t border-slate-200 pt-3">
      {tenant.access === "ENDED" || hasEnded ? (
        <TenantDetails tenant={{ ...tenant, access: "ENDED" }} />
      ) : (
        <CurrentTenant tenant={tenant} onEnded={handleEnded} />
      )}
    </li>
  );
}
