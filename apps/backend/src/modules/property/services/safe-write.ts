import {
  HttpException,
  InternalServerErrorException,
  Logger,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";

import {
  toHttpException,
  type PrismaErrorMessages,
} from "@infrastructure/prisma";

const logger = new Logger("Property");

/**
 * Like safeQuery, but no message of an unknown error gets out: it can quote a
 * tenant's name, email and phone, and the exception filter logs it.
 */
export async function safeWrite<T>(
  operation: () => Promise<T>,
  messages?: PrismaErrorMessages,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    const known = toHttpException(error, messages);
    if (known instanceof HttpException) throw known;

    logger.error({
      message: "Could not store a change of a property or tenant",
      error: error instanceof Error ? error.name : "Unknown",
      code:
        error instanceof Prisma.PrismaClientKnownRequestError
          ? error.code
          : undefined,
    });
    throw new InternalServerErrorException("An unexpected error occurred.");
  }
}
