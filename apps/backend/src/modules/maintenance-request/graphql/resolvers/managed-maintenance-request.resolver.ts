import { ParseUUIDPipe } from "@nestjs/common";
import { QueryBus } from "@nestjs/cqrs";
import { Args, ID, Query, Resolver } from "@nestjs/graphql";

import { CurrentUser, type AuthUser } from "@infrastructure/auth";
import {
  FindManagedRequestQuery,
  FindManagedRequestsQuery,
} from "../../queries";
import { ManagedRequestsArgs } from "../input-types/managed-requests.args";
import {
  ManagedMaintenanceRequestModel,
  ManagedRequestPageModel,
} from "../object-types/managed-maintenance-request.model";

@Resolver(() => ManagedMaintenanceRequestModel)
export class ManagedMaintenanceRequestResolver {
  constructor(private readonly queryBus: QueryBus) {}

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
}
