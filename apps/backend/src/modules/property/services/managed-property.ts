import type { Prisma } from "@prisma/client";

export enum TenantAccess {
  NOT_INVITED = "NOT_INVITED",
  INVITED = "INVITED",
  INVITATION_EXPIRED = "INVITATION_EXPIRED",
  ACTIVE = "ACTIVE",
  ENDED = "ENDED",
}

/** Neither used nor replaced. It can have expired. */
export const OPEN_INVITATION = {
  acceptedAt: null,
  revokedAt: null,
} satisfies Prisma.InvitationWhereInput;

export const TENANT_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  userId: true,
  endedAt: true,
  invitations: {
    where: OPEN_INVITATION,
    select: { expiresAt: true },
    orderBy: { expiresAt: "desc" },
    take: 1,
  },
} satisfies Prisma.TenantSelect;

export const UNIT_SELECT = {
  id: true,
  label: true,
  tenants: {
    select: TENANT_SELECT,
    // Those who moved out last.
    orderBy: [
      { endedAt: { sort: "desc", nulls: "first" } },
      { name: "asc" },
      { id: "asc" },
    ],
  },
} satisfies Prisma.UnitSelect;

export const PROPERTY_SELECT = {
  id: true,
  name: true,
  address: true,
  units: { select: UNIT_SELECT, orderBy: [{ label: "asc" }, { id: "asc" }] },
} satisfies Prisma.PropertySelect;

type TenantRow = Prisma.TenantGetPayload<{ select: typeof TENANT_SELECT }>;
type UnitRow = Prisma.UnitGetPayload<{ select: typeof UNIT_SELECT }>;
type PropertyRow = Prisma.PropertyGetPayload<{
  select: typeof PROPERTY_SELECT;
}>;

export type ManagedTenant = Pick<
  TenantRow,
  "id" | "name" | "email" | "phone"
> & {
  access: TenantAccess;
  /** Of the open invitation, also when it has expired. */
  invitationExpiresAt: Date | null;
};
export type ManagedUnit = Omit<UnitRow, "tenants"> & {
  tenants: ManagedTenant[];
};
export type ManagedProperty = Omit<PropertyRow, "units"> & {
  units: ManagedUnit[];
};

function accessOf(
  { userId, endedAt }: TenantRow,
  invitationExpiresAt: Date | null,
): TenantAccess {
  if (endedAt) return TenantAccess.ENDED;
  if (userId) return TenantAccess.ACTIVE;
  if (!invitationExpiresAt) return TenantAccess.NOT_INVITED;

  return invitationExpiresAt > new Date()
    ? TenantAccess.INVITED
    : TenantAccess.INVITATION_EXPIRED;
}

export function toManagedTenant(tenant: TenantRow): ManagedTenant {
  const { id, name, email, phone, invitations } = tenant;
  const invitationExpiresAt = invitations[0]?.expiresAt ?? null;

  return {
    id,
    name,
    email,
    phone,
    access: accessOf(tenant, invitationExpiresAt),
    invitationExpiresAt,
  };
}

export const toManagedUnit = ({ tenants, ...unit }: UnitRow): ManagedUnit => ({
  ...unit,
  tenants: tenants.map(toManagedTenant),
});

export const toManagedProperty = ({
  units,
  ...property
}: PropertyRow): ManagedProperty => ({
  ...property,
  units: units.map(toManagedUnit),
});
