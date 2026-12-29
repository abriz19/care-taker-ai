import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MAX_PHOTO_BYTES, preparePhoto } from "./prepare-photo";

// jsdom neither decodes pictures nor draws them: these stand in for both.
let picture: { width: number; height: number } | null;
/** How large the JPEG of a drawing comes out. */
let jpegSize: (canvas: HTMLCanvasElement, quality: number) => number;
let calls: string[];
let drawn: { width: number; height: number; quality: number }[];
let canvases: HTMLCanvasElement[];
const createObjectURL = vi.fn(() => "blob:source");
const revokeObjectURL = vi.fn();

class FakeImage {
  naturalWidth = 0;
  naturalHeight = 0;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_url: string) {
    queueMicrotask(() => {
      if (!picture) return this.onerror?.();
      this.naturalWidth = picture.width;
      this.naturalHeight = picture.height;
      this.onload?.();
    });
  }
}

const context = {
  fillStyle: "",
  imageSmoothingQuality: "low",
  fillRect: vi.fn((...area: number[]) => {
    calls.push(`fill ${context.fillStyle} ${area.join(",")}`);
  }),
  drawImage: vi.fn((_image: unknown, ...area: number[]) => {
    calls.push(`draw ${area.join(",")}`);
  }),
};
const getContext = vi.fn();
const toBlob = vi.fn();

const file = new File(["original bytes"], "photo.jpg", { type: "image/jpeg" });
const last = () => drawn.at(-1);

describe("preparePhoto", () => {
  beforeEach(() => {
    picture = { width: 800, height: 600 };
    jpegSize = () => 1000;
    calls = [];
    drawn = [];
    canvases = [];
    getContext.mockImplementation(function (this: HTMLCanvasElement) {
      canvases.push(this);
      return context;
    });
    toBlob.mockImplementation(function (
      this: HTMLCanvasElement,
      done: (blob: Blob | null) => void,
      type: string,
      quality: number,
    ) {
      drawn.push({ width: this.width, height: this.height, quality });
      done(new Blob([new Uint8Array(jpegSize(this, quality))], { type }));
    });
    vi.stubGlobal("Image", FakeImage);
    vi.stubGlobal(
      "URL",
      Object.assign(class extends URL {}, {
        createObjectURL,
        revokeObjectURL,
      }),
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      getContext,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(toBlob);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("draws a small JPEG again instead of passing the file on", async () => {
    const photo = await preparePhoto(file);

    expect(photo).not.toBeNull();
    expect(photo).not.toBe(file);
    expect(photo?.type).toBe("image/jpeg");
    expect(context.drawImage).toHaveBeenCalledOnce();
  });

  it.each([
    ["a wide picture", [8000, 6000], [2048, 1536]],
    ["a tall picture", [3000, 4000], [1536, 2048]],
    ["a thin strip", [10_000, 1], [2048, 1]],
    ["a small picture, not enlarged", [800, 600], [800, 600]],
    ["a single pixel", [1, 1], [1, 1]],
  ])(
    "sizes %s",
    async (_name, [width = 0, height = 0], [toWidth, toHeight]) => {
      picture = { width, height };

      await preparePhoto(file);

      expect(last()).toMatchObject({ width: toWidth, height: toHeight });
    },
  );

  it("paints white below the picture, for transparent parts", async () => {
    await preparePhoto(file);

    expect(calls).toEqual(["fill #fff 0,0,800,600", "draw 0,0,800,600"]);
  });

  it("lowers the quality of a result over 4 MB", async () => {
    jpegSize = (_canvas, quality) =>
      quality > 0.8 ? MAX_PHOTO_BYTES + 1 : MAX_PHOTO_BYTES;

    const photo = await preparePhoto(file);

    expect(photo?.size).toBe(MAX_PHOTO_BYTES);
    expect(drawn).toHaveLength(2);
  });

  it("makes the picture smaller when quality is not enough", async () => {
    picture = { width: 4096, height: 4096 };
    jpegSize = (canvas) => (canvas.width > 1600 ? MAX_PHOTO_BYTES + 1 : 100);

    const photo = await preparePhoto(file);

    expect(photo?.size).toBe(100);
    expect(last()?.width).toBeLessThanOrEqual(1600);
  });

  it("gives nothing when no size is small enough", async () => {
    jpegSize = () => MAX_PHOTO_BYTES + 1;

    await expect(preparePhoto(file)).resolves.toBeNull();
  });

  it("gives nothing for a file the browser cannot open", async () => {
    picture = null;

    await expect(preparePhoto(file)).resolves.toBeNull();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:source");
    expect(context.drawImage).not.toHaveBeenCalled();
  });

  it("gives nothing for a picture without a size", async () => {
    picture = { width: 0, height: 0 };

    await expect(preparePhoto(file)).resolves.toBeNull();
    expect(context.drawImage).not.toHaveBeenCalled();
  });

  it.each([
    ["there is no drawing surface", () => getContext.mockReturnValue(null)],
    [
      "drawing throws",
      () =>
        context.drawImage.mockImplementationOnce(() => {
          throw new Error("out of memory");
        }),
    ],
    [
      "no JPEG comes out",
      () =>
        toBlob.mockImplementation((done: (blob: Blob | null) => void) =>
          done(null),
        ),
    ],
  ])("gives nothing when %s", async (_name, arrange) => {
    arrange();

    await expect(preparePhoto(file)).resolves.toBeNull();
  });

  it("frees the object link and the drawing surface", async () => {
    await preparePhoto(file);

    expect(revokeObjectURL).toHaveBeenCalledWith("blob:source");
    expect(canvases.map((canvas) => canvas.width)).toEqual([0]);
  });
});
