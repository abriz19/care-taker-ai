import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { UserRole, type Prisma, type User } from "@prisma/client";

import type { AuthUser } from "@infrastructure/auth";
import { PrismaService } from "@infrastructure/prisma";
import { findAccount, sameAddress } from "@shared/user";
import { hashInvitationToken } from "../../services/invitation-token";
import { lockAccount, lockTenant } from "../../services/locks";
import { OPEN_INVITATION } from "../../services/managed-property";
import { safeWrite } from "../../services/safe-write";
import { AcceptInvitationCommand } from "../impl/accept-invitation.command";

/** One answer for every link that gives no access, so nobody learns why. */
const invalidLink = () =>
  new NotFoundException(
    "This invitation link is no longer valid. Ask your property manager for a new one.",
  );

/** An account that lost its role keeps its time, which must never go back. */
const laterOf = (stored: Date | null, signedInAt: Date) =>
  stored && stored > signedInAt ? stored : signedInAt;

@CommandHandler(AcceptInvitationCommand)
export class AcceptInvitationHandler implements ICommandHandler<AcceptInvitationCommand> {
  constructor(private readonly prismaService: PrismaService) {}

  /**
   * What does not depend on the link is checked first, and the address of the
   * tenant record only for a link that works. So nobody can use the answers to
   * find out whether a link exists.
   */
  execute({ user, token }: AcceptInvitationCommand): Promise<User> {
    const tokenHash = hashInvitationToken(token);

    return safeWrite(() =>
      this.prismaService.$transaction(async (tx) => {
        // Two invitations of one unit have different tenant records. The
        // account is what they share when one person accepts both at once.
        await lockAccount(tx, user.firebaseUid);
        const account = await this.requireTenantOrNew(tx, user);
        if (await this.acceptedBefore(tx, account.id, tokenHash)) {
          return account;
        }

        const { email, signedInAt } = this.requireConfirmed(user);
        await this.accept(tx, account.id, email, tokenHash);

        return tx.user.update({
          where: { id: account.id },
          data: {
            role: UserRole.TENANT,
            email,
            // Shuts out whoever signed in to this account before its owner.
            sessionsValidFrom: laterOf(account.sessionsValidFrom, signedInAt),
          },
        });
      }),
    );
  }

  private async requireTenantOrNew(
    tx: Prisma.TransactionClient,
    user: AuthUser,
  ): Promise<User> {
    const account = await findAccount(tx, user);
    if (!account) {
      throw new ForbiddenException(
        "Your account is not set up yet. Reload the page and try again.",
      );
    }
    if (account.role && account.role !== UserRole.TENANT) {
      throw new ConflictException(
        "This is a property manager account. Use another account to accept the invitation.",
      );
    }

    return account;
  }

  /** A repeat by the same account succeeds while the tenancy lasts. */
  private async acceptedBefore(
    tx: Prisma.TransactionClient,
    userId: string,
    tokenHash: string,
  ): Promise<boolean> {
    const accepted = await tx.invitation.findFirst({
      where: {
        tokenHash,
        acceptedAt: { not: null },
        tenant: { userId, endedAt: null },
      },
      select: { id: true },
    });

    return accepted !== null;
  }

  private requireConfirmed({ email, emailVerified, signedInAt }: AuthUser): {
    email: string;
    signedInAt: Date;
  } {
    if (!email || !emailVerified) {
      throw new ForbiddenException("Confirm your email address first.");
    }
    if (!signedInAt) {
      throw new UnauthorizedException(
        "Your session is no longer valid. Sign in again.",
      );
    }

    return { email, signedInAt };
  }

  private async accept(
    tx: Prisma.TransactionClient,
    userId: string,
    email: string,
    tokenHash: string,
  ): Promise<void> {
    const invitation = await tx.invitation.findUnique({
      where: { tokenHash },
      select: { tenantId: true },
    });
    if (!invitation) throw invalidLink();
    const { tenantId } = invitation;

    await lockTenant(tx, tenantId);
    // Read after the lock: waiting for it takes time.
    const now = new Date();
    const { count } = await tx.invitation.updateMany({
      where: {
        tokenHash,
        ...OPEN_INVITATION,
        expiresAt: { gt: now },
        tenant: { userId: null, endedAt: null },
      },
      data: { acceptedAt: now },
    });
    if (count !== 1) throw invalidLink();

    // Also after the lock: the manager may just have corrected the address.
    const tenant = await tx.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { email: true, unitId: true },
    });
    if (!sameAddress(tenant.email, email)) {
      throw new ConflictException(
        "This invitation was made for another email address. Sign in with that one, or ask your property manager to correct it.",
      );
    }
    const rented = await tx.tenant.findFirst({
      where: { unitId: tenant.unitId, userId, endedAt: null },
      select: { id: true },
    });
    if (rented) {
      throw new ConflictException("You already have access to this home.");
    }
    await tx.tenant.update({ where: { id: tenantId }, data: { userId } });
  }
}
