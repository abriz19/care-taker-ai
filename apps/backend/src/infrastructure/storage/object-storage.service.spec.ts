import { createHash, createVerify, generateKeyPairSync } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";
import { Logger, ServiceUnavailableException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import type * as Gcs from "@google-cloud/storage";

import type { Configuration } from "@config";
import { storageConfig } from "../../config/storage.config";
import { MAX_DOWNLOAD_BYTES, ObjectStorage } from "./object-storage.service";

const BUCKET = "test-bucket";
const EMAIL = "signer@test-project.iam.gserviceaccount.com";
const MESSAGE = "Photo uploads are not available.";
const SERVER_TEXT = "zz-text-from-the-server";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

const configWith = (bucket: string) =>
  ({
    get: () => ({ bucket }),
  }) as unknown as ConfigService<Configuration, true>;

/**
 * What the package gets from node-fetch, built on node:http, because Jest
 * cannot run the dynamic import that loads node-fetch. The body is a Node
 * stream that nothing decompresses, as the package asks of node-fetch.
 */
async function testFetch(url: unknown, init: RequestInit): Promise<unknown> {
  const target = new URL(String(url));
  if (target.hostname !== "127.0.0.1") throw new Error("Left the test server");

  const call = httpRequest(target, {
    method: init.method ?? "GET",
    headers: Object.fromEntries(new Headers(init.headers)),
    signal: init.signal ?? undefined,
  });
  call.end(init.body as string | undefined);
  const [response] = (await once(call, "response")) as [IncomingMessage];
  const text = async () => {
    const chunks: Buffer[] = [];
    for await (const chunk of response) chunks.push(chunk as Buffer);

    return Buffer.concat(chunks).toString();
  };

  return {
    status: response.statusCode,
    statusText: response.statusMessage,
    headers: new Headers(response.headers as Record<string, string>),
    body: response,
    text,
    arrayBuffer: async () => Buffer.from(await text()),
  };
}

let endpoint = "";

/** The real package runs; its address and the network below it are replaced. */
class TestStorage extends ObjectStorage {
  protected override createStorage(options: Gcs.StorageOptions): Gcs.Storage {
    const storage = super.createStorage({ ...options, apiEndpoint: endpoint });
    const { authClient, gaxiosInstance } = storage.storageTransport;
    // Signs the token itself, so no request goes to Google for one.
    authClient.useJWTAccessWithScope = true;
    gaxiosInstance.defaults.fetchImplementation = testFetch as typeof fetch;

    return storage;
  }
}

class QuickStorage extends TestStorage {
  protected override readonly timeoutMs = 300;
}

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

const answer =
  (status: number, body: unknown, headers: Record<string, string> = {}) =>
  (_request: IncomingMessage, response: ServerResponse) => {
    const isBytes = Buffer.isBuffer(body);
    response.writeHead(status, {
      "content-type": isBytes ? "application/octet-stream" : "application/json",
      ...headers,
    });
    response.end(isBytes ? body : JSON.stringify(body));
  };
const fail = (status: number) =>
  answer(status, { error: { code: status, message: SERVER_TEXT } });
const never: Handler = () => undefined;
const stall: Handler = (_request, response) => {
  response.writeHead(200);
  response.write("half");
};
const breakOff: Handler = (_request, response) => {
  response.writeHead(200, { "content-length": "100" });
  response.write("half", () => response.destroy());
};

describe("ObjectStorage", () => {
  const original = { ...process.env };
  let directory: string;
  let server: Server;
  let handler: Handler;
  let requests: IncomingMessage[] = [];
  let logged: unknown[] = [];

  beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), "storage-spec-"));
    writeFileSync(
      join(directory, "key.json"),
      JSON.stringify({
        type: "service_account",
        project_id: "test-project",
        client_email: EMAIL,
        private_key: privateKey,
      }),
    );
    server = createServer((request, response) => {
      requests.push(request);
      handler(request, response);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  beforeEach(() => {
    requests = [];
    logged = [];
    handler = fail(500);
    // No test may find the credentials of the machine it runs on.
    process.env.GOOGLE_APPLICATION_CREDENTIALS = join(directory, "key.json");
    for (const method of ["log", "warn", "error", "debug"] as const) {
      jest
        .spyOn(Logger.prototype, method)
        .mockImplementation((...parts: unknown[]) => {
          logged.push(...parts);
        });
    }
  });

  afterEach(() => {
    server.closeAllConnections();
    jest.restoreAllMocks();
    // Changes the object itself, because the package may have kept it.
    for (const name of Object.keys(process.env)) {
      if (!(name in original)) delete process.env[name];
    }
    Object.assign(process.env, original);
  });

  afterAll(() => {
    server.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const storage = () => new TestStorage(configWith(BUCKET));
  const quickStorage = () => new QuickStorage(configWith(BUCKET));
  /** The signing tests run the client as the application does. */
  const signer = () => new ObjectStorage(configWith(BUCKET));

  const expectUnavailable = async (call: Promise<unknown>) => {
    const error: unknown = await call.catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect(error).toMatchObject({ message: MESSAGE });
    expect((error as Error).cause).toBeUndefined();
  };

  const calls: [string, (client: ObjectStorage) => Promise<unknown>][] = [
    ["createUploadUrl", (client) => client.createUploadUrl("a", "b", 1)],
    ["createDownloadUrl", (client) => client.createDownloadUrl("a")],
    ["copy", (client) => client.copy("a", "b")],
    ["inspect", (client) => client.inspect("a")],
    ["download", (client) => client.download("a")],
  ];

  describe("without a bucket", () => {
    it.each(calls)("refuses %s without a request or a log", async (_, call) => {
      await expectUnavailable(call(new TestStorage(configWith(""))));

      expect(requests).toEqual([]);
      expect(logged).toEqual([]);
    });
  });

  it("is created without building the package's client", () => {
    process.env.GOOGLE_APPLICATION_CREDENTIALS = join(
      directory,
      "missing.json",
    );
    const create = jest.spyOn(
      ObjectStorage.prototype as unknown as { createStorage: () => unknown },
      "createStorage",
    );

    expect(() => signer()).not.toThrow();
    expect(create).not.toHaveBeenCalled();
  });

  it("reports credentials it cannot read as unavailable", async () => {
    process.env.GOOGLE_APPLICATION_CREDENTIALS = join(
      directory,
      "missing.json",
    );

    await expectUnavailable(signer().createDownloadUrl("uploads/1"));
    expect(logged).toEqual([
      {
        message: "A storage operation failed",
        operation: "createDownloadUrl",
        kind: "ENOENT",
      },
    ]);
  });

  /** Rebuilds what Google would check, from the link and the sent headers. */
  const isSignedFor = (
    link: URL,
    method: string,
    headers: Record<string, string>,
  ) => {
    const query = [...link.searchParams]
      .filter(([name]) => name !== "X-Goog-Signature")
      .map((pair) => pair.map(encodeURIComponent).join("="))
      .sort()
      .join("&");
    const all: Record<string, string> = { ...headers, host: link.host };
    const names = Object.keys(all).sort();
    const canonical = [
      method,
      link.pathname,
      query,
      names.map((name) => `${name}:${all[name]}\n`).join(""),
      names.join(";"),
      "UNSIGNED-PAYLOAD",
    ].join("\n");
    const date = link.searchParams.get("X-Goog-Date") ?? "";
    const toSign = [
      "GOOG4-RSA-SHA256",
      date,
      `${date.slice(0, 8)}/auto/storage/goog4_request`,
      createHash("sha256").update(canonical).digest("hex"),
    ].join("\n");

    return createVerify("RSA-SHA256")
      .update(toSign)
      .verify(
        publicKey,
        link.searchParams.get("X-Goog-Signature") ?? "",
        "hex",
      );
  };

  const signedAt = (link: URL) =>
    Date.parse(
      (link.searchParams.get("X-Goog-Date") ?? "").replace(
        /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/,
        "$1-$2-$3T$4:$5:$6Z",
      ),
    );

  it("signs an upload link for one type, a size range and 10 minutes", async () => {
    const before = Date.now();

    const upload = await signer().createUploadUrl(
      "uploads/user/photo 1",
      "image/jpeg",
      4_000_000,
    );

    const link = new URL(upload.url);
    expect(link.origin).toBe("https://storage.googleapis.com");
    expect(link.pathname).toBe(`/${BUCKET}/uploads/user/photo%201`);
    expect(Object.fromEntries(link.searchParams)).toMatchObject({
      "X-Goog-Algorithm": "GOOG4-RSA-SHA256",
      "X-Goog-Expires": "600",
      "X-Goog-SignedHeaders": "content-type;host;x-goog-content-length-range",
    });
    expect(link.searchParams.get("X-Goog-Credential")).toContain(EMAIL);
    expect(upload.headers).toEqual([
      { name: "Content-Type", value: "image/jpeg" },
      { name: "x-goog-content-length-range", value: "1,4000000" },
    ]);
    const signed = {
      "content-type": "image/jpeg",
      "x-goog-content-length-range": "1,4000000",
    };
    expect(isSignedFor(link, "PUT", signed)).toBe(true);
    expect(
      isSignedFor(link, "PUT", {
        ...signed,
        "x-goog-content-length-range": "1,9000000",
      }),
    ).toBe(false);
    expect(upload.expiresAt.getTime()).toBe(signedAt(link) + 600_000);
    expect(signedAt(link)).toBeGreaterThan(before - 1_000);
    expect(signedAt(link)).toBeLessThanOrEqual(Date.now());
  });

  it("signs a download link for 10 minutes", async () => {
    const link = new URL(await signer().createDownloadUrl("photos/1"));

    expect(link.origin).toBe("https://storage.googleapis.com");
    expect(link.pathname).toBe(`/${BUCKET}/photos/1`);
    expect(link.searchParams.get("X-Goog-Expires")).toBe("600");
    expect(link.searchParams.get("X-Goog-SignedHeaders")).toBe("host");
    expect(isSignedFor(link, "GET", {})).toBe(true);
  });

  it("fixes in the download link that a photo is shown, not saved", async () => {
    const link = new URL(await signer().createDownloadUrl("photos/1"));

    expect(link.searchParams.get("response-content-type")).toBe("image/jpeg");
    expect(link.searchParams.get("response-content-disposition")).toBe(
      "inline",
    );
    link.searchParams.set("response-content-disposition", "attachment");
    expect(isSignedFor(link, "GET", {})).toBe(false);
  });

  it("copies an object with metadata of its own and none of the source", async () => {
    const chunks: Buffer[] = [];
    handler = (request, response) => {
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        answer(200, { done: true, resource: { name: "photos/1" } })(
          request,
          response,
        );
      });
    };

    await expect(storage().copy("uploads/1", "photos/1")).resolves.toBe(true);

    expect(JSON.parse(Buffer.concat(chunks).toString())).toEqual({
      contentType: "image/jpeg",
      contentDisposition: "inline",
      cacheControl: "private",
      contentEncoding: null,
      contentLanguage: null,
      customTime: null,
      metadata: null,
    });
    expect(requests[0]?.headers["content-type"]).toBe("application/json");
  });

  it("gives up on a copy that Google has not finished, instead of going on without the metadata", async () => {
    handler = (request, response) => {
      const isFirst = !request.url?.includes("rewriteToken");
      answer(
        200,
        isFirst ? { done: false, rewriteToken: "t" } : { done: true },
      )(request, response);
    };

    await expectUnavailable(storage().copy("uploads/1", "photos/1"));
    expect(requests).toHaveLength(1);
    expect(logged).toEqual([
      expect.objectContaining({ kind: "UnfinishedCopyError" }),
    ]);
  });

  it("copies an object with one request", async () => {
    handler = answer(200, { done: true, resource: { name: "photos/1" } });

    await expect(storage().copy("uploads/1", "photos/1")).resolves.toBe(true);
    expect(requests.map(({ method, url }) => [method, url])).toEqual([
      [
        "POST",
        `/storage/v1/b/${BUCKET}/o/uploads%2F1/rewriteTo/b/${BUCKET}/o/photos%2F1`,
      ],
    ]);
  });

  it("answers false when the source to copy does not exist", async () => {
    handler = fail(404);

    await expect(storage().copy("uploads/1", "photos/1")).resolves.toBe(false);
    expect(logged).toEqual([]);
  });

  it.each([403, 500, 503])(
    "gives up on a copy answered with %i, after one request",
    async (status) => {
      handler = fail(status);

      await expectUnavailable(storage().copy("uploads/1", "photos/1"));

      expect(requests).toHaveLength(1);
      expect(logged).toEqual([
        {
          message: "A storage operation failed",
          operation: "copy",
          kind: "http",
          status,
        },
      ]);
      const printed = inspect(logged, { showHidden: true, depth: null });
      expect(printed).not.toContain(SERVER_TEXT);
      expect(printed).not.toContain("Bearer");
    },
  );

  const object =
    (bytes: Buffer): Handler =>
    (request, response) => {
      const url = new URL(request.url ?? "", endpoint);
      if (url.searchParams.get("alt") !== "media") {
        answer(200, { size: String(bytes.length) })(request, response);
      } else if (request.headers.range) {
        answer(206, bytes.subarray(0, 16))(request, response);
      } else {
        answer(200, bytes)(request, response);
      }
    };

  it("reads the size and the first 16 bytes only", async () => {
    handler = object(Buffer.from("0123456789abcdefghij"));

    await expect(storage().inspect("photos/1")).resolves.toEqual({
      sizeBytes: 20,
      firstBytes: Buffer.from("0123456789abcdef"),
    });
    expect(requests.map(({ headers }) => headers.range)).toEqual([
      undefined,
      "bytes=0-15",
    ]);
  });

  it("asks for no bytes of an empty object", async () => {
    handler = object(Buffer.alloc(0));

    await expect(storage().inspect("photos/1")).resolves.toEqual({
      sizeBytes: 0,
      firstBytes: Buffer.alloc(0),
    });
    expect(requests).toHaveLength(1);
  });

  it("stops at 16 bytes when the server ignores the range", async () => {
    handler = (request, response) => {
      if (!request.headers.range) {
        answer(200, { size: "64" })(request, response);
        return;
      }
      // Sends more than was asked for, and never ends.
      response.writeHead(200);
      response.write(Buffer.alloc(64, "a"));
    };

    await expect(quickStorage().inspect("photos/1")).resolves.toMatchObject({
      firstBytes: Buffer.alloc(16, "a"),
    });
  });

  it("downloads an object", async () => {
    const bytes = Buffer.alloc(100_000, 7);
    handler = object(bytes);

    await expect(storage().download("photos/1")).resolves.toEqual(bytes);
  });

  it("downloads an object of exactly the maximum", async () => {
    handler = object(Buffer.alloc(MAX_DOWNLOAD_BYTES));

    await expect(storage().download("photos/1")).resolves.toHaveLength(
      MAX_DOWNLOAD_BYTES,
    );
  });

  it("refuses to download more than the maximum", async () => {
    handler = object(Buffer.alloc(MAX_DOWNLOAD_BYTES + 1));

    await expectUnavailable(storage().download("photos/1"));
    expect(logged).toEqual([
      expect.objectContaining({ kind: "TooLargeError" }),
    ]);
  });

  it("hands out the stored bytes of a compressed object", async () => {
    // Unpacking would let a small upload fill the memory.
    const stored = Buffer.from("not really gzip");
    handler = answer(200, stored, { "content-encoding": "gzip" });

    await expect(storage().download("photos/1")).resolves.toEqual(stored);
  });

  const reads = calls.slice(2);

  it.each(reads.slice(1))("reports %s of a missing object", async (_, call) => {
    handler = fail(404);

    await expectUnavailable(call(storage()));
  });

  it.each(reads)("gives up on %s answered with 403", async (_, call) => {
    handler = fail(403);

    await expectUnavailable(call(storage()));
    expect(requests).toHaveLength(1);
    expect(logged).toEqual([
      expect.objectContaining({ kind: "http", status: 403 }),
    ]);
  });

  it.each(reads)("gives up on %s answered with 500", async (_, call) => {
    handler = fail(500);

    await expectUnavailable(call(storage()));
    expect(requests).toHaveLength(1);
  });

  it.each(reads)("gives up on %s without an answer", async (_, call) => {
    handler = never;

    await expectUnavailable(call(quickStorage()));
    expect(logged).toEqual([expect.objectContaining({ kind: "TimeoutError" })]);
  });

  it("gives up on a download that stalls", async () => {
    handler = stall;

    await expectUnavailable(quickStorage().download("photos/1"));
    expect(logged).toEqual([expect.objectContaining({ kind: "TimeoutError" })]);
  });

  it("reports a download that breaks off", async () => {
    handler = breakOff;

    await expectUnavailable(storage().download("photos/1"));
    expect(logged).toEqual([
      expect.not.objectContaining({ kind: "TimeoutError" }),
    ]);
  });

  it("gives up on a signature that never comes", async () => {
    class Hanging extends ObjectStorage {
      protected override readonly timeoutMs = 100;
      protected override createStorage(
        options: Gcs.StorageOptions,
      ): Gcs.Storage {
        const client = super.createStorage(options);
        client.storageTransport.authClient.getCredentials = () =>
          new Promise<never>(() => undefined);

        return client;
      }
    }

    await expectUnavailable(
      new Hanging(configWith(BUCKET)).createUploadUrl("a", "image/jpeg", 1),
    );
  });

  it("waits 10 seconds, not less and not more", async () => {
    handler = never;
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"] });
    try {
      let isDone = false;
      const call = storage()
        .copy("a", "b")
        .catch(() => (isDone = true));

      await jest.advanceTimersByTimeAsync(9_999);
      expect(isDone).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      await call;
      expect(isDone).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it("ignores the package's variable for another address", async () => {
    process.env.STORAGE_EMULATOR_HOST = "http://elsewhere.test";
    storageConfig();

    const link = await signer().createDownloadUrl("photos/1");

    expect(new URL(link).origin).toBe("https://storage.googleapis.com");
  });

  it("prints nothing, although debug output is switched on", async () => {
    process.env.GOOGLE_SDK_NODE_LOGGING = "all";
    const printed: unknown[] = [];
    for (const method of ["log", "debug", "info", "warn", "error"] as const) {
      jest.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
        printed.push(parts);
      });
    }
    handler = object(Buffer.from("photo"));
    storageConfig();
    // The package reads the variable when it is loaded, so load it anew.
    jest.resetModules();

    await expect(storage().download("photos/1")).resolves.toHaveLength(5);

    // Only its own: the call of an earlier test that gave up can arrive late.
    const own = requests.filter(({ url }) => url?.includes("photos%2F1"));
    expect(own).toHaveLength(1);
    expect(printed).toEqual([]);
  });
});
