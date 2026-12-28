import { ParseUUIDPipe } from "@nestjs/common";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { Args, ID, Mutation, Query, Resolver } from "@nestjs/graphql";

import { CurrentUser, type AuthUser } from "@infrastructure/auth";
import {
  AnswerClarificationsCommand,
  SubmitMaintenanceRequestCommand,
} from "../../commands";
import {
  FindMyRequestQuery,
  FindMyRequestsQuery,
  FindMyUnitsQuery,
} from "../../queries";
import { AnswerClarificationsInput } from "../input-types/answer-clarifications.input";
import { SubmitMaintenanceRequestInput } from "../input-types/submit-maintenance-request.input";
import { TenantMaintenanceRequestModel } from "../object-types/tenant-maintenance-request.model";
import { UnitModel } from "../object-types/unit.model";

@Resolver(() => TenantMaintenanceRequestModel)
export class TenantMaintenanceRequestResolver {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly commandBus: CommandBus,
  ) {}

  @Query(() => [UnitModel])
  myUnits(@CurrentUser() user: AuthUser): Promise<UnitModel[]> {
    return this.queryBus.execute(new FindMyUnitsQuery(user));
  }

  @Query(() => [TenantMaintenanceRequestModel], {
    description: "The newest 50.",
  })
  myMaintenanceRequests(
    @CurrentUser() user: AuthUser,
  ): Promise<TenantMaintenanceRequestModel[]> {
    return this.queryBus.execute(new FindMyRequestsQuery(user));
  }

  @Query(() => TenantMaintenanceRequestModel)
  myMaintenanceRequest(
    @CurrentUser() user: AuthUser,
    @Args("id", { type: () => ID }, ParseUUIDPipe) id: string,
  ): Promise<TenantMaintenanceRequestModel> {
    return this.queryBus.execute(new FindMyRequestQuery(user, id));
  }

  @Mutation(() => TenantMaintenanceRequestModel)
  submitMaintenanceRequest(
    @CurrentUser() user: AuthUser,
    @Args("input") input: SubmitMaintenanceRequestInput,
  ): Promise<TenantMaintenanceRequestModel> {
    return this.commandBus.execute(
      new SubmitMaintenanceRequestCommand(user, input),
    );
  }

  @Mutation(() => TenantMaintenanceRequestModel, {
    description:
      "Every open question once. The same answers again return the request as it is now. An answer that shows a danger raises the request in every state.",
  })
  answerClarifications(
    @CurrentUser() user: AuthUser,
    @Args("input") input: AnswerClarificationsInput,
  ): Promise<TenantMaintenanceRequestModel> {
    return this.commandBus.execute(
      new AnswerClarificationsCommand(user, input),
    );
  }
}
