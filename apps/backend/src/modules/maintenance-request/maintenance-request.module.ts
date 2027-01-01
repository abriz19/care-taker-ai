import { Module } from "@nestjs/common";

import { UserAccessModule } from "@shared/user";
import { COMMAND_HANDLERS } from "./commands";
import { DateTimeScalar } from "./graphql/date-time.scalar";
import { ManagedMaintenanceRequestResolver } from "./graphql/resolvers/managed-maintenance-request.resolver";
import { TenantMaintenanceRequestResolver } from "./graphql/resolvers/tenant-maintenance-request.resolver";
import { QUERY_HANDLERS } from "./queries";
import { ManagedRequestService } from "./services/managed-request.service";
import { RequestPhotosService } from "./services/request-photos.service";
import { TenantRequestService } from "./services/tenant-request.service";
import { EmergencyEmailQueue } from "./worker/emergency-email-queue.service";
import { EmergencyEmailWorker } from "./worker/emergency-email-worker.service";
import { TriageQueue } from "./worker/triage-queue.service";
import { TriageWorker } from "./worker/triage-worker.service";

@Module({
  imports: [UserAccessModule],
  providers: [
    DateTimeScalar,
    TenantMaintenanceRequestResolver,
    ManagedMaintenanceRequestResolver,
    TenantRequestService,
    ManagedRequestService,
    RequestPhotosService,
    TriageQueue,
    TriageWorker,
    EmergencyEmailQueue,
    EmergencyEmailWorker,
    ...QUERY_HANDLERS,
    ...COMMAND_HANDLERS,
  ],
})
export class MaintenanceRequestModule {}
