import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import {
  MANAGED_REQUEST_SELECT,
  toManagedRequest,
  type ManagedRequest,
} from "./managed-request";

/** Requests in the properties this person manages now. */
export const managedBy = (id: string, managerId: string) =>
  ({
    id,
    unit: { property: { managerId } },
  }) satisfies Prisma.MaintenanceRequestWhereInput;

@Injectable()
export class ManagedRequestService {
  constructor(private readonly prismaService: PrismaService) {}

  async find(
    managerId: string,
    id: string,
    client: Prisma.TransactionClient = this.prismaService,
  ): Promise<ManagedRequest | null> {
    const row = await client.maintenanceRequest.findFirst({
      where: managedBy(id, managerId),
      select: MANAGED_REQUEST_SELECT,
    });

    return row && toManagedRequest(row);
  }
}
