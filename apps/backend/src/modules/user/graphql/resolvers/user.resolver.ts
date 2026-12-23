import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { Mutation, Query, Resolver } from "@nestjs/graphql";

import { CurrentUser, type AuthUser } from "@infrastructure/auth";
import { SyncCurrentUserCommand } from "../../commands";
import { FindCurrentUserQuery } from "../../queries";
import { UserModel } from "../object-types/user.model";

@Resolver(() => UserModel)
export class UserResolver {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly commandBus: CommandBus,
  ) {}

  @Query(() => UserModel)
  me(@CurrentUser() user: AuthUser): Promise<UserModel> {
    return this.queryBus.execute(new FindCurrentUserQuery(user));
  }

  /** Clients call this once after sign-in; it creates or refreshes the user. */
  @Mutation(() => UserModel)
  syncCurrentUser(@CurrentUser() user: AuthUser): Promise<UserModel> {
    return this.commandBus.execute(new SyncCurrentUserCommand(user));
  }
}
