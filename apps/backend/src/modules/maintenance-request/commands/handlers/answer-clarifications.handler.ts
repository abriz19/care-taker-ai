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
  Urgency,
  UserRole,
  type Prisma,
} from "@prisma/client";

import { PrismaService } from "@infrastructure/prisma";
import { UserAccessService } from "@shared/user";
import { assertTransition } from "../../domain";
import {
  assertComplete,
  isRepeat,
  readAnswers,
  type ReadAnswer,
} from "../../services/clarification-answers";
import { emergencyTask } from "../../services/emergency-task";
import { after, lockRequest } from "../../services/request-row";
import {
  TenantRequestService,
  type TenantRequest,
} from "../../services/tenant-request.service";
import { triageTask } from "../../services/triage-task";
import { rentedBy } from "../../services/unit-view";
import { describeError, withoutTenantText } from "../../services/write-errors";
import {
  AnswerClarificationsCommand,
  type AnswerClarificationsPayload,
} from "../impl/answer-clarifications.command";

const REQUEST_SELECT = {
  id: true,
  status: true,
  updatedAt: true,
  triageRound: true,
  hazards: true,
  safetyRules: true,
  clarifications: { select: { id: true, key: true, answer: true } },
} satisfies Prisma.MaintenanceRequestSelect;

type RequestRow = Prisma.MaintenanceRequestGetPayload<{
  select: typeof REQUEST_SELECT;
}>;

/** For the log. A bare YES says nothing as long as its question could not be read. */
function hasDanger(
  payload: AnswerClarificationsPayload,
  answers: ReadAnswer[] | undefined,
): boolean | "unknown" {
  const read = answers ?? readAnswers([], payload.answers);
  if (read.some(({ hits }) => hits.length > 0)) return true;

  return answers ? false : "unknown";
}

@CommandHandler(AnswerClarificationsCommand)
export class AnswerClarificationsHandler implements ICommandHandler<AnswerClarificationsCommand> {
  private readonly logger = new Logger(AnswerClarificationsHandler.name);

  constructor(
    private readonly prismaService: PrismaService,
    private readonly userAccess: UserAccessService,
    private readonly tenantRequests: TenantRequestService,
  ) {}

  async execute({
    user,
    payload,
  }: AnswerClarificationsCommand): Promise<TenantRequest> {
    let answers: ReadAnswer[] | undefined;
    try {
      const tenantUserId = await this.userAccess.requireRole(
        user,
        UserRole.TENANT,
      );

      return await this.prismaService.$transaction(async (tx) => {
        const request = await this.lock(tx, tenantUserId, payload.requestId);
        answers = readAnswers(request.clarifications, payload.answers);
        await this.store(tx, tenantUserId, request, answers);

        // Read before the commit: a connection lost after it cannot cost the tenant the guidance.
        const stored = await this.tenantRequests.find(
          tenantUserId,
          { id: payload.requestId },
          tx,
        );
        if (!stored) throw new NotFoundException("Request not found.");

        return stored;
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;

      this.logger.error({
        message: "Could not store the answers of a tenant",
        requestId: payload.requestId,
        danger: hasDanger(payload, answers),
        ...describeError(error),
      });
      throw withoutTenantText(error);
    }
  }

  private async lock(
    tx: Prisma.TransactionClient,
    tenantUserId: string,
    requestId: string,
  ): Promise<RequestRow> {
    await lockRequest(tx, requestId, tenantUserId);
    const request = await tx.maintenanceRequest.findFirst({
      where: { id: requestId, tenantUserId, unit: rentedBy(tenantUserId) },
      select: REQUEST_SELECT,
    });
    if (!request) throw new NotFoundException("Request not found.");

    return request;
  }

  private async store(
    tx: Prisma.TransactionClient,
    tenantUserId: string,
    request: RequestRow,
    answers: ReadAnswer[],
  ): Promise<void> {
    const hits = answers.flatMap((answer) => answer.hits);
    const open = request.clarifications.filter(({ answer }) => answer === null);
    const storable = answers.flatMap(({ question, problem, answer }) =>
      question?.answer === null && !problem
        ? [{ id: question.id, answer }]
        : [],
    );
    const isWaiting = request.status === RequestStatus.NEEDS_INFORMATION;

    // A danger counts in every state, and next to a wrong or a late answer.
    if (hits.length > 0) {
      const isKnown =
        request.status === RequestStatus.EMERGENCY &&
        hits.every(({ rule }) => request.safetyRules.includes(rule));
      if (isKnown && storable.length === 0) return;
    } else {
      if (isRepeat(answers)) return;
      if (!isWaiting) {
        throw new ConflictException("This request no longer needs answers.");
      }
      assertComplete(answers, open);
    }

    const isEmergency = hits.length > 0;
    const status = isEmergency
      ? RequestStatus.EMERGENCY
      : RequestStatus.TRIAGING;
    const isChanged = status !== request.status;
    if (isChanged) assertTransition(request.status, status);

    const answeredAt = after(request.updatedAt);
    // Later, so that the history shows the answers before what they led to.
    const updatedAt = isEmergency ? after(answeredAt) : answeredAt;
    const nextRound = request.triageRound + 1;
    const rules = [...new Set(hits.map(({ rule }) => rule))];
    const change = isChanged && {
      fromStatus: request.status,
      toStatus: status,
    };
    const email =
      isEmergency && isChanged ? emergencyTask(request.id) : undefined;

    await tx.maintenanceRequest.update({
      where: { id: request.id },
      data: {
        status,
        updatedAt,
        // Late answers start no round: an open task goes on, and a decision keeps its category.
        ...(isWaiting && { triageRound: nextRound }),
        tasks: {
          create: [
            ...(isWaiting ? [triageTask(request.id, nextRound)] : []),
            ...(email ? [email.task] : []),
          ],
        },
        ...(isEmergency && {
          urgency: Urgency.EMERGENCY,
          safetyRules: [...new Set([...request.safetyRules, ...rules])],
          hazards: [
            ...new Set([
              ...request.hazards,
              ...hits.map(({ hazard }) => hazard),
            ]),
          ],
        }),
        clarifications: {
          update: storable.map(({ id, answer }) => ({
            where: { id },
            data: { answer, answeredAt },
          })),
        },
        activities: {
          create: [
            {
              type: ActivityType.ANSWERED,
              actorUserId: tenantUserId,
              createdAt: answeredAt,
              ...(!isEmergency && change),
            },
            ...(isEmergency
              ? [
                  {
                    id: email?.activityId,
                    type: ActivityType.SAFETY_CHECKED,
                    createdAt: updatedAt,
                    ...change,
                    note: rules.join(", "),
                  },
                ]
              : []),
          ],
        },
      },
    });
  }
}
