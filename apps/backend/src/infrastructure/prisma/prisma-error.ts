import {
  BadRequestException,
  ConflictException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";

export interface PrismaErrorMessages {
  unique?: string;
  notFound?: string;
}

const UNAVAILABLE_CODES = new Set([
  "P1001",
  "P1002",
  "P1008",
  "P1017",
  "P2024",
]);

/** Maps the Prisma errors a client can act on; anything else is unchanged. */
export function toHttpException(
  error: unknown,
  messages: PrismaErrorMessages = {},
): unknown {
  if (error instanceof HttpException) return error;

  const unavailable = () =>
    new ServiceUnavailableException("The database is unavailable.", {
      cause: error,
    });

  if (error instanceof Prisma.PrismaClientInitializationError) {
    return unavailable();
  }
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return error;
  if (UNAVAILABLE_CODES.has(error.code)) return unavailable();

  switch (error.code) {
    case "P2002":
      return new ConflictException(
        messages.unique ?? "This record already exists.",
        { cause: error },
      );
    case "P2025":
      return new NotFoundException(messages.notFound ?? "Record not found.", {
        cause: error,
      });
    case "P2003":
      return new BadRequestException("A related record does not exist.", {
        cause: error,
      });
    default:
      return error;
  }
}

/** Runs a query and rethrows known Prisma errors as HTTP exceptions. */
export async function safeQuery<T>(
  operation: () => Promise<T>,
  messages?: PrismaErrorMessages,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw toHttpException(error, messages);
  }
}
