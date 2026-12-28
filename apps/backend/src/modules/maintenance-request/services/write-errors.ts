import { HttpException, InternalServerErrorException } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { toHttpException } from "@infrastructure/prisma";

const SUBMISSION_INDEX =
  "maintenance_requests_tenant_user_id_submission_id_key";

/** Another unique value in the same transaction is a real error, not a repeat. */
export function isRepeatedSubmission(error: unknown): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== "P2002"
  ) {
    return false;
  }
  const meta = error.meta as
    | {
        driverAdapterError?: { cause?: { constraint?: { index?: string } } };
      }
    | undefined;

  return (
    meta?.driverAdapterError?.cause?.constraint?.index === SUBMISSION_INDEX
  );
}

/** What a log may say about an error: never its message, which can quote the row. */
export function describeError(error: unknown): {
  error: string;
  code?: string;
} {
  if (!(error instanceof Error)) return { error: "Unknown" };

  const { code, errorCode, cause } = error as {
    code?: unknown;
    errorCode?: unknown;
    cause?: { originalCode?: unknown } | null;
  };
  const found = [code, errorCode, cause?.originalCode].find(
    (value): value is string =>
      typeof value === "string" && /^[A-Z0-9_]{1,40}$/.test(value),
  );

  return { error: error.name, code: found };
}

/** Database errors can quote the row, and the exception filter logs messages of unknown errors. */
export function withoutTenantText(error: unknown): HttpException {
  const known = toHttpException(error);

  return known instanceof HttpException
    ? known
    : new InternalServerErrorException("An unexpected error occurred.");
}
