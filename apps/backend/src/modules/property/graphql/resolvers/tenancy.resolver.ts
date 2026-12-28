import { ParseUUIDPipe } from "@nestjs/common";
import { CommandBus } from "@nestjs/cqrs";
import { Args, ID, Mutation, Resolver } from "@nestjs/graphql";

import { CurrentUser, type AuthUser } from "@infrastructure/auth";
import { UserModel } from "@shared/user";
import {
  AcceptInvitationCommand,
  AddTenantCommand,
  CreateInvitationCommand,
  EndTenancyCommand,
  UpdateTenantCommand,
} from "../../commands";
import { TenantInput } from "../input-types/tenant.input";
import { CreatedInvitationModel } from "../object-types/created-invitation.model";
import { ManagedTenantModel } from "../object-types/managed-property.model";

@Resolver(() => ManagedTenantModel)
export class TenancyResolver {
  constructor(private readonly commandBus: CommandBus) {}

  @Mutation(() => ManagedTenantModel)
  addTenant(
    @CurrentUser() user: AuthUser,
    @Args("unitId", { type: () => ID }, ParseUUIDPipe) unitId: string,
    @Args("input") input: TenantInput,
  ): Promise<ManagedTenantModel> {
    return this.commandBus.execute(new AddTenantCommand(user, unitId, input));
  }

  @Mutation(() => ManagedTenantModel, {
    description: "Changes the details, never the tenant's access.",
  })
  updateTenant(
    @CurrentUser() user: AuthUser,
    @Args("id", { type: () => ID }, ParseUUIDPipe) id: string,
    @Args("input") input: TenantInput,
  ): Promise<ManagedTenantModel> {
    return this.commandBus.execute(new UpdateTenantCommand(user, id, input));
  }

  @Mutation(() => CreatedInvitationModel, {
    description: "Makes earlier links of this tenant invalid.",
  })
  createInvitation(
    @CurrentUser() user: AuthUser,
    @Args("tenantId", { type: () => ID }, ParseUUIDPipe) tenantId: string,
  ): Promise<CreatedInvitationModel> {
    return this.commandBus.execute(new CreateInvitationCommand(user, tenantId));
  }

  @Mutation(() => ManagedTenantModel, {
    description: "Stops the tenant's access. A repeat changes nothing.",
  })
  endTenancy(
    @CurrentUser() user: AuthUser,
    @Args("tenantId", { type: () => ID }, ParseUUIDPipe) tenantId: string,
  ): Promise<ManagedTenantModel> {
    return this.commandBus.execute(new EndTenancyCommand(user, tenantId));
  }

  @Mutation(() => UserModel, {
    description:
      "For any account except a manager's. A repeat by the same account succeeds.",
  })
  acceptInvitation(
    @CurrentUser() user: AuthUser,
    @Args("token") token: string,
  ): Promise<UserModel> {
    return this.commandBus.execute(new AcceptInvitationCommand(user, token));
  }
}
