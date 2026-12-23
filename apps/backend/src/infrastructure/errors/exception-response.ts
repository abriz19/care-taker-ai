import { HttpException, HttpStatus } from "@nestjs/common";

import type { FieldErrors } from "@infrastructure/validation";

export interface ErrorResponse {
  /** The HTTP status name, e.g. NOT_FOUND. Clients branch on this. */
  code: string;
  statusCode: number;
  message: string;
  errors?: FieldErrors;
}

const readBody = (exception: HttpException) => {
  const body = exception.getResponse();

  return typeof body === "object"
    ? (body as { message?: unknown; errors?: FieldErrors })
    : { message: body };
};

/** What a client may see. Anything unexpected becomes a generic 500. */
export function toErrorResponse(exception: unknown): ErrorResponse {
  if (!(exception instanceof HttpException)) {
    return {
      code: "INTERNAL_SERVER_ERROR",
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: "An unexpected error occurred.",
    };
  }

  const statusCode = exception.getStatus();
  const { message, errors } = readBody(exception);

  return {
    code: HttpStatus[statusCode] ?? "ERROR",
    statusCode,
    message: typeof message === "string" ? message : exception.message,
    ...(errors && { errors }),
  };
}
