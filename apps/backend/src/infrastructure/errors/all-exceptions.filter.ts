import {
  Catch,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@nestjs/common";
import type { GqlContextType } from "@nestjs/graphql";
import type { Response } from "express";
import { GraphQLError } from "graphql";

import { getRequestId } from "@infrastructure/logging";
import { toHttpException } from "@infrastructure/prisma";
import { toErrorResponse } from "./exception-response";

/** The one place where an exception becomes a REST or GraphQL error. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): GraphQLError | undefined {
    if (exception instanceof GraphQLError) return exception;

    const isGraphql = host.getType<GqlContextType>() === "graphql";
    const res = isGraphql
      ? host.getArgByIndex<{ res: Response }>(2).res
      : host.switchToHttp().getResponse<Response>();
    const body = toErrorResponse(toHttpException(exception));

    if (body.statusCode >= 500) {
      this.logger.error(
        {
          message: exception instanceof Error ? exception.message : "Unknown",
          requestId: getRequestId(res),
          code: body.code,
        },
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    if (isGraphql) {
      const { message, ...extensions } = body;

      return new GraphQLError(message, { extensions });
    }

    res.status(body.statusCode).json(body);
  }
}
