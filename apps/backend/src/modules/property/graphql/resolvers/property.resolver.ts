import { ParseUUIDPipe } from "@nestjs/common";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { Args, ID, Mutation, Query, Resolver } from "@nestjs/graphql";

import { CurrentUser, type AuthUser } from "@infrastructure/auth";
import {
  CreatePropertyCommand,
  CreateUnitCommand,
  UpdatePropertyCommand,
  UpdateUnitCommand,
} from "../../commands";
import { FindManagedPropertiesQuery } from "../../queries";
import { PropertyInput } from "../input-types/property.input";
import { CreateUnitArgs, UpdateUnitArgs } from "../input-types/unit.args";
import {
  ManagedPropertyModel,
  ManagedUnitModel,
} from "../object-types/managed-property.model";

@Resolver(() => ManagedPropertyModel)
export class PropertyResolver {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly commandBus: CommandBus,
  ) {}

  @Query(() => [ManagedPropertyModel])
  managedProperties(
    @CurrentUser() user: AuthUser,
  ): Promise<ManagedPropertyModel[]> {
    return this.queryBus.execute(new FindManagedPropertiesQuery(user));
  }

  @Mutation(() => ManagedPropertyModel)
  createProperty(
    @CurrentUser() user: AuthUser,
    @Args("input") input: PropertyInput,
  ): Promise<ManagedPropertyModel> {
    return this.commandBus.execute(new CreatePropertyCommand(user, input));
  }

  @Mutation(() => ManagedPropertyModel)
  updateProperty(
    @CurrentUser() user: AuthUser,
    @Args("id", { type: () => ID }, ParseUUIDPipe) id: string,
    @Args("input") input: PropertyInput,
  ): Promise<ManagedPropertyModel> {
    return this.commandBus.execute(new UpdatePropertyCommand(user, id, input));
  }

  @Mutation(() => ManagedUnitModel)
  createUnit(
    @CurrentUser() user: AuthUser,
    @Args() { propertyId, label }: CreateUnitArgs,
  ): Promise<ManagedUnitModel> {
    return this.commandBus.execute(
      new CreateUnitCommand(user, propertyId, label),
    );
  }

  @Mutation(() => ManagedUnitModel)
  updateUnit(
    @CurrentUser() user: AuthUser,
    @Args() { id, label }: UpdateUnitArgs,
  ): Promise<ManagedUnitModel> {
    return this.commandBus.execute(new UpdateUnitCommand(user, id, label));
  }
}
