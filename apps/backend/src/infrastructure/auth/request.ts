import type { ExecutionContext } from "@nestjs/common";
import { GqlExecutionContext, type GqlContextType } from "@nestjs/graphql";
import type { Request } from "express";

import type { AuthUser } from "./auth-user";

export type AppRequest = Request & { user?: AuthUser };

export function getRequest(context: ExecutionContext): AppRequest {
  if (context.getType<GqlContextType>() === "graphql") {
    return GqlExecutionContext.create(context).getContext<{ req: AppRequest }>()
      .req;
  }

  return context.switchToHttp().getRequest<AppRequest>();
}
