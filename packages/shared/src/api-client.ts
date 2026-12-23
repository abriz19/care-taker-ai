import type { TypedDocumentNode } from "@graphql-typed-document-node/core";
import { GraphQLClient } from "graphql-request";

import { toApiError } from "./api-error";

export interface ApiClientOptions {
  /** Full GraphQL endpoint, e.g. http://localhost:8080/graphql. */
  url: string;
  /** The current Firebase ID token, or null when signed out. */
  getToken: () => Promise<string | null>;
  fetch?: typeof fetch;
}

export interface ApiClient {
  request<TData, TVariables extends object>(
    document: TypedDocumentNode<TData, TVariables>,
    variables: TVariables,
  ): Promise<TData>;
}

export function createApiClient({
  url,
  getToken,
  fetch: customFetch,
}: ApiClientOptions): ApiClient {
  const client = new GraphQLClient(
    url,
    customFetch ? { fetch: customFetch } : {},
  );

  return {
    async request<TData, TVariables extends object>(
      document: TypedDocumentNode<TData, TVariables>,
      variables: TVariables,
    ): Promise<TData> {
      try {
        const token = await getToken();

        return await client.request<TData>({
          document,
          variables,
          requestHeaders: token ? { authorization: `Bearer ${token}` } : {},
        });
      } catch (error) {
        throw toApiError(error);
      }
    },
  };
}
