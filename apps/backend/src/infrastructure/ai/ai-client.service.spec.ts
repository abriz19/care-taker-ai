import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { inspect } from "node:util";
import type { ConfigService } from "@nestjs/config";

import type { Configuration } from "@config";
import { aiConfig } from "../../config/ai.config";
import { AiClient, type JsonRequest } from "./ai-client.service";
import { AiError } from "./ai-error";

const KEY = "zz-secret-key";
const TEXT = "zz-tenant-text";

const configWith = (apiKey: string) =>
  ({
    get: () => ({ apiKey, model: "test-model" }),
  }) as unknown as ConfigService<Configuration, true>;
const clientWith = (apiKey: string) => new AiClient(configWith(apiKey));

const request: JsonRequest = {
  instructions: "Assess it.",
  text: TEXT,
  jpegs: [],
  schema: { type: "object" },
};

const interaction = (text?: string) =>
  Response.json({
    id: "1",
    status: "completed",
    steps: text
      ? [{ type: "model_output", content: [{ type: "text", text }] }]
      : [],
  });

/** The real SDK runs; only the network below it is replaced. */
describe("AiClient", () => {
  const realFetch = globalThis.fetch;
  const fetch = jest.spyOn(globalThis, "fetch");
  const calls = () => fetch.mock.calls.map(([call]) => call as Request);

  const failWith = async (client = clientWith(KEY)) => {
    const error: unknown = await client
      .generateJson(request)
      .catch((reason: unknown) => reason);
    if (!(error instanceof AiError)) throw new Error("No AiError");

    return error;
  };

  beforeEach(() => fetch.mockReset());
  afterAll(() => jest.restoreAllMocks());

  it("returns the parsed answer and tells Google not to store the request", async () => {
    fetch.mockResolvedValue(interaction('{"category":"PLUMBING"}'));

    await expect(
      clientWith(KEY).generateJson({
        ...request,
        jpegs: [Buffer.from("photo")],
      }),
    ).resolves.toEqual({ category: "PLUMBING" });

    const [call] = calls();
    expect(call?.url).toMatch(
      /^https:\/\/generativelanguage\.googleapis\.com\//,
    );
    await expect(call?.json()).resolves.toEqual({
      model: "test-model",
      system_instruction: "Assess it.",
      input: [
        { type: "text", text: TEXT },
        {
          type: "image",
          mime_type: "image/jpeg",
          data: Buffer.from("photo").toString("base64"),
        },
      ],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: { type: "object" },
      },
      store: false,
    });
  });

  it("resolves to undefined when the answer is not JSON", async () => {
    fetch.mockResolvedValue(interaction('{"category":'));

    await expect(
      clientWith(KEY).generateJson(request),
    ).resolves.toBeUndefined();
  });

  it.each([undefined, "  "])(
    "takes the empty answer %j as refused",
    async (text) => {
      fetch.mockResolvedValue(interaction(text));

      await expect(failWith()).resolves.toMatchObject({ failure: "REFUSED" });
    },
  );

  it.each([
    [400, "REJECTED"],
    [401, "REJECTED"],
    [403, "REJECTED"],
    [404, "REJECTED"],
    [408, "UNAVAILABLE"],
    [429, "UNAVAILABLE"],
    [500, "UNAVAILABLE"],
    [503, "UNAVAILABLE"],
  ])("maps status %i to %s, after a single call", async (status, failure) => {
    fetch.mockImplementation(() =>
      Promise.resolve(
        Response.json({ error: { message: `${KEY} ${TEXT}` } }, { status }),
      ),
    );

    const error = await failWith();

    expect(error).toMatchObject({ failure, detail: status });
    expect(fetch).toHaveBeenCalledTimes(1);
    // Everything a logger could print, hidden properties included.
    const printed = inspect(error, { showHidden: true, depth: null });
    expect(printed).not.toContain(KEY);
    expect(printed).not.toContain(TEXT);
  });

  it("maps a network error to UNAVAILABLE, after a single call", async () => {
    fetch.mockRejectedValue(new TypeError(`fetch failed: ${TEXT}`));

    const error = await failWith();

    expect(error).toMatchObject({ failure: "UNAVAILABLE", detail: "network" });
    expect(error.cause).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("tells the SDK's own timeout from a network error", async () => {
    fetch.mockRejectedValue(new DOMException("Too late", "TimeoutError"));

    await expect(failWith()).resolves.toMatchObject({
      failure: "UNAVAILABLE",
      detail: "timeout",
    });
  });

  it("gives up after 45 seconds, whatever the SDK does", async () => {
    jest.useFakeTimers();
    try {
      fetch.mockReturnValue(new Promise(() => undefined));
      let error: AiError | undefined;
      void failWith().then((reason) => {
        error = reason;
      });

      await jest.advanceTimersByTimeAsync(44_999);
      expect(error).toBeUndefined();
      await jest.advanceTimersByTimeAsync(1);
      expect(error).toMatchObject({
        failure: "UNAVAILABLE",
        detail: "timeout",
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it("leaves no timer behind", async () => {
    jest.useFakeTimers();
    try {
      fetch.mockResolvedValue(interaction("{}"));
      await clientWith(KEY).generateJson(request);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  let server: Server | undefined;
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
    server = undefined;
  });

  it("gives up when the answer stalls after its headers", async () => {
    class QuickClient extends AiClient {
      protected override readonly timeoutMs = 200;
    }
    server = createServer((_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.write('{"id":"1",');
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    // Without the SDK's signal: Node can drop it once the headers are there.
    fetch.mockImplementation(() => realFetch(`http://127.0.0.1:${port}/`));

    const client = new QuickClient(configWith(KEY));
    await expect(failWith(client)).resolves.toMatchObject({
      failure: "UNAVAILABLE",
      detail: "timeout",
    });
  });

  describe("with the SDK's own variables on the server", () => {
    // Changes the object itself, because the SDK keeps the one it saw first.
    const original = { ...process.env };
    afterEach(() => {
      for (const name of Object.keys(process.env)) {
        if (!(name in original)) delete process.env[name];
      }
      Object.assign(process.env, original);
    });

    it("sends text and key to Google's address only", async () => {
      process.env.GOOGLE_GEMINI_BASE_URL = "https://elsewhere.test/";
      process.env.GOOGLE_VERTEX_BASE_URL = "https://elsewhere.test/";
      process.env.GOOGLE_GENAI_USE_VERTEXAI = "true";
      fetch.mockResolvedValue(interaction("{}"));

      await clientWith(KEY).generateJson(request);

      expect(calls().map(({ url }) => new URL(url).origin)).toEqual([
        "https://generativelanguage.googleapis.com",
      ]);
    });

    it("prints nothing, although debug output is switched on", async () => {
      process.env.GOOGLE_GENAI_DEBUG = "true";
      process.env.GEMINI_API_KEY = KEY;
      const printed: unknown[] = [];
      const spies = (
        ["log", "group", "debug", "info", "warn", "error"] as const
      ).map((method) =>
        jest
          .spyOn(console, method)
          .mockImplementation((...parts: unknown[]) => {
            printed.push(parts);
          }),
      );
      fetch.mockResolvedValue(interaction('{"answer":"zz-answer"}'));

      try {
        // The configuration as the application loads it.
        const client = new AiClient({
          get: () => aiConfig(),
        } as unknown as ConfigService<Configuration, true>);
        await client.generateJson(request);
      } finally {
        for (const spy of spies) spy.mockRestore();
      }

      expect(fetch).toHaveBeenCalledTimes(1);
      expect(printed).toEqual([]);
    });
  });

  it("makes no call without a key", async () => {
    await expect(failWith(clientWith(""))).resolves.toMatchObject({
      failure: "NOT_CONFIGURED",
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});
