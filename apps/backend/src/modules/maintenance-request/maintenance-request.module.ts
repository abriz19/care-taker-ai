import { Module } from "@nestjs/common";

import { UserAccessModule } from "@shared/user";
import { COMMAND_HANDLERS } from "./commands";
import { DateTimeScalar } from "./graphql/date-time.scalar";
import { ManagedMaintenanceRequestResolver } from "./graphql/resolvers/managed-maintenance-request.resolver";
import { TenantMaintenanceRequestResolver } from "./graphql/resolvers/tenant-maintenance-request.resolver";
import { QUERY_HANDLERS } from "./queries";
import { TenantRequestService } from "./services/tenant-request.service";

@Module({
  imports: [UserAccessModule],
  providers: [
    DateTimeScalar,
    TenantMaintenanceRequestResolver,
    ManagedMaintenanceRequestResolver,
    TenantRequestService,
    ...QUERY_HANDLERS,
    ...COMMAND_HANDLERS,
  ],
})
export class MaintenanceRequestModule {}
