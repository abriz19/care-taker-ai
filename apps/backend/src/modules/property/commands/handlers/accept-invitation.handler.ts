import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { UserRole, type Prisma, type User } from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import { setRoleIfNone } from "@shared/user";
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

@CommandHandler(AcceptInvitationCommand)
export class AcceptInvitationHandler implements ICommandHandler<AcceptInvitationCommand> {
  constructor(private readonly prismaService: PrismaService) {}

  execute({ user, token }: AcceptInvitationCommand): Promise<User> {
    const tokenHash = hashInvitationToken(token);

    return safeWrite(() =>
      this.prismaService.$transaction(async (tx) => {
        // Two invitations of one unit have different tenant records. The
        // account is what they share when one person accepts both at once.
        await lockAccount(tx, user.firebaseUid);
        const userId = await this.becomeTenant(tx, user.firebaseUid);
        await this.accept(tx, userId, tokenHash);

        return tx.user.findUniqueOrThrow({ where: { id: userId } });
      }),
    );
  }

  /** Undone with the transaction when the invitation is refused. */
  private async becomeTenant(
    tx: Prisma.TransactionClient,
    firebaseUid: string,
  ): Promise<string> {
    const account = await setRoleIfNone(tx, firebaseUid, UserRole.TENANT);
    if (!account) {
      throw new ForbiddenException(
        "Your account is not set up yet. Reload the page and try again.",
      );
    }
    if (account.role !== UserRole.TENANT) {
      throw new ConflictException(
        "This is a property manager account. Use another account to accept the invitation.",
      );
    }

    return account.id;
  }

  private async accept(
    tx: Prisma.TransactionClient,
    userId: string,
    tokenHash: string,
  ): Promise<void> {
    const invitation = await tx.invitation.findUnique({
      where: { tokenHash },
      select: { tenantId: true, tenant: { select: { unitId: true } } },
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
    if (count !== 1) {
      await this.requireAcceptedBefore(tx, userId, tokenHash);
      return;
    }

    const rented = await tx.tenant.findFirst({
      where: { unitId: invitation.tenant.unitId, userId, endedAt: null },
      select: { id: true },
    });
    if (rented) {
      throw new ConflictException("You already have access to this home.");
    }
    await tx.tenant.update({ where: { id: tenantId }, data: { userId } });
  }

  /** A repeat by the same account succeeds while the tenancy lasts. */
  private async requireAcceptedBefore(
    tx: Prisma.TransactionClient,
    userId: string,
    tokenHash: string,
  ): Promise<void> {
    const accepted = await tx.invitation.findFirst({
      where: {
        tokenHash,
        acceptedAt: { not: null },
        tenant: { userId, endedAt: null },
      },
      select: { id: true },
    });
    if (!accepted) throw invalidLink();
  }
}
