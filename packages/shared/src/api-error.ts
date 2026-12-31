import { ClientError } from "graphql-request";

export type ApiErrorKind = "network" | "unauthorized" | "request" | "server";

/** Messages per input field, e.g. "visitWindows.0.endsAt". */
export type FieldErrors = Record<string, string[]>;

/** The only error the API client throws. */
export class ApiError extends Error {
  override readonly name = "ApiError";
  /** Empty unless the backend refused single fields. */
  readonly fieldErrors: FieldErrors;
  /** The backend's GraphQL error code, when it sent one. */
  readonly code: string | undefined;

  constructor(
    readonly kind: ApiErrorKind,
    message: string,
    options?: ErrorOptions & { fieldErrors?: FieldErrors; code?: string },
  ) {
    super(message, options);
    this.fieldErrors = options?.fieldErrors ?? {};
    this.code = options?.code;
  }
}

const UNEXPECTED = "Something went wrong. Please try again.";

const isMessages = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");

/** The body is outside data: only entries of the expected shape are kept. */
const toFieldErrors = (errors: unknown): FieldErrors =>
  typeof errors === "object" && errors !== null
    ? Object.fromEntries(
        Object.entries(errors).filter((entry): entry is [string, string[]] =>
          isMessages(entry[1]),
        ),
      )
    : {};

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;

  if (error instanceof ClientError) {
    const [first] = error.response.errors ?? [];
    // Outside data, as the field errors are.
    const sent = first?.extensions?.code;
    const code = typeof sent === "string" ? sent : undefined;

    if (code === "UNAUTHORIZED" || error.response.status === 401) {
      return new ApiError("unauthorized", "Sign in to continue.", {
        cause: error,
        code,
      });
    }
    // Without a GraphQL error the body came from something else, e.g. a proxy.
    if (!first || code === "INTERNAL_SERVER_ERROR") {
      return new ApiError("server", UNEXPECTED, { cause: error, code });
    }

    return new ApiError("request", first.message, {
      cause: error,
      code,
      fieldErrors: toFieldErrors(first.extensions?.errors),
    });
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
