import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FieldErrors } from "@abriz/shared";

import { usePhotoSending } from "./PhotoSending";
import type { Photo } from "./PhotoUploads";

/** Ready, or still uploading when it has no id. */
const photo = (number: number, uploadId: string | null = `p${number}`) =>
  ({
    key: number,
    name: `${number}.jpg`,
    status: uploadId ? "ready" : "uploading",
    previewUrl: null,
    uploadId,
    problem: null,
  }) satisfies Photo;

const refuse = vi.fn(() => true);

const chosen = (...photos: Photo[]) => ({
  photos,
  readyIds: photos.flatMap(({ uploadId }) => (uploadId ? [uploadId] : [])),
  refuse,
});

const open = (...photos: Photo[]) => {
  const view = renderHook(
    ({ uploads, content }) => usePhotoSending(uploads, content),
    { initialProps: { uploads: chosen(...photos), content: "A" } },
  );
  let uploads = chosen(...photos);
  let content = "A";

  return {
    get sending() {
      return view.result.current;
    },
    choose(...next: Photo[]) {
      uploads = chosen(...next);
      view.rerender({ uploads, content });
    },
    write(next: string) {
      content = next;
      view.rerender({ uploads, content });
    },
    send(isWithoutPhotos = false) {
      let ids: string[] = [];
      act(() => {
        ids = view.result.current.send(isWithoutPhotos);
      });

      return ids;
    },
    fail(
      kind: "network" | "server" | "request" | "unauthorized",
      {
        fieldErrors = {},
        message = "Not possible.",
        ids,
      }: { fieldErrors?: FieldErrors; message?: string; ids: string[] },
    ) {
      let outcome: ReturnType<typeof view.result.current.fail> | undefined;
      act(() => {
        outcome = view.result.current.fail(
          { kind, fieldErrors, message },
          content,
          ids,
        );
      });

      return outcome;
    },
  };
};

/** Sends and loses the answer. */
const lose = (form: ReturnType<typeof open>) => {
  const ids = form.send();
  form.fail("network", { ids });

  return ids;
};

afterEach(() => {
  cleanup();
  refuse.mockClear();
});

describe("the photos of a send", () => {
  it("are those that are ready, or none when asked so", () => {
    const form = open(photo(1), photo(2, null), photo(3));

    expect(form.send()).toEqual(["p1", "p3"]);
    form.fail("request", { ids: ["p1", "p3"] });
    expect(form.send(true)).toEqual([]);
  });

  it.each(["network", "server"] as const)(
    "are exactly the same again after a %s error, whatever happens to other photos",
    (kind) => {
      const form = open(photo(1), photo(2, null));
      const ids = form.send();
      form.fail(kind, { ids });

      // Chosen before the send: getting ready or failing changes nothing.
      form.choose(photo(1), photo(2));
      expect(form.send()).toEqual(["p1"]);
      form.choose(photo(1), { ...photo(2, null), status: "failed" });
      expect(form.send()).toEqual(["p1"]);
      form.choose(photo(1));
      expect(form.send()).toEqual(["p1"]);
      expect(form.sending.isRepeat).toBe(true);
    },
  );

  it.each([
    ["", [], [photo(1)], ["p1"]],
    [" beside another", [photo(1)], [photo(1), photo(2)], ["p1", "p2"]],
    [" in place of another", [photo(1, null)], [photo(2)], ["p2"]],
  ])(
    "are taken anew once a photo is chosen%s after the send",
    (_case, before, after, ids) => {
      const form = open(...before);
      lose(form);
      form.choose(...after);

      expect(form.sending.isRepeat).toBe(false);
      expect(form.send()).toEqual(ids);
    },
  );

  it("are repeated again once the photo chosen since is gone", () => {
    const form = open(photo(1), photo(2, null));
    lose(form);
    form.choose(photo(1), photo(2), photo(3));
    lose(form);

    form.choose(photo(1), photo(2));
    expect(form.send()).toEqual(["p1"]);
    form.choose(photo(1), photo(2), photo(3));
    expect(form.send()).toEqual(["p1", "p2", "p3"]);
  });

  it("keep their doubt when a photo chosen since adds nothing to them", () => {
    const form = open(photo(1));
    lose(form);
    form.choose(photo(1), photo(2, null));
    const ids = form.send();
    form.fail("request", { ids });
    form.choose(photo(1), photo(2));

    expect(form.send()).toEqual(["p1"]);
  });

  it("are the same while the answer is awaited", () => {
    const form = open(photo(1), photo(2, null));
    form.send();
    form.choose(photo(1), photo(2));

    expect(form.sending.isRepeat).toBe(true);
  });

  // These come before the backend looks for the stored request.
  it.each([
    ["request", "The database is unavailable."],
    ["request", "Unit not found."],
    ["unauthorized", "Your session has ended."],
  ] as const)(
    "stay after a %s answer %j to a repeat, as the earlier send may be stored",
    (kind, message) => {
      const form = open(photo(1), photo(2, null));
      lose(form);
      const ids = form.send();
      form.fail(kind, { ids, message });
      form.choose(photo(1), photo(2));

      expect(form.send()).toEqual(["p1"]);
    },
  );

  // These come after it: nothing is stored under this content.
  it.each([
    [
      "the storage being down",
      {
        message:
          "Photos cannot be stored right now. You can send the request without photos.",
      },
      ["p1", "p2"],
    ],
    [
      "a refused photo",
      { fieldErrors: { "photoUploadIds.0": ["This photo is not a JPEG."] } },
      ["p2"],
    ],
  ])("are taken anew after %s answers a repeat", (_name, answer, next) => {
    const form = open(photo(1), photo(2, null));
    lose(form);
    const ids = form.send();
    form.fail("request", { ids, ...answer });
    // A refused photo is not ready any more.
    const first = "fieldErrors" in answer ? photo(1, null) : photo(1);
    form.choose(first, photo(2));

    expect(form.sending.isRepeat).toBe(false);
    expect(form.send()).toEqual(next);
  });

  it.each(["request", "unauthorized"] as const)(
    "are taken anew after a %s refusal with no send in doubt",
    (kind) => {
      const form = open(photo(1), photo(2, null));
      const ids = form.send();
      form.fail(kind, { ids });
      form.choose(photo(1), photo(2));

      expect(form.sending.isRepeat).toBe(false);
      expect(form.send()).toEqual(["p1", "p2"]);
    },
  );

  it("are taken anew for other content, and repeated when it comes back", () => {
    const form = open(photo(1), photo(2, null));
    lose(form);
    form.choose(photo(1), photo(2));
    form.write("B");

    expect(form.sending.isRepeat).toBe(false);
    expect(lose(form)).toEqual(["p1", "p2"]);
    form.write("A");
    expect(form.send()).toEqual(["p1"]);
  });

  it("are taken anew once a photo that was sent is removed", () => {
    const form = open(photo(1), photo(2));
    lose(form);
    form.choose(photo(2), photo(3));

    expect(form.sending.isRepeat).toBe(false);
    expect(form.send()).toEqual(["p2", "p3"]);
    form.fail("request", { ids: ["p2", "p3"] });
    form.choose(photo(2));
    expect(form.send()).toEqual(["p2"]);
  });

  it("repeat also a send without any", () => {
    const form = open(photo(1, null));
    lose(form);
    form.choose(photo(1));

    expect(form.sending.isRepeat).toBe(true);
    expect(form.send()).toEqual([]);
  });

  it("cannot be left out of a repeat", () => {
    const form = open(photo(1));
    lose(form);

    expect(form.send(true)).toEqual(["p1"]);
  });
});

