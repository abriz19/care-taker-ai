import { NotFoundException } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import type { User } from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import { FindCurrentUserQuery } from "../impl/find-current-user.query";

@QueryHandler(FindCurrentUserQuery)
export class FindCurrentUserHandler implements IQueryHandler<FindCurrentUserQuery> {
  constructor(private readonly prismaService: PrismaService) {}

  async execute({ user }: FindCurrentUserQuery): Promise<User> {
    const found = await this.prismaService.user.findUnique({
      where: { firebaseUid: user.firebaseUid },
    });
    if (!found) {
      throw new NotFoundException("This account has not been set up yet.");
    }

    return found;
  }
}
