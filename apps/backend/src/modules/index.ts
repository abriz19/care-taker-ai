import { HealthModule } from "./health/health.module";
import { HealthResolver } from "./health/health.resolver";
import { ManagedMaintenanceRequestResolver } from "./maintenance-request/graphql/resolvers/managed-maintenance-request.resolver";
import { TenantMaintenanceRequestResolver } from "./maintenance-request/graphql/resolvers/tenant-maintenance-request.resolver";
import { MaintenanceRequestModule } from "./maintenance-request/maintenance-request.module";
import { PropertyResolver } from "./property/graphql/resolvers/property.resolver";
import { TenancyResolver } from "./property/graphql/resolvers/tenancy.resolver";
import { PropertyModule } from "./property/property.module";
import { UserResolver } from "./user/graphql/resolvers/user.resolver";
import { UserModule } from "./user/user.module";

export const MODULES = [
  HealthModule,
  UserModule,
  MaintenanceRequestModule,
  PropertyModule,
];

/** Written to schema.gql. An integration test fails if one is missing. */
export const RESOLVERS = [
  HealthResolver,
  UserResolver,
  TenantMaintenanceRequestResolver,
  ManagedMaintenanceRequestResolver,
  PropertyResolver,
  TenancyResolver,
];
