import { ParseUUIDPipe } from "@nestjs/common";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { Args, ID, Mutation, Query, Resolver } from "@nestjs/graphql";

import { CurrentUser, type AuthUser } from "@infrastructure/auth";
import { ReviewMaintenanceRequestCommand } from "../../commands";
import {
  FindManagedRequestQuery,
  FindManagedRequestsQuery,
} from "../../queries";
import { ManagedRequestsArgs } from "../input-types/managed-requests.args";
import { ReviewMaintenanceRequestInput } from "../input-types/review-maintenance-request.input";
import {
  ManagedMaintenanceRequestModel,
  ManagedRequestPageModel,
} from "../object-types/managed-maintenance-request.model";

@Resolver(() => ManagedMaintenanceRequestModel)
export class ManagedMaintenanceRequestResolver {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly commandBus: CommandBus,
  ) {}

  @Query(() => ManagedRequestPageModel, {
    description: "25 per page, emergencies first.",
  })
  managedMaintenanceRequests(
    @CurrentUser() user: AuthUser,
    @Args() { filter, page }: ManagedRequestsArgs,
  ): Promise<ManagedRequestPageModel> {
    return this.queryBus.execute(
      new FindManagedRequestsQuery(user, { filter, page }),
    );
  }

  @Query(() => ManagedMaintenanceRequestModel)
  managedMaintenanceRequest(
    @CurrentUser() user: AuthUser,
    @Args("id", { type: () => ID }, ParseUUIDPipe) id: string,
  ): Promise<ManagedMaintenanceRequestModel> {
    return this.queryBus.execute(new FindManagedRequestQuery(user, id));
  }

  @Mutation(() => ManagedMaintenanceRequestModel, {
    description:
      "Only while the request is reviewable, or to raise one that is ready for dispatch to an emergency.",
  })
  reviewMaintenanceRequest(
    @CurrentUser() user: AuthUser,
    @Args("input") input: ReviewMaintenanceRequestInput,
  ): Promise<ManagedMaintenanceRequestModel> {
    return this.commandBus.execute(
      new ReviewMaintenanceRequestCommand(user, input),
    );
  }
}
