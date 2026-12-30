import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@abriz/shared";

import { UPLOAD_TIME_LIMIT, type PhotoUpload } from "~/utils/upload-photo";
import { PhotoField } from "./PhotoField";
import { usePhotoUploads } from "./PhotoUploads";

const fake = vi.hoisted(() => ({
  prepare: vi.fn<(file: Blob) => Promise<Blob | null>>(),
}));
// jsdom cannot draw; prepare-photo has tests of its own.
vi.mock("~/utils/prepare-photo", () => ({ preparePhoto: fake.prepare }));

const fetchStandIn = vi.fn<typeof fetch>();
const requestUpload = vi.fn<() => Promise<PhotoUpload>>();
const revokeObjectURL = vi.fn();
const onSubmit = vi.fn();

let links = 0;
let previews = 0;
const newLink = (): Promise<PhotoUpload> => {
  links += 1;

  return Promise.resolve({
    uploadId: `upload-${links}`,
    url: `https://storage.test/${links}?X-Goog-Signature=secret`,
    headers: [{ name: "content-type", value: "image/jpeg" }],
    expiresAt: "2030-01-01T09:10:00.000Z",
  });
};
const stored = () => Promise.resolve(new Response(null, { status: 200 }));
const refused = () => Promise.resolve(new Response(null, { status: 403 }));
/** A connection that says nothing until it is aborted. */
const silent: typeof fetch = (_url, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () =>
      reject(new DOMException("aborted", "AbortError")),
    );
  });
/** An answer that a test gives when it wants to. */
function held<Value>() {
  let give: (value: Value) => void = () => undefined;
  const promise = new Promise<Value>((resolve) => {
    give = resolve;
  });

  return { promise, give };
}

function Form() {
  const uploads = usePhotoUploads(requestUpload);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <PhotoField uploads={uploads} />
      <output data-testid="ids">{uploads.readyIds.join(",")}</output>
      <output data-testid="flags">
        {`busy:${uploads.isBusy} failed:${uploads.hasFailed}`}
      </output>
      <button type="submit">Send request</button>
    </form>
  );
}

const input = () =>
  screen.getByLabelText<HTMLInputElement>("Photos (optional)");
const choose = async (...names: string[]) => {
  await act(async () => {
    fireEvent.change(input(), {
      target: {
        files: names.map(
          (name) => new File(["x"], name, { type: "image/jpeg" }),
        ),
      },
    });
    await Promise.resolve();
  });
};
const ids = () => screen.getByTestId("ids").textContent;
const flags = () => screen.getByTestId("flags").textContent;
const rows = () => screen.queryAllByRole("listitem");
const row = (index: number) => {
  const element = rows()[index];
  if (!element) throw new Error(`There is no photo ${index + 1}.`);

  return within(element);
};
const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const press = async (name: string) => {
  await act(async () => {
    fireEvent.click(button(name));
    await Promise.resolve();
  });
};
const announced = () =>
  screen.getAllByRole("status").map((element) => element.textContent);
const describedBy = (element: HTMLElement) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent);
const settled = (expected: string) =>
  vi.waitFor(() => expect(flags()).toBe(expected));
const DONE = "busy:false failed:false";
const FAILED = "busy:false failed:true";

