import { Module } from "@nestjs/common";

import { COMMAND_HANDLERS } from "./commands";
import { UserResolver } from "./graphql/resolvers/user.resolver";
import { QUERY_HANDLERS } from "./queries";

@Module({
  providers: [UserResolver, ...QUERY_HANDLERS, ...COMMAND_HANDLERS],
})
export class UserModule {}
