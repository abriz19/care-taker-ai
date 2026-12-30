import { AnswerClarificationsHandler } from "./handlers/answer-clarifications.handler";
import { CreatePhotoUploadHandler } from "./handlers/create-photo-upload.handler";
import { ReviewMaintenanceRequestHandler } from "./handlers/review-maintenance-request.handler";
import { SubmitMaintenanceRequestHandler } from "./handlers/submit-maintenance-request.handler";

export { AnswerClarificationsCommand } from "./impl/answer-clarifications.command";
export { CreatePhotoUploadCommand } from "./impl/create-photo-upload.command";
export { ReviewMaintenanceRequestCommand } from "./impl/review-maintenance-request.command";
export { SubmitMaintenanceRequestCommand } from "./impl/submit-maintenance-request.command";

export const COMMAND_HANDLERS = [
  CreatePhotoUploadHandler,
  SubmitMaintenanceRequestHandler,
  AnswerClarificationsHandler,
  ReviewMaintenanceRequestHandler,
];
