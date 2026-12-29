import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  UPLOAD_TIME_LIMIT,
  uploadPhoto,
  type PhotoUpload,
} from "./upload-photo";

const upload: PhotoUpload = {
  uploadId: "upload-1",
  url: "https://storage.test/uploads/one?X-Goog-Signature=secret",
  headers: [
    { name: "content-type", value: "image/jpeg" },
    { name: "x-goog-content-length-range", value: "1,4194304" },
  ],
  expiresAt: "2030-01-01T09:10:00.000Z",
};
const photo = new Blob(["jpeg"], { type: "image/jpeg" });
const fetchStandIn = vi.fn<typeof fetch>();
/** A connection that says nothing until it is aborted. */
const silent: typeof fetch = (_url, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () =>
      reject(new DOMException("aborted", "AbortError")),
    );
  });
const send = (signal = new AbortController().signal) =>
  uploadPhoto(upload, photo, signal);
const sentSignal = () => fetchStandIn.mock.calls[0]?.[1]?.signal;

describe("uploadPhoto", () => {
  beforeEach(() => {
    fetchStandIn.mockReset();
    fetchStandIn.mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchStandIn);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("puts the photo to the link with its headers and nothing else", async () => {
    await expect(send()).resolves.toBe(true);

    expect(fetchStandIn).toHaveBeenCalledOnce();
    const [url, init] = fetchStandIn.mock.calls[0] ?? [];
    expect(url).toBe(upload.url);
    expect(init).toMatchObject({
      method: "PUT",
      credentials: "omit",
      body: photo,
    });
    expect(init?.headers).toEqual([
      ["content-type", "image/jpeg"],
      ["x-goog-content-length-range", "1,4194304"],
    ]);
  });

  it.each([
    [
      "the storage refuses",
      () => Promise.resolve(new Response("no", { status: 403 })),
    ],
    [
      "the connection fails",
      () => Promise.reject(new TypeError(`Failed to fetch ${upload.url}`)),
    ],
  ])("says false, and logs nothing, when %s", async (_name, answer) => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map(
      (level) => vi.spyOn(console, level),
    );
    fetchStandIn.mockImplementation(answer);

    await expect(send()).resolves.toBe(false);
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });

  it("gives up after the time limit", async () => {
    vi.useFakeTimers();
    fetchStandIn.mockImplementation(silent);
    const result = send();

    await vi.advanceTimersByTimeAsync(UPLOAD_TIME_LIMIT - 1);
    expect(sentSignal()?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    await expect(result).resolves.toBe(false);
  });

  it("stops when the caller aborts", async () => {
    fetchStandIn.mockImplementation(silent);
    const controller = new AbortController();
    const result = send(controller.signal);

    controller.abort();

    await expect(result).resolves.toBe(false);
    expect(sentSignal()?.aborted).toBe(true);
  });

  it("sends nothing when already aborted", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(send(controller.signal)).resolves.toBe(false);
    expect(fetchStandIn).not.toHaveBeenCalled();
  });
});
