import { UnauthorizedException } from "@nestjs/common";
import type { Prisma, User } from "@prisma/client";

import type { AuthUser } from "@infrastructure/auth";
import { sameAddress } from "./same-address";

/**
 * Every read of the signed-in person's account goes through here, so that no
 * operation can forget to refuse a session that no longer counts. Null when
 * there is no account.
 */
export async function findAccount(
  db: Prisma.TransactionClient,
  user: AuthUser,
): Promise<User | null> {
  const account = await db.user.findUnique({
    where: { firebaseUid: user.firebaseUid },
  });
  if (account && !sessionCounts(user, account)) {
    throw new UnauthorizedException(
      "Your session is no longer valid. Sign in again.",
    );
  }

  return account;
}

/**
 * Somebody else may have registered the address before its owner did. Their
 * token stays valid for up to an hour, and an email change that they started
 * could take the account over later. Without a role there is nothing to protect.
 */
function sessionCounts(
  { email, signedInAt }: AuthUser,
  { role, email: stored, sessionsValidFrom }: User,
): boolean {
  if (!role) return true;
  if (sessionsValidFrom && !(signedInAt && signedInAt >= sessionsValidFrom)) {
    return false;
  }

  return !stored || (email !== undefined && sameAddress(email, stored));
}
