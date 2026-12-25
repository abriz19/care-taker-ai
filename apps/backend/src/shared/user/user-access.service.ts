import { ForbiddenException, Injectable } from "@nestjs/common";
import type { UserRole } from "@prisma/client";

import type { AuthUser } from "@infrastructure/auth";
import { PrismaService } from "@infrastructure/prisma";

@Injectable()
export class UserAccessService {
  constructor(private readonly prismaService: PrismaService) {}

  /** The id of the signed-in user. The role is read on every call: a token can be older than a change. */
  async requireRole(user: AuthUser, role: UserRole): Promise<string> {
    const found = await this.prismaService.user.findUnique({
      where: { firebaseUid: user.firebaseUid },
      select: { id: true, role: true },
    });
    if (found?.role !== role) {
      throw new ForbiddenException("Your account has no access to this.");
    }

    return found.id;
  }
}
