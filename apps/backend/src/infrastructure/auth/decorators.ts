import {
  createParamDecorator,
  SetMetadata,
  UnauthorizedException,
  type ExecutionContext,
} from "@nestjs/common";

import type { AuthUser } from "./auth-user";
import { getRequest } from "./request";

export const PUBLIC_METADATA_KEY = "auth:public";

/** No sign-in needed. Every other operation requires a valid token. */
export const Public = () => SetMetadata(PUBLIC_METADATA_KEY, true);

/** The signed-in user, as proven by the token. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser => {
    const { user } = getRequest(context);
    if (!user) throw new UnauthorizedException("Sign in to continue.");

    return user;
  },
);
