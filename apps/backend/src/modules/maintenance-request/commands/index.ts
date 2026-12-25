import { SubmitMaintenanceRequestHandler } from "./handlers/submit-maintenance-request.handler";

export { SubmitMaintenanceRequestCommand } from "./impl/submit-maintenance-request.command";

export const COMMAND_HANDLERS = [SubmitMaintenanceRequestHandler];
