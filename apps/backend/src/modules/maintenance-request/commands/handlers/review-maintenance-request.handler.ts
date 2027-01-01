import {
  ConflictException,
  HttpException,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import {
  ActivityType,
  RequestStatus,
  ScheduledTaskType,
  Urgency,
  UserRole,
  type Prisma,
} from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import { UserAccessService } from "@shared/user";
import { assertTransition, reviewPermission } from "../../domain";
import type { ManagedRequest } from "../../services/managed-request";
import {
  managedBy,
  ManagedRequestService,
} from "../../services/managed-request.service";
import { after, lockRequest } from "../../services/request-row";
import { describeError, withoutTenantText } from "../../services/write-errors";
import {
  ReviewMaintenanceRequestCommand,
  type ReviewMaintenanceRequestPayload,
} from "../impl/review-maintenance-request.command";

const EMAIL_ACTIVITIES: ActivityType[] = [
  ActivityType.EMERGENCY_EMAIL_SENT,
  ActivityType.EMERGENCY_EMAIL_FAILED,
];

@CommandHandler(ReviewMaintenanceRequestCommand)
export class ReviewMaintenanceRequestHandler implements ICommandHandler<ReviewMaintenanceRequestCommand> {
  private readonly logger = new Logger(ReviewMaintenanceRequestHandler.name);

  constructor(
    private readonly prismaService: PrismaService,
    private readonly userAccess: UserAccessService,
    private readonly managedRequests: ManagedRequestService,
  ) {}

  async execute({
    user,
    payload,
  }: ReviewMaintenanceRequestCommand): Promise<ManagedRequest> {
    try {
      const managerId = await this.userAccess.requireRole(
        user,
        UserRole.PROPERTY_MANAGER,
      );

      return await this.prismaService.$transaction(async (tx) => {
        await this.review(tx, managerId, payload);
        const stored = await this.managedRequests.find(
          managerId,
          payload.requestId,
          tx,
        );
        if (!stored) throw new NotFoundException("Request not found.");

        return stored;
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;

      this.logger.error({
        message: "Could not store the review of a request",
        requestId: payload.requestId,
        ...describeError(error),
      });
      throw withoutTenantText(error);
    }
  }

  private async review(
    tx: Prisma.TransactionClient,
    managerId: string,
    {
      requestId,
      category,
      urgency,
      seenUpdatedAt,
    }: ReviewMaintenanceRequestPayload,
  ): Promise<void> {
    await lockRequest(tx, requestId);
    const request = await tx.maintenanceRequest.findFirst({
      where: managedBy(requestId, managerId),
      select: {
        status: true,
        updatedAt: true,
        reviewReason: true,
        safetyRules: true,
        // An email that went out since the decision does not make its repeat a conflict.
        activities: {
          where: { type: { notIn: EMAIL_ACTIVITIES } },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });
    if (!request) throw new NotFoundException("Request not found.");

    const note = `${category}, ${urgency}`;
    const [latest] = request.activities;
    // A double click, or a repeat after a lost answer.
    if (
      latest?.type === ActivityType.MANAGER_REVIEWED &&
      latest.actorUserId === managerId &&
      latest.note === note
    ) {
      return;
    }

    // Nobody lowers an emergency they have not seen.
    if (seenUpdatedAt.getTime() !== request.updatedAt.getTime()) {
      throw new ConflictException(
        "This request has changed since the page was loaded.",
      );
    }

    const { reviewable, urgencies } = reviewPermission(request);
    if (!urgencies.includes(urgency)) {
      throw new ConflictException(
        reviewable
          ? "A safety rule raised this emergency, so its urgency stays EMERGENCY."
          : "This request cannot be reviewed now.",
      );
    }
    const status =
      urgency === Urgency.EMERGENCY
        ? RequestStatus.EMERGENCY
        : RequestStatus.READY_FOR_DISPATCH;
    const isChanged = status !== request.status;
    if (isChanged) assertTransition(request.status, status);

    const updatedAt = after(request.updatedAt);
    await tx.maintenanceRequest.update({
      where: { id: requestId },
      data: {
        status,
        urgency,
        category,
        reviewReason: null,
        updatedAt,
        // A running or hourly attempt must not overwrite the decision. An email
        // does not, and its worker checks itself whether it is still needed.
        tasks: {
          updateMany: {
            where: {
              type: ScheduledTaskType.TRIAGE_REQUEST,
              completedAt: null,
            },
            data: { completedAt: updatedAt, lockedUntil: null },
          },
        },
        activities: {
          create: {
            type: ActivityType.MANAGER_REVIEWED,
            actorUserId: managerId,
            createdAt: updatedAt,
            ...(isChanged && { fromStatus: request.status, toStatus: status }),
            note,
          },
        },
      },
    });
  }
}
