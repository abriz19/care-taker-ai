import { Module } from "@nestjs/common";

import { UserAccessModule } from "@shared/user";
import { COMMAND_HANDLERS } from "./commands";
import { PropertyResolver } from "./graphql/resolvers/property.resolver";
import { TenancyResolver } from "./graphql/resolvers/tenancy.resolver";
import { QUERY_HANDLERS } from "./queries";

@Module({
  imports: [UserAccessModule],
  providers: [
    PropertyResolver,
    TenancyResolver,
    ...QUERY_HANDLERS,
    ...COMMAND_HANDLERS,
  ],
})
export class PropertyModule {}
