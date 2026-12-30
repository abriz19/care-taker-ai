import { FindManagedRequestHandler } from "./handlers/find-managed-request.handler";
import { FindManagedRequestsHandler } from "./handlers/find-managed-requests.handler";
import { FindMyRequestHandler } from "./handlers/find-my-request.handler";
import { FindMyRequestsHandler } from "./handlers/find-my-requests.handler";
import { FindMyUnitsHandler } from "./handlers/find-my-units.handler";

export { FindManagedRequestQuery } from "./impl/find-managed-request.query";
export { FindManagedRequestsQuery } from "./impl/find-managed-requests.query";
export { FindMyRequestQuery } from "./impl/find-my-request.query";
export { FindMyRequestsQuery } from "./impl/find-my-requests.query";
export { FindMyUnitsQuery } from "./impl/find-my-units.query";

export const QUERY_HANDLERS = [
  FindMyUnitsHandler,
  FindMyRequestsHandler,
  FindMyRequestHandler,
  FindManagedRequestsHandler,
  FindManagedRequestHandler,
];
