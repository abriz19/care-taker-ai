import type { TypedDocumentNode } from "@graphql-typed-document-node/core";
import { parse } from "graphql";
import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "./api-client";
import { shouldRetry, toApiError } from "./api-error";

const document = parse("query Ping { ping }") as TypedDocumentNode<
  { ping: string },
  Record<string, never>
>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const build = (response: () => Promise<Response>, token: string | null) => {
  const fetchMock = vi.fn<typeof fetch>(response);
  const client = createApiClient({
    url: "http://api.test/graphql",
    getToken: () => Promise.resolve(token),
    fetch: fetchMock,
  });

  return { client, fetchMock };
};

const sentAuthorization = (fetchMock: ReturnType<typeof build>["fetchMock"]) =>
  new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("authorization");

describe("createApiClient", () => {
  it("returns the data and sends the token", async () => {
    const { client, fetchMock } = build(
      () => Promise.resolve(json({ data: { ping: "pong" } })),
      "token-1",
    );

    await expect(client.request(document, {})).resolves.toEqual({
      ping: "pong",
    });
    expect(sentAuthorization(fetchMock)).toBe("Bearer token-1");
  });

  it("sends no authorization header when signed out", async () => {
    const { client, fetchMock } = build(
      () => Promise.resolve(json({ data: { ping: "pong" } })),
      null,
    );
    await client.request(document, {});

    expect(sentAuthorization(fetchMock)).toBeNull();
  });

  it.each([
    ["UNAUTHORIZED", "unauthorized", "Sign in to continue."],
    ["NOT_FOUND", "request", "from the API"],
    [
      "INTERNAL_SERVER_ERROR",
      "server",
      "Something went wrong. Please try again.",
    ],
  ])("maps the code %s to a %s error", async (code, kind, message) => {
    const { client } = build(
      () =>
        Promise.resolve(
          json({
            data: null,
            errors: [{ message: "from the API", extensions: { code } }],
          }),
        ),
      null,
    );

    await expect(client.request(document, {})).rejects.toMatchObject({
      name: "ApiError",
      kind,
      message,
    });
  });

  it("reports an unreachable server as a network error", async () => {
    const { client } = build(
      () => Promise.reject(new TypeError("fetch failed")),
      null,
    );

    await expect(client.request(document, {})).rejects.toMatchObject({
      kind: "network",
    });
  });
});

describe("shouldRetry", () => {
  it("retries network failures twice and never a refused request", () => {
    const network = toApiError(new TypeError("fetch failed"));

    expect(shouldRetry(1, network)).toBe(true);
    expect(shouldRetry(2, network)).toBe(false);
    expect(
      shouldRetry(0, Object.assign(network, { kind: "unauthorized" })),
    ).toBe(false);
  });
});
