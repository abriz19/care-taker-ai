import "reflect-metadata";

import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import type { ConfigService } from "@nestjs/config";
import type { HttpAdapterHost } from "@nestjs/core";
import { NEVER } from "rxjs";

import type { Configuration } from "@config";
import { AiClient } from "@infrastructure/ai";
import { RequestPhotosService } from "../src/modules/maintenance-request/services/request-photos.service";
import { TriageQueue } from "../src/modules/maintenance-request/worker/triage-queue.service";
import { TriageWorker } from "../src/modules/maintenance-request/worker/triage-worker.service";
import {
  aiConfigWith,
  createHarness,
  inputFor,
} from "./maintenance-request.fixtures";

const ANSWER = JSON.stringify({
  category: "PLUMBING",
  urgency: "ROUTINE",
  confidence: "HIGH",
  hazards: [],
  suspectedCause: "A worn washer.",
  safetyConcerns: [],
  questions: [],
});

/** Far shorter than the real 45 seconds, which the unit test of the client pins. */
class QuickClient extends AiClient {
  protected override readonly timeoutMs = 500;
}

/**
 * The real client and SDK, the real worker and PostgreSQL, against a local
 * server that stands in for Google. Nothing here can reach Google.
 */
describe("triage with the real AI client", () => {
  const stalling = randomUUID();
  /** What the stand-in received. */
  const received: { headers: string; body: string }[] = [];
  const standIn = createServer((request, response) => {
    void text(request).then((body) => {
      received.push({ headers: JSON.stringify(request.headers), body });
      response.writeHead(200, { "content-type": "application/json" });
      // The headers and a part of the body, and then nothing more.
      if (body.includes(stalling)) return void response.write('{"id":"1",');
      response.end(
        JSON.stringify({
          id: "1",
          status: "completed",
          steps: [
            {
              type: "model_output",
              content: [{ type: "text", text: ANSWER }],
            },
          ],
        }),
      );
    });
  });

  /** The addresses the SDK asked for. Its address is fixed, so `fetch` is replaced. */
  const addresses: string[] = [];
  const realFetch = globalThis.fetch;
  const fetch = jest.spyOn(globalThis, "fetch");

  const ai = new QuickClient({
    get: () => ({ apiKey: "made-up-key", model: "test-model" }),
  } as unknown as ConfigService<Configuration, true>);
  const harness = createHarness(false, ai);
  let worker: TriageWorker | undefined;

  beforeAll(async () => {
    standIn.listen(0, "127.0.0.1");
    await once(standIn, "listening");
    const { port } = standIn.address() as AddressInfo;
    fetch.mockImplementation(async (input) => {
      const call = input as Request;
      addresses.push(call.url);

      // Without the SDK's signal: Node can drop it once the headers are there.
      return realFetch(`http://127.0.0.1:${port}/`, {
        method: call.method,
        headers: call.headers,
        body: await call.text(),
      });
    });
    await harness.start();
  });
  afterEach(async () => {
    await worker?.onModuleDestroy();
    await harness.cleanUp();
  });
  afterAll(async () => {
    await harness.stop();
    jest.restoreAllMocks();
    standIn.closeAllConnections();
    standIn.close();
  });

  it("ends a call that stalls after its headers, assesses the next request, and sends no contact data or address", async () => {
    const home = await harness.household("House A");
    const stalled = await harness.submit(home.tenant, home.unit, {
      description: `The tap drips. ${stalling}`,
    });
    const next = await harness.submit(home.tenant, home.unit, {
      description: "The door sticks.",
    });
    const stored = (id: string) =>
      harness.prisma().maintenanceRequest.findUniqueOrThrow({
        where: { id },
        include: { tasks: true },
      });

    worker = new TriageWorker(
      harness.get(TriageQueue),
      ai,
      harness.get(RequestPhotosService),
      { listen$: NEVER } as unknown as HttpAdapterHost,
      aiConfigWith(),
    );
    worker.start();
    const end = Date.now() + 4_000;
    while ((await stored(next.id)).status !== "READY_FOR_DISPATCH") {
      if (Date.now() > end) throw new Error("The worker did not go on");
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    await expect(stored(stalled.id)).resolves.toMatchObject({
      status: "TRIAGING",
      reviewReason: null,
      tasks: [{ attempts: 1, completedAt: null, lockedUntil: null }],
    });
    expect(received).toHaveLength(2);
    expect(received[0]?.body).toContain(stalling);
    expect(received[1]?.body).toContain("The door sticks.");
    for (const { body } of received) {
      expect(JSON.parse(body)).toMatchObject({ store: false });
    }
    expect(addresses.map((address) => new URL(address).origin)).toEqual([
      "https://generativelanguage.googleapis.com",
      "https://generativelanguage.googleapis.com",
    ]);
    const { contactName, contactPhone, contactEmail, accessInstructions } =
      inputFor(home.unit);
    const everything = JSON.stringify([addresses, received]);
    for (const secret of [
      contactName,
      contactPhone,
      contactEmail,
      accessInstructions,
      "Secret Street",
      "House A",
      "Unit 1",
      home.tenant,
    ]) {
      expect(everything).not.toContain(secret);
    }
  });
});
