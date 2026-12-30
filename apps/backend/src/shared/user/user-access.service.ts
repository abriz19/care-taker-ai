import { ForbiddenException, Injectable } from "@nestjs/common";
import type { UserRole } from "@prisma/client";

import type { AuthUser } from "@infrastructure/auth";
import { PrismaService } from "@infrastructure/prisma";
import { findAccount } from "./find-account";

@Injectable()
export class UserAccessService {
  constructor(private readonly prismaService: PrismaService) {}

  /** The id of the signed-in user. The role is read on every call: a token can be older than a change. */
  async requireRole(user: AuthUser, role: UserRole): Promise<string> {
    const found = await findAccount(this.prismaService, user);
    if (found?.role !== role) {
      throw new ForbiddenException("Your account has no access to this.");
    }

    return found.id;
  }
}
