import { Command } from "@nestjs/cqrs";

import type { AuthUser } from "@infrastructure/auth";
import type { SentAnswer } from "../../services/clarification-answers";
import type { TenantRequest } from "../../services/tenant-request.service";

export interface AnswerClarificationsPayload {
  requestId: string;
  answers: SentAnswer[];
}

export class AnswerClarificationsCommand extends Command<TenantRequest> {
  constructor(
    public readonly user: AuthUser,
    public readonly payload: AnswerClarificationsPayload,
  ) {
    super();
  }
}
