import { AcceptInvitationHandler } from "./handlers/accept-invitation.handler";
import { AddTenantHandler } from "./handlers/add-tenant.handler";
import { CreateInvitationHandler } from "./handlers/create-invitation.handler";
import { CreatePropertyHandler } from "./handlers/create-property.handler";
import { CreateUnitHandler } from "./handlers/create-unit.handler";
import { EndTenancyHandler } from "./handlers/end-tenancy.handler";
import { UpdatePropertyHandler } from "./handlers/update-property.handler";
import { UpdateTenantHandler } from "./handlers/update-tenant.handler";
import { UpdateUnitHandler } from "./handlers/update-unit.handler";

export { AcceptInvitationCommand } from "./impl/accept-invitation.command";
export { AddTenantCommand } from "./impl/add-tenant.command";
export { CreateInvitationCommand } from "./impl/create-invitation.command";
export { CreatePropertyCommand } from "./impl/create-property.command";
export { CreateUnitCommand } from "./impl/create-unit.command";
export { EndTenancyCommand } from "./impl/end-tenancy.command";
export { UpdatePropertyCommand } from "./impl/update-property.command";
export { UpdateTenantCommand } from "./impl/update-tenant.command";
export { UpdateUnitCommand } from "./impl/update-unit.command";

export const COMMAND_HANDLERS = [
  CreatePropertyHandler,
  UpdatePropertyHandler,
  CreateUnitHandler,
  UpdateUnitHandler,
  AddTenantHandler,
  UpdateTenantHandler,
  CreateInvitationHandler,
  EndTenancyHandler,
  AcceptInvitationHandler,
];
