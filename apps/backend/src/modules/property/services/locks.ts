import type { Prisma } from "@prisma/client";

/*
 * Everything that decides over a tenant's access locks the tenant record
 * first, and reads it only afterwards. Whoever needs both locks takes the
 * account first, then the tenant record, so that no two calls wait for each
 * other.
 */

export async function lockAccount(
  tx: Prisma.TransactionClient,
  firebaseUid: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM users WHERE firebase_uid = ${firebaseUid} FOR UPDATE`;
}

export async function lockTenant(
  tx: Prisma.TransactionClient,
  tenantId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${tenantId}::uuid FOR UPDATE`;
}
