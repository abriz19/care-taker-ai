import { NotFoundException } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import type { User } from "@prisma/client";

import { PrismaService, safeQuery } from "@infrastructure/prisma";
import { findAccount } from "@shared/user";
import { SyncCurrentUserCommand } from "../impl/sync-current-user.command";

@CommandHandler(SyncCurrentUserCommand)
export class SyncCurrentUserHandler implements ICommandHandler<SyncCurrentUserCommand> {
  constructor(private readonly prismaService: PrismaService) {}

  execute({ user }: SyncCurrentUserCommand): Promise<User> {
    const { firebaseUid } = user;
    const email = user.email ?? null;

    return safeQuery(async () => {
      const found = await findAccount(this.prismaService, user);
      if (found && (found.email === email || (found.role && found.email))) {
        return found;
      }

      if (found) {
        // The filter is part of the write: an invitation accepted at this
        // moment has fixed the address, and it stays.
        await this.prismaService.user.updateMany({
          where: { firebaseUid, OR: [{ role: null }, { email: null }] },
          data: { email },
        });
      } else {
        // Two first calls at once create one account.
        await this.prismaService.user.createMany({
          data: { firebaseUid, email },
          skipDuplicates: true,
        });
      }

      const account = await findAccount(this.prismaService, user);
      if (!account) throw new NotFoundException("Account not found.");

      return account;
    });
  }
}