describe("a refusal of the photos", () => {
  const NOT_JPEG = "This photo is not a JPEG.";

  it("marks each refused photo and gives back the other errors", () => {
    refuse.mockReturnValueOnce(true).mockReturnValueOnce(false);
    const form = open(photo(1), photo(2));
    const ids = form.send();
    const outcome = form.fail("request", {
      ids,
      fieldErrors: {
        "photoUploadIds.0": [NOT_JPEG],
        "photoUploadIds.1": ["This photo is larger than 4 MB."],
        description: ["Too short."],
      },
    });

    expect(refuse.mock.calls).toEqual([
      ["p1", NOT_JPEG],
      ["p2", "This photo is larger than 4 MB."],
    ]);
    expect(outcome).toEqual({
      storageDown: undefined,
      rest: { description: ["Too short."] },
      gone: ["A photo you removed: This photo is larger than 4 MB."],
    });
  });

  it("never sends a refused id again, also not as a repeat", () => {
    const form = open(photo(1), photo(2));
    lose(form);
    const ids = form.send();
    form.fail("request", {
      ids,
      fieldErrors: { "photoUploadIds.0": [NOT_JPEG] },
    });
    form.choose(photo(1, null), photo(2));

    expect(form.sending.isRepeat).toBe(false);
    expect(form.send()).toEqual(["p2"]);
  });

  it("lists the refused photos by their place", () => {
    const form = open(photo(1), {
      ...photo(2, null),
      status: "failed",
      problem: NOT_JPEG,
      isRefused: true,
    });

    expect(form.sending.refused).toEqual({
      "photoUploadIds.1": `Photo 2: ${NOT_JPEG}`,
    });
  });

  it.each([
    [["p1"], "Photos cannot be stored right now."],
    [[], undefined],
  ])("says that the storage is down when %j was sent", (ids, text) => {
    const form = open(photo(1));
    const outcome = form.fail("request", {
      ids,
      message:
        "Photos cannot be stored right now. You can send the request without photos.",
    });

    expect(outcome?.storageDown).toBe(text);
  });
});

describe("the note at the button", () => {
  it("says nothing when every chosen photo goes out", () => {
    const form = open(photo(1));

    expect(form.sending.note()).toBeNull();
    expect(form.sending.hasAll(["p1"])).toBe(true);
    expect(form.sending.hasAll([])).toBe(false);
  });

  it("names the photos that a send now would leave behind", () => {
    const form = open(photo(1), photo(2, null), photo(3, null));

    expect(form.sending.note()).toBe(
      "Photos 2 and 3 will not be part of the request if you send now.",
    );
  });

  it.each([
    [
      [photo(1), photo(2, null)],
      "Photo 2 will not be part of the request if you send now. Sending again repeats what you sent before. To include it, remove the photo and add it again, or change the text.",
    ],
    [
      [photo(1), photo(2, null), photo(3, null)],
      "Photos 2 and 3 will not be part of the request if you send now. Sending again repeats what you sent before. To include them, remove those photos and add them again, or change the text.",
    ],
  ])("says how to include what a repeat leaves out", (photos, note) => {
    const form = open(...photos);
    lose(form);

    expect(form.sending.note()).toBe(note);
  });

  it("says when a photo was chosen after a send", () => {
    const form = open(photo(1), photo(2));

    expect(form.sending.hasAddedTo([1, 2, 3])).toBe(false);
    expect(form.sending.hasAddedTo([1])).toBe(true);
  });

  it("names what a saved or a running send does not have", () => {
    const form = open(photo(1), photo(2));

    expect(form.sending.note(["p1"])).toBe(
      "Photo 2 is not part of the saved request.",
    );
    expect(form.sending.note(undefined, [])).toBe(
      "Photos 1 and 2 are not part of what is being sent.",
    );
    expect(form.sending.note(["p1", "p2"], [])).toBeNull();
  });
});
