import type { Prisma } from "@prisma/client";

export interface UnitView {
  id: string;
  label: string;
  propertyName: string;
  propertyAddress: string;
}

export const UNIT_SELECT = {
  id: true,
  label: true,
  property: { select: { name: true, address: true } },
} satisfies Prisma.UnitSelect;

export const toUnitView = ({
  id,
  label,
  property,
}: Prisma.UnitGetPayload<{ select: typeof UNIT_SELECT }>): UnitView => ({
  id,
  label,
  propertyName: property.name,
  propertyAddress: property.address,
});

/** Units the person rents now. An ended tenancy gives no access. */
export const rentedBy = (userId: string) =>
  ({
    tenants: { some: { userId, endedAt: null } },
  }) satisfies Prisma.UnitWhereInput;
