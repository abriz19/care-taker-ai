import { Prisma } from "@prisma/client";

/**
 * First in every transaction that changes a request: the worker and people write
 * the same rows. With a tenant, only a row of theirs is locked.
 */
export async function lockRequest(
  tx: Prisma.TransactionClient,
  requestId: string,
  tenantUserId?: string,
): Promise<void> {
  await tx.$queryRaw`
    SELECT id FROM maintenance_requests
    WHERE id = ${requestId}::uuid ${
      tenantUserId
        ? Prisma.sql`AND tenant_user_id = ${tenantUserId}::uuid`
        : Prisma.empty
    }
    FOR UPDATE`;
}

/** Clients notice a change by a later updatedAt, also when two servers' clocks differ. */
export const after = (previous: Date): Date =>
  new Date(Math.max(Date.now(), previous.getTime() + 1));
