import type { Prisma, UserRole } from "@prisma/client";

/**
 * Sets the role only where none is set, then returns what the account has.
 * Null when there is no account.
 */
export async function setRoleIfNone(
  db: Prisma.TransactionClient,
  firebaseUid: string,
  role: UserRole,
): Promise<{ id: string; role: UserRole | null; changed: boolean } | null> {
  // Filtering by role makes check and write one statement: no role is overwritten.
  const { count } = await db.user.updateMany({
    where: { firebaseUid, role: null },
    data: { role },
  });
  const user = await db.user.findUnique({
    where: { firebaseUid },
    select: { id: true, role: true },
  });

  return user && { ...user, changed: count === 1 };
}
