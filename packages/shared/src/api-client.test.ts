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

  const refused = (extensions: Record<string, unknown>) =>
    build(
      () =>
        Promise.resolve(
          json({
            data: null,
            errors: [{ message: "contactName is too long", extensions }],
          }),
        ),
      null,
    ).client.request(document, {});

  it.each([
    ["UNAUTHORIZED", "unauthorized"],
    ["CONFLICT", "request"],
    ["INTERNAL_SERVER_ERROR", "server"],
  ])("keeps the code %s on a %s error", async (code, kind) => {
    await expect(refused({ code })).rejects.toMatchObject({ kind, code });
  });

  it.each([undefined, null, 3, { code: "CONFLICT" }])(
    "has no code when the backend sends %s",
    async (code) => {
      await expect(refused({ code })).rejects.toHaveProperty("code", undefined);
    },
  );

  it("carries the messages per field of a refused request", async () => {
    const errors = {
      contactName: ["contactName is too long"],
      "visitWindows.0.endsAt": ["A visit must end in the future."],
    };

    await expect(
      refused({ code: "UNPROCESSABLE_ENTITY", errors }),
    ).rejects.toMatchObject({ kind: "request", fieldErrors: errors });
  });

  it.each([undefined, null, "contactName", 3])(
    "has no field errors when the backend sends %s",
    async (errors) => {
      await expect(
        refused({ code: "UNPROCESSABLE_ENTITY", errors }),
      ).rejects.toHaveProperty("fieldErrors", {});
    },
  );

  it("drops field errors that are not lists of messages", async () => {
    await expect(
      refused({
        code: "UNPROCESSABLE_ENTITY",
        errors: { a: "text", b: [1], c: ["kept"] },
      }),
    ).rejects.toHaveProperty("fieldErrors", { c: ["kept"] });
  });

  it("reports an unreachable server as a network error", async () => {
    const { client } = build(
      () => Promise.reject(new TypeError("fetch failed")),
      null,
    );

    await expect(client.request(document, {})).rejects.toMatchObject({
      kind: "network",
      code: undefined,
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
