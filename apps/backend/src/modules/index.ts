import { HealthModule } from "./health/health.module";
import { HealthResolver } from "./health/health.resolver";
import { UserResolver } from "./user/graphql/resolvers/user.resolver";
import { UserModule } from "./user/user.module";

export const MODULES = [HealthModule, UserModule];

/** Written to schema.gql. An integration test fails if one is missing. */
export const RESOLVERS = [HealthResolver, UserResolver];
