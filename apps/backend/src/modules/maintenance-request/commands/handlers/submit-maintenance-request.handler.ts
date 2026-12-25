import { randomUUID } from "node:crypto";
import {
  ForbiddenException,
  HttpException,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import {
  ActivityType,
  RequestStatus,
  Urgency,
  UserRole,
  type Prisma,
} from "@prisma/client";

import { PrismaService, toHttpException } from "@infrastructure/prisma";
import { UserAccessService } from "@shared/user";
import {
  assertTransition,
  evaluateSafety,
  reportedHits,
  type SafetyHit,
} from "../../domain";
import {
  assertVisitWindows,
  usableVisitWindows,
} from "../../services/assert-visit-windows";
import { submissionKey } from "../../services/submission-key";
import {
  describeError,
  isRepeatedSubmission,
} from "../../services/submit-errors";
import {
  TenantRequestService,
  type TenantRequest,
} from "../../services/tenant-request.service";
import { triageTask } from "../../services/triage-task";
import { rentedBy } from "../../services/unit-view";
import {
  SubmitMaintenanceRequestCommand,
  type SubmitMaintenanceRequestPayload,
} from "../impl/submit-maintenance-request.command";

@CommandHandler(SubmitMaintenanceRequestCommand)
export class SubmitMaintenanceRequestHandler implements ICommandHandler<SubmitMaintenanceRequestCommand> {
  private readonly logger = new Logger(SubmitMaintenanceRequestHandler.name);

  constructor(
    private readonly prismaService: PrismaService,
    private readonly userAccess: UserAccessService,
    private readonly tenantRequests: TenantRequestService,
  ) {}

  async execute({
    user,
    payload,
  }: SubmitMaintenanceRequestCommand): Promise<TenantRequest> {
    // Before the access check, so that every failure can be logged with them.
    const hits = [
      ...evaluateSafety(payload.description),
      ...reportedHits(payload.reportedHazards),
    ];
    const storedSubmissionId = submissionKey(payload);
    let tenantUserId: string | undefined;
    let hasAccess = false;

    try {
      tenantUserId = await this.userAccess.requireRole(user, UserRole.TENANT);
      await this.requireUnit(tenantUserId, payload.unitId);
      hasAccess = true;

      return await this.submit(tenantUserId, payload, storedSubmissionId, hits);
    } catch (error) {
      // Ordinary answers: no access, or input the tenant can correct.
      if (
        error instanceof ForbiddenException ||
        error instanceof UnprocessableEntityException ||
        (error instanceof NotFoundException && !hasAccess)
      ) {
        throw error;
      }

      // submissionId is the form's own id; storedSubmissionId is the one in the row.
      this.logger.error({
        message: "Could not store a maintenance request",
        submissionId: payload.submissionId,
        storedSubmissionId,
        unitId: payload.unitId,
        tenantUserId,
        rules: hits.map(({ rule }) => rule),
        ...describeError(error),
      });
      throw this.withoutTenantText(error);
    }
  }

  private async requireUnit(
    tenantUserId: string,
    unitId: string,
  ): Promise<void> {
    const unit = await this.prismaService.unit.findFirst({
      where: { id: unitId, ...rentedBy(tenantUserId) },
      select: { id: true },
    });
    if (!unit) throw new NotFoundException("Unit not found.");
  }

  private async submit(
    tenantUserId: string,
    payload: SubmitMaintenanceRequestPayload,
    submissionId: string,
    hits: SafetyHit[],
  ): Promise<TenantRequest> {
    // Before the visit windows: they can have passed when a submit is repeated.
    const earlier = await this.tenantRequests.find(tenantUserId, {
      submissionId,
    });
    if (earlier) return earlier;

    const now = new Date();
    // A bad visit time must not stop an emergency; there it is left out.
    if (hits.length === 0) assertVisitWindows(payload.visitWindows, now);
    const request = {
      ...payload,
      submissionId,
      visitWindows: usableVisitWindows(payload.visitWindows, now),
    };

    try {
      return await this.create(tenantUserId, request, hits);
    } catch (error) {
      if (!isRepeatedSubmission(error)) throw error;
    }

    // The same submit was stored at the same moment.
    const first = await this.tenantRequests.find(tenantUserId, {
      submissionId,
    });
    if (!first) throw new NotFoundException("Request not found.");

    return first;
  }

  private create(
    tenantUserId: string,
    request: SubmitMaintenanceRequestPayload,
    hits: SafetyHit[],
  ): Promise<TenantRequest> {
    // Made here because the key of the triage task contains it.
    const requestId = randomUUID();

    return this.prismaService.$transaction(async (tx) => {
      const { id, status } = await tx.maintenanceRequest.create({
        data: {
          id: requestId,
          submissionId: request.submissionId,
          unitId: request.unitId,
          tenantUserId,
          description: request.description,
          permissionToEnter: request.permissionToEnter,
          accessInstructions: request.accessInstructions,
          contactName: request.contactName,
          contactPhone: request.contactPhone,
          contactEmail: request.contactEmail,
          hazards: [...new Set(hits.map(({ hazard }) => hazard))],
          safetyRules: [...new Set(hits.map(({ rule }) => rule))],
          visitWindows: {
            create: request.visitWindows.map(({ startsAt, endsAt }) => ({
              startsAt,
              endsAt,
            })),
          },
          tasks: { create: triageTask(requestId, 1) },
          activities: {
            create: {
              type: ActivityType.SUBMITTED,
              actorUserId: tenantUserId,
              toStatus: RequestStatus.SUBMITTED,
            },
          },
        },
        select: { id: true, status: true },
      });
      if (hits.length > 0) await this.raiseEmergency(tx, id, status, hits);

      // Read before the commit: a connection lost after it cannot cost the tenant the guidance.
      const stored = await this.tenantRequests.find(tenantUserId, { id }, tx);
      if (!stored) throw new NotFoundException("Unit not found.");

      return stored;
    });
  }

  private async raiseEmergency(
    tx: Prisma.TransactionClient,
    id: string,
    from: RequestStatus,
    hits: SafetyHit[],
  ): Promise<void> {
    assertTransition(from, RequestStatus.EMERGENCY);
    await tx.maintenanceRequest.update({
      where: { id },
      data: {
        status: RequestStatus.EMERGENCY,
        urgency: Urgency.EMERGENCY,
        activities: {
          create: {
            type: ActivityType.SAFETY_CHECKED,
            fromStatus: from,
            toStatus: RequestStatus.EMERGENCY,
            note: hits.map(({ rule }) => rule).join(", "),
          },
        },
      },
    });
  }

  /** Database errors can quote the row, and the exception filter logs messages of unknown errors. */
  private withoutTenantText(error: unknown): HttpException {
    const known = toHttpException(error);

    return known instanceof HttpException
      ? known
      : new InternalServerErrorException("An unexpected error occurred.");
  }
}