describe("the photo field", () => {
  beforeEach(() => {
    links = 0;
    previews = 0;
    vi.resetAllMocks();
    fake.prepare.mockImplementation(() =>
      Promise.resolve(new Blob(["jpeg"], { type: "image/jpeg" })),
    );
    requestUpload.mockImplementation(newLink);
    fetchStandIn.mockImplementation(stored);
    vi.stubGlobal("fetch", fetchStandIn);
    vi.stubGlobal(
      "URL",
      Object.assign(class extends URL {}, {
        createObjectURL: () => `blob:preview-${++previews}`,
        revokeObjectURL,
      }),
    );
    render(<Form />);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("takes pictures from the camera or files, several at once", () => {
    expect(input().type).toBe("file");
    expect(input().accept).toBe("image/*");
    expect(input().multiple).toBe(true);
    expect(input().hasAttribute("capture")).toBe(false);
    expect(describedBy(input()).join()).toContain("Up to 3");
  });

  it("shows a photo being prepared, uploading and ready", async () => {
    const prepared = held<Blob | null>();
    const answer = held<Response>();
    fake.prepare.mockImplementation(() => prepared.promise);
    fetchStandIn.mockImplementation(() => answer.promise);

    await choose("tap.jpg");
    expect(row(0).getByText("Photo 1: tap.jpg")).toBeTruthy();
    expect(row(0).getByText("Being prepared…")).toBeTruthy();
    expect(flags()).toBe("busy:true failed:false");

    await act(async () => {
      prepared.give(new Blob(["jpeg"], { type: "image/jpeg" }));
      await prepared.promise;
    });
    expect(row(0).getByText("Uploading…")).toBeTruthy();
    expect(row(0).getByRole("img").getAttribute("src")).toBe("blob:preview-1");
    expect(ids()).toBe("");

    await act(async () => {
      answer.give(new Response(null, { status: 200 }));
      await answer.promise;
    });
    await settled(DONE);
    expect(row(0).getByText("Ready")).toBeTruthy();
    expect(ids()).toBe("upload-1");
    expect(announced()).toContain("Photo 1 is ready.");
  });

  it("can be chosen again after the choice", async () => {
    await choose("tap.jpg");

    expect(input().value).toBe("");
  });

  it("refuses a fourth photo with a sentence", async () => {
    await choose("a.jpg", "b.jpg");
    await choose("c.jpg", "d.jpg");

    expect(rows()).toHaveLength(3);
    expect(announced()).toContain(
      "You can add up to 3 photos. Not added: d.jpg.",
    );
    await settled(DONE);
    expect(ids()).toBe("upload-1,upload-2,upload-3");

    await press("Remove photo 1");
    expect(announced().join()).not.toContain("Not added");
  });

  it("prepares one photo at a time", async () => {
    const first = held<Blob | null>();
    fake.prepare.mockImplementationOnce(() => first.promise);

    await choose("a.jpg", "b.jpg");
    expect(fake.prepare).toHaveBeenCalledOnce();

    await act(async () => {
      first.give(new Blob(["jpeg"]));
      await first.promise;
    });
    await settled(DONE);
    expect(fake.prepare).toHaveBeenCalledTimes(2);
  });

  it("says that a file cannot be opened and offers no retry", async () => {
    fake.prepare.mockResolvedValueOnce(null);

    await choose("text.jpg");

    await settled(FAILED);
    const problem =
      "This file could not be opened as a photo. Choose another one.";
    expect(row(0).getByText(problem)).toBeTruthy();
    expect(row(0).queryByRole("button", { name: /Try again/ })).toBeNull();
    expect(describedBy(button("Remove photo 1"))).toEqual([problem]);
    expect(requestUpload).not.toHaveBeenCalled();
    expect(announced()).toContain(`Photo 1 failed. ${problem}`);
  });

  it("gets a new link when a photo is tried again", async () => {
    fetchStandIn.mockImplementationOnce(refused);

    await choose("tap.jpg");
    await settled(FAILED);
    expect(row(0).getByText("The upload did not work.")).toBeTruthy();
    expect(document.body.innerHTML).not.toContain("Signature");
    expect(ids()).toBe("");

    await press("Try again with photo 1");

    await settled(DONE);
    expect(requestUpload).toHaveBeenCalledTimes(2);
    expect(fetchStandIn.mock.calls.map(([url]) => url)).toEqual([
      "https://storage.test/1?X-Goog-Signature=secret",
      "https://storage.test/2?X-Goog-Signature=secret",
    ]);
    expect(ids()).toBe("upload-2");
    expect(fake.prepare).toHaveBeenCalledOnce();
  });

  it("keeps the focus on the photo that is tried again", async () => {
    fetchStandIn.mockImplementationOnce(refused);
    await choose("tap.jpg");
    await settled(FAILED);
    button("Try again with photo 1").focus();

    await press("Try again with photo 1");

    expect(document.activeElement).toBe(button("Remove photo 1"));
  });

  it("says what the backend says when it gives no link", async () => {
    requestUpload.mockRejectedValueOnce(
      new ApiError("request", "The database is unavailable."),
    );

    await choose("tap.jpg");

    await settled(FAILED);
    expect(row(0).getByText("The database is unavailable.")).toBeTruthy();
    expect(fetchStandIn).not.toHaveBeenCalled();
  });

  it("takes back that photos are off once a link is given again", async () => {
    requestUpload.mockRejectedValueOnce(
      new ApiError("request", "Photo uploads are not available."),
    );
    const off = () =>
      screen.queryByText(/Photos cannot be added at the moment/);
    await choose("tap.jpg");
    await settled(FAILED);
    expect(off()).toBeTruthy();
    await press("Try again with photo 1");

    await settled(DONE);
    expect(off()).toBeNull();
  });

  it("gives up on a link that never comes", async () => {
    vi.useFakeTimers();
    requestUpload.mockImplementationOnce(
      () => new Promise<PhotoUpload>(() => undefined),
    );

    await choose("tap.jpg");
    await act(() => vi.advanceTimersByTimeAsync(UPLOAD_TIME_LIMIT));

    expect(flags()).toBe(FAILED);
    expect(button("Try again with photo 1")).toBeTruthy();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not bring back a photo removed while it is prepared", async () => {
    const prepared = held<Blob | null>();
    fake.prepare.mockImplementationOnce(() => prepared.promise);
    await choose("tap.jpg");

    await press("Remove photo 1");
    await act(async () => {
      prepared.give(new Blob(["jpeg"]));
      await prepared.promise;
    });

    expect(rows()).toHaveLength(0);
    expect(requestUpload).not.toHaveBeenCalled();
    expect(previews).toBe(0);
    expect(announced()).toContain("Photo 1 removed.");
  });

  it("sends nothing for a photo removed while the link is asked for", async () => {
    const link = held<PhotoUpload>();
    requestUpload.mockImplementationOnce(() => link.promise);
    await choose("tap.jpg");

    await press("Remove photo 1");
    await act(async () => {
      link.give(await newLink());
    });

    expect(rows()).toHaveLength(0);
    expect(fetchStandIn).not.toHaveBeenCalled();
  });

  it("ends the upload of a removed photo, which stays gone", async () => {
    fetchStandIn.mockImplementationOnce(silent);
    await choose("tap.jpg");

    await press("Remove photo 1");

    expect(fetchStandIn.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(rows()).toHaveLength(0);
    expect(flags()).toBe(DONE);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:preview-1");
  });

  it("ends uploads and frees previews when the page is left", async () => {
    fetchStandIn.mockImplementation(silent);
    await choose("a.jpg", "b.jpg");

    cleanup();

    expect(
      fetchStandIn.mock.calls.map(([, init]) => init?.signal?.aborted),
    ).toEqual([true, true]);
    expect(revokeObjectURL.mock.calls).toEqual([
      ["blob:preview-1"],
      ["blob:preview-2"],
    ]);
  });

  it("moves the focus to the next photo, the one before, then the field", async () => {
    await choose("a.jpg", "b.jpg", "c.jpg");
    await settled(DONE);

    await press("Remove photo 2");
    expect(document.activeElement).toBe(button("Remove photo 2"));
    expect(row(1).getByText("Photo 2: c.jpg")).toBeTruthy();

    await press("Remove photo 2");
    expect(document.activeElement).toBe(button("Remove photo 1"));

    await press("Remove photo 1");
    expect(document.activeElement).toBe(input());
  });

  it("never holds back or sends the form itself", async () => {
    fetchStandIn.mockImplementationOnce(refused);
    fetchStandIn.mockImplementation(silent);
    await choose("a.jpg", "b.jpg");

    expect(button("Send request").disabled).toBe(false);
    await press("Try again with photo 1");
    await press("Remove photo 2");

    expect(onSubmit).not.toHaveBeenCalled();
    expect(input().required).toBe(false);
    await press("Send request");
    expect(onSubmit).toHaveBeenCalledOnce();
  });
});
