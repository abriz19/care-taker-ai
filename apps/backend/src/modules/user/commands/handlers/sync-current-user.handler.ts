import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import type { User } from "@prisma/client";

import { PrismaService, safeQuery } from "@infrastructure/prisma";
import { SyncCurrentUserCommand } from "../impl/sync-current-user.command";

@CommandHandler(SyncCurrentUserCommand)
export class SyncCurrentUserHandler implements ICommandHandler<SyncCurrentUserCommand> {
  constructor(private readonly prismaService: PrismaService) {}

  execute({ user }: SyncCurrentUserCommand): Promise<User> {
    const email = user.email ?? null;

    return safeQuery(() =>
      this.prismaService.user.upsert({
        where: { firebaseUid: user.firebaseUid },
        create: { firebaseUid: user.firebaseUid, email },
        update: { email },
      }),
    );
  }
}
