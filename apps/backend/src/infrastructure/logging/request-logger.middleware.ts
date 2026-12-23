import { randomUUID } from "node:crypto";
import { Logger } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";

const REQUEST_ID_HEADER = "x-request-id";
const VALID_REQUEST_ID = /^[\w-]{1,128}$/;

const logger = new Logger("Request");

export const getRequestId = (res: Response): string | undefined => {
  const id: unknown = res.locals.requestId;

  return typeof id === "string" ? id : undefined;
};

/** Gives every request an id and logs it once it is answered. */
export function requestLogger(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const incoming = req.header(REQUEST_ID_HEADER);
  const requestId =
    incoming && VALID_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  const startedAt = performance.now();
  // Read now: Express rewrites req.path while routing. No query string is
  // logged, it can carry personal data.
  const { method, path } = req;

  res.locals.requestId = requestId;
  res.setHeader(REQUEST_ID_HEADER, requestId);
  res.on("finish", () => {
    logger.log({
      message: "Request completed",
      requestId,
      method,
      path,
      statusCode: res.statusCode,
      durationMs: Math.round(performance.now() - startedAt),
    });
  });

  next();
}
