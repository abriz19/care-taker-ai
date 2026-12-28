import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { toApiError } from "@abriz/shared";
import {
  AddTenantDocument,
  CreateInvitationDocument,
  CreatePropertyDocument,
  CreateUnitDocument,
  EndTenancyDocument,
  ManagedPropertiesDocument,
  UpdatePropertyDocument,
  UpdateTenantDocument,
  UpdateUnitDocument,
} from "@abriz/types";

import { apiClient } from "~/libs/api/client";
import type { Values } from "./fields";

// networkMode "always" everywhere: offline, fail with a message instead of
// waiting without one.

const LIST = ["managed-properties"];

/** Asked for again whenever it is shown: a tenant may have accepted meanwhile. */
export const useManagedProperties = () =>
  useQuery({
    queryKey: LIST,
    queryFn: () => apiClient.request(ManagedPropertiesDocument, {}),
    staleTime: 0,
    networkMode: "always",
  });

/** Pasted text can carry control characters, which the API refuses. */
const clean = (text = "") => text.replace(/[\p{Cc}\p{Surrogate}]/gu, "");

/** Also the invisible ones that come along with a copied number or address. */
const cleanContact = (text?: string) => clean(text).replace(/\p{Cf}/gu, "");

const propertyInput = ({ name, address }: Values) => ({
  name: clean(name),
  address: clean(address),
});

const tenantInput = ({ name, email, phone }: Values) => ({
  name: clean(name),
  email: cleanContact(email),
  phone: cleanContact(phone).trim() || null,
});

export const createProperty = (values: Values) =>
  apiClient.request(CreatePropertyDocument, { input: propertyInput(values) });

export const updateProperty = (id: string, values: Values) =>
  apiClient.request(UpdatePropertyDocument, {
    id,
    input: propertyInput(values),
  });

export const createUnit = (propertyId: string, { label }: Values) =>
  apiClient.request(CreateUnitDocument, { propertyId, label: clean(label) });

export const updateUnit = (id: string, { label }: Values) =>
  apiClient.request(UpdateUnitDocument, { id, label: clean(label) });

export const addTenant = (unitId: string, values: Values) =>
  apiClient.request(AddTenantDocument, { unitId, input: tenantInput(values) });

export const updateTenant = (id: string, values: Values) =>
  apiClient.request(UpdateTenantDocument, { id, input: tenantInput(values) });

export const endTenancy = (tenantId: string) =>
  apiClient.request(EndTenancyDocument, { tenantId });

/**
 * Runs one change at a time. It is pending until the list is loaded again, and
 * only then `onDone` is called.
 */
export function useChange<Input = void>(
  change: (input: Input) => Promise<unknown>,
  onDone: () => void,
) {
  const queryClient = useQueryClient();
  // isPending comes with the next render, too late for a second click.
  const isRunning = useRef(false);
  const { mutate, isPending, error } = useMutation({
    mutationFn: change,
    networkMode: "always",
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: LIST });
      onDone();
    },
    // Without an answer the change may have been stored all the same.
    onError: () => void queryClient.invalidateQueries({ queryKey: LIST }),
    onSettled: () => {
      isRunning.current = false;
    },
  });

  const run = (input: Input) => {
    if (isRunning.current) return;
    isRunning.current = true;
    mutate(input);
  };

  return { run, isPending, error };
}

type InvitationState =
  | { status: "none" | "pending" }
  | { status: "failed"; message: string }
  | { status: "created"; link: string; expiresAt: string };

/**
 * Not a mutation, because TanStack Query keeps the answers of mutations in its
 * cache. The link gives access to a home: it exists only in this state.
 */
export function useInvitation(tenantId: string) {
  const queryClient = useQueryClient();
  const isRunning = useRef(false);
  const [invitation, setInvitation] = useState<InvitationState>({
    status: "none",
  });

  const create = async () => {
    if (isRunning.current) return;
    isRunning.current = true;
    setInvitation({ status: "pending" });

    try {
      const { createInvitation } = await apiClient.request(
        CreateInvitationDocument,
        { tenantId },
      );
      const { token, expiresAt } = createInvitation;
      setInvitation({
        status: "created",
        // After the #, so that no server gets it with the page address.
        link: `${window.location.origin}/invite#${token}`,
        expiresAt,
      });
    } catch (error) {
      const { kind, message } = toApiError(error);
      setInvitation({
        status: "failed",
        message:
          kind === "network"
            ? `${message} A link you sent before may no longer work. Please create a new one.`
            : message,
      });
    }
    isRunning.current = false;
    void queryClient.invalidateQueries({ queryKey: LIST });
  };
  const dismiss = useCallback(() => setInvitation({ status: "none" }), []);

  return { invitation, create, dismiss };
}

/** For a button that something else replaces: it gets the focus back. */
export function useReturnFocus(isReplaced: boolean) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const wasReplaced = useRef(false);

  useEffect(() => {
    if (wasReplaced.current && !isReplaced) buttonRef.current?.focus();
    wasReplaced.current = isReplaced;
  }, [isReplaced]);

  return buttonRef;
}
