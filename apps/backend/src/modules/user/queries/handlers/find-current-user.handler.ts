import { NotFoundException } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import type { User } from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import { findAccount } from "@shared/user";
import { FindCurrentUserQuery } from "../impl/find-current-user.query";

@QueryHandler(FindCurrentUserQuery)
export class FindCurrentUserHandler implements IQueryHandler<FindCurrentUserQuery> {
  constructor(private readonly prismaService: PrismaService) {}

  async execute({ user }: FindCurrentUserQuery): Promise<User> {
    const found = await findAccount(this.prismaService, user);
    if (!found) {
      throw new NotFoundException("This account has not been set up yet.");
    }

    return found;
  }
}
