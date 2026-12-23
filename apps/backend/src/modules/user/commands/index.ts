import { SyncCurrentUserHandler } from "./handlers/sync-current-user.handler";

export { SyncCurrentUserCommand } from "./impl/sync-current-user.command";

export const COMMAND_HANDLERS = [SyncCurrentUserHandler];
