import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { RequestStatus, UserRole, type Prisma } from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import { UserAccessService } from "@shared/user";
import {
  MANAGED_SUMMARY_SELECT,
  toManagedSummary,
  type ManagedRequestPage,
} from "../../services/managed-request";
import { FindManagedRequestsQuery } from "../impl/find-managed-requests.query";

const PAGE_SIZE = 25;

/** What a person can decide now, because the AI or the tenant left it open. */
const NEEDS_REVIEW: Prisma.MaintenanceRequestWhereInput = {
  OR: [
    { reviewReason: { not: null } },
    { status: RequestStatus.NEEDS_INFORMATION },
  ],
};

@QueryHandler(FindManagedRequestsQuery)
export class FindManagedRequestsHandler implements IQueryHandler<FindManagedRequestsQuery> {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly userAccess: UserAccessService,
  ) {}

  async execute({
    user,
    payload: { filter, page },
  }: FindManagedRequestsQuery): Promise<ManagedRequestPage> {
    const managerId = await this.userAccess.requireRole(
      user,
      UserRole.PROPERTY_MANAGER,
    );
    const where: Prisma.MaintenanceRequestWhereInput = {
      unit: { property: { managerId } },
      // An explicit null means "no filter", not "is empty".
      status: filter?.status ?? undefined,
      urgency: filter?.urgency ?? undefined,
      ...(filter?.needsReview === true && NEEDS_REVIEW),
      ...(filter?.needsReview === false && { NOT: NEEDS_REVIEW }),
    };
    const [rows, totalCount] = await Promise.all([
      this.prismaService.maintenanceRequest.findMany({
        where,
        select: MANAGED_SUMMARY_SELECT,
        // Emergencies first: both enums are declared in sort order.
        orderBy: [
          { status: "asc" },
          { urgency: { sort: "asc", nulls: "last" } },
          { createdAt: "desc" },
          { id: "asc" },
        ],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.prismaService.maintenanceRequest.count({ where }),
    ]);

    return { items: rows.map(toManagedSummary), totalCount };
  }
}
