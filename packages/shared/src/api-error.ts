import { ClientError } from "graphql-request";

export type ApiErrorKind = "network" | "unauthorized" | "request" | "server";

/** The only error the API client throws. */
export class ApiError extends Error {
  override readonly name = "ApiError";

  constructor(
    readonly kind: ApiErrorKind,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

const UNEXPECTED = "Something went wrong. Please try again.";

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;

  if (error instanceof ClientError) {
    const [first] = error.response.errors ?? [];
    const code = first?.extensions?.code;

    if (code === "UNAUTHORIZED" || error.response.status === 401) {
      return new ApiError("unauthorized", "Sign in to continue.", {
        cause: error,
      });
    }
    // Without a GraphQL error the body came from something else, e.g. a proxy.
    if (!first || code === "INTERNAL_SERVER_ERROR") {
      return new ApiError("server", UNEXPECTED, { cause: error });
    }

    return new ApiError("request", first.message, { cause: error });
  }

  // fetch rejects with a TypeError when no response arrived.
  if (error instanceof TypeError) {
    return new ApiError("network", "Could not reach the server.", {
      cause: error,
    });
  }

  return new ApiError("server", UNEXPECTED, { cause: error });
}

/** For TanStack Query: only failures that may go away on their own. */
export function shouldRetry(failureCount: number, error: Error): boolean {
  const { kind } = toApiError(error);

  return failureCount < 2 && (kind === "network" || kind === "server");
}
