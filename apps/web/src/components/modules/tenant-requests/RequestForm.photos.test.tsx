import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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
import {
  CreatePhotoUploadDocument,
  MyMaintenanceRequestDocument,
  MyMaintenanceRequestStatusDocument,
  MyUnitsDocument,
  type SubmitMaintenanceRequestInput,
  type TenantRequestFieldsFragment,
} from "@abriz/types";

import { NewRequest } from "./NewRequest";
import { RequestDetail } from "./RequestDetail";

const fake = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  request: vi.fn(),
  prepare: vi.fn<(file: Blob) => Promise<Blob | null>>(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: fake.push, replace: fake.replace }),
}));
vi.mock("~/libs/firebase", () => ({
  getFirebaseAuth: () => ({ currentUser: { uid: "uid-tenant" } }),
}));
vi.mock("~/libs/api/client", () => ({ apiClient: { request: fake.request } }));
// jsdom cannot draw; prepare-photo has tests of its own.
vi.mock("~/utils/prepare-photo", () => ({ preparePhoto: fake.prepare }));

const HOME = {
  id: "unit-1",
  label: "Flat 1",
  propertyName: "Test House",
  propertyAddress: "1 Test Street",
};
const stored: TenantRequestFieldsFragment = {
  id: "request-1",
  status: "SUBMITTED",
  unit: HOME,
  description: "The tap drips.",
  photos: [],
  visitWindows: [],
  permissionToEnter: false,
  contactName: "Test Tenant",
  contactPhone: "555 0100",
  safetyGuidance: [],
  openQuestions: [],
  createdAt: "2030-01-01T09:00:00.000Z",
  updatedAt: "2030-01-01T09:00:00.000Z",
};
const emergency: TenantRequestFieldsFragment = {
  ...stored,
  status: "EMERGENCY",
  safetyGuidance: [
    { title: "Possible fire", steps: ["Leave the building now."] },
  ],
};

type Answer = (
  input: SubmitMaintenanceRequestInput,
) => Promise<TenantRequestFieldsFragment>;

/** Stored with the photos that were sent. */
const takes =
  (request = stored): Answer =>
  ({ photoUploadIds }) =>
    Promise.resolve({
      ...request,
      photos: photoUploadIds.map((id) => ({ id, url: null })),
    });
const offline: Answer = () =>
  Promise.reject(new ApiError("network", "Could not reach the server."));
const refusedPhoto: Answer = () =>
  Promise.reject(
    new ApiError("request", "refused", {
      fieldErrors: { photoUploadIds: ["A photo was not found."] },
    }),
  );

const sent: SubmitMaintenanceRequestInput[] = [];
/** How each upload to the storage ends, in the order of the photos. */
const uploads: (() => Promise<Response>)[] = [];
const arrives = () => Promise.resolve(new Response(null, { status: 200 }));
const breaks = () => Promise.resolve(new Response(null, { status: 403 }));
/** An upload that a test ends when it wants to. */
const pending = () => {
  let end: () => void = () => undefined;
  const promise = new Promise<Response>((resolve) => {
    end = () => resolve(new Response(null, { status: 200 }));
  });

  return { upload: () => promise, end };
};

let links = 0;
let previews = 0;
let link: () => Promise<unknown>;
const newLink = () => {
  links += 1;

  return Promise.resolve({
    uploadId: `upload-${links}`,
    url: `https://storage.test/${links}`,
    headers: [],
    expiresAt: "2030-01-01T09:10:00.000Z",
  });
};
const photosOff = () =>
  Promise.reject(new ApiError("request", "Photo uploads are not available."));

const client = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });
let queryClient: QueryClient;

const open = async (answers: Answer[] = [takes()]) => {
  fake.request.mockImplementation(
    async (
      document: unknown,
      variables: { input: SubmitMaintenanceRequestInput },
    ) => {
      if (document === MyUnitsDocument) return { myUnits: [HOME] };
      if (document === CreatePhotoUploadDocument) {
        return { createPhotoUpload: await link() };
      }
      if (
        document === MyMaintenanceRequestDocument ||
        document === MyMaintenanceRequestStatusDocument
      ) {
        return { myMaintenanceRequest: stored };
      }
      sent.push(variables.input);
      const answer = answers.shift() ?? takes();

      return { submitMaintenanceRequest: await answer(variables.input) };
    },
  );
  queryClient = client();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <NewRequest />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: "Send request" });
  fireEvent.click(box("None of these"));
  type("What is the problem?", "The tap drips.");
  type("Visit 1: from", "2030-01-02T09:00");
  type("Visit 1: until", "2030-01-02T11:00");
  type("Your name", "Test Tenant");
  type("Phone number", "555 0100");

  return view;
};

const box = (label: string) =>
  screen.getByLabelText<HTMLInputElement>(label, { exact: false });
const type = (label: string, value: string) =>
  fireEvent.change(box(label), { target: { value } });
const settle = () => act(() => vi.advanceTimersByTimeAsync(20));
const choose = async (count: number) => {
  fireEvent.change(box("Photos (optional)"), {
    target: {
      files: Array.from(
        { length: count },
        (_unused, index) =>
          new File(["x"], `${index}.jpg`, { type: "image/jpeg" }),
      ),
    },
  });
  await settle();
};
const sendButton = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: "Send request" });
const send = async () => {
  fireEvent.click(sendButton());
  await settle();
};
const press = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
};
const describedBy = (element: HTMLElement) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ");
const idsSent = () => sent.map(({ photoUploadIds }) => photoUploadIds);
const LEFT = /will not be part of the request if you send now/;

beforeEach(() => {
  sent.length = 0;
  uploads.length = 0;
  links = 0;
  previews = 0;
  vi.resetAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2030-01-01T09:00"));
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  link = newLink;
  fake.prepare.mockImplementation(() =>
    Promise.resolve(new Blob(["jpeg"], { type: "image/jpeg" })),
  );
  vi.stubGlobal("fetch", () => (uploads.shift() ?? arrives)());
  vi.stubGlobal(
    "URL",
    Object.assign(class extends URL {}, {
      createObjectURL: () => `blob:preview-${++previews}`,
      revokeObjectURL: () => undefined,
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("sending a request with photos", () => {
  it("sends the photos in their order", async () => {
    await open();
    await choose(2);
    expect(screen.queryByText(LEFT)).toBeNull();
    await send();

    expect(idsSent()).toEqual([["upload-1", "upload-2"]]);
  });

  it("says at the button which photos would be left behind", async () => {
    uploads.push(arrives, pending().upload, breaks);
    await open();
    await choose(3);

    expect(sendButton().disabled).toBe(false);
    expect(describedBy(sendButton())).toContain(
      "Photos 2 and 3 will not be part of the request if you send now.",
    );
  });

  it("does not wait for a photo that is on its way", async () => {
    uploads.push(arrives, pending().upload);
    await open();
    await choose(2);
    await send();

    expect(idsSent()).toEqual([["upload-1"]]);
  });

  it.each([
    ["the tenant's side", 2, takes(), "1 photo is"],
    ["the backend", 1, () => Promise.resolve(stored), "1 photo is"],
  ])(
    "tells the request's page what %s left out",
    async (_n, count, answer, words) => {
      if (count === 2) uploads.push(arrives, breaks);
      const view = await open([answer]);
      await choose(count);
      await send();

      expect(fake.replace).toHaveBeenCalledWith("/requests/request-1");
      view.rerender(
        <QueryClientProvider client={queryClient}>
          <RequestDetail id="request-1" />
        </QueryClientProvider>,
      );
      await settle();

      expect(
        screen.getByText(`${words} not part of this request.`),
      ).toBeTruthy();
    },
  );

  it("says after an emergency what is missing, below the guidance", async () => {
    uploads.push(breaks, breaks);
    await open([takes(emergency)]);
    await choose(2);
    await send();

    const guidance = screen.getByRole("region", {
      name: "Emergency: read this now",
    });
    const missing = screen.getByText("2 photos are not part of this request.");
    expect(document.activeElement).toBe(guidance);
    expect(
      guidance.compareDocumentPosition(missing) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("repeats a send without an answer with exactly the same photos", async () => {
    const late = pending();
    uploads.push(arrives, late.upload);
    await open([() => new Promise(() => undefined), offline]);
    await choose(2);
    await send();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    late.end();
    await settle();

    expect(describedBy(sendButton())).toContain(
      "Photo 2 will not be part of the request if you send now. Sending again repeats what you sent before.",
    );
    await send();
    await send();

    expect(idsSent()).toEqual([["upload-1"], ["upload-1"], ["upload-1"]]);
  });

  it.each([
    ["request", "The database is unavailable."],
    ["unauthorized", "Your session has ended."],
  ] as const)(
    "repeats them also after a repeat got a %s error before it was looked up",
    async (kind, message) => {
      const late = pending();
      uploads.push(arrives, late.upload);
      await open([offline, () => Promise.reject(new ApiError(kind, message))]);
      await choose(2);
      await send();
      await send();
      late.end();
      await settle();
      await send();

      expect(idsSent()).toEqual([["upload-1"], ["upload-1"], ["upload-1"]]);
    },
  );

  it("repeats them when a photo from before is tried again or removed", async () => {
    uploads.push(arrives, breaks);
    await open([offline, offline, offline]);
    await choose(2);
    await send();
    await press("Try again with photo 2");

    expect(describedBy(sendButton())).toContain(
      "To include it, remove the photo and add it again, or change the text.",
    );
    await send();
    await press("Remove photo 2");
    await send();
    expect(idsSent()).toEqual([["upload-1"], ["upload-1"], ["upload-1"]]);
  });

  it("sends a photo that is removed and added again", async () => {
    uploads.push(arrives, breaks);
    await open([offline]);
    await choose(2);
    await send();
    await press("Remove photo 2");
    await choose(1);

    expect(screen.queryByText(LEFT)).toBeNull();
    await send();
    expect(idsSent()).toEqual([["upload-1"], ["upload-1", "upload-3"]]);
  });

  it("sends a photo that is chosen after a send without an answer", async () => {
    await open([offline]);
    await send();
    await choose(1);

    expect(describedBy(sendButton())).not.toContain("Sending again repeats");
    await send();
    expect(idsSent()).toEqual([[], ["upload-1"]]);
  });

  it("offers no send without photos while a send is unconfirmed", async () => {
    // Refused as input, which says nothing about the first send.
    await open([offline, refusedPhoto]);
    await choose(1);
    await send();
    await send();

    expect(describedBy(box("Photos (optional)"))).toContain(
      "A photo was not found.",
    );
    expect(describedBy(box("Photos (optional)"))).not.toContain(
      "without photos",
    );
    expect(
      screen.queryByRole("button", { name: "Send without photos" }),
    ).toBeNull();

    // Without a photo that was sent, it is another request.
    await press("Remove photo 1");
    await send();
    expect(idsSent()).toEqual([["upload-1"], ["upload-1"], []]);
  });

  it("offers it again once the storage being down answers a repeat", async () => {
    const late = pending();
    uploads.push(arrives, late.upload);
    await open([
      offline,
      () =>
        Promise.reject(
          new ApiError(
            "request",
            "Photos cannot be stored right now. You can send the request without photos.",
          ),
        ),
      offline,
    ]);
    await choose(2);
    await send();
    await send();
    late.end();
    await settle();

    expect(describedBy(box("Photos (optional)"))).toContain(
      "Photos cannot be stored right now. You can send your request without photos.",
    );
    expect(describedBy(sendButton())).not.toContain("Sending again repeats");
    await send();
    expect(idsSent()).toEqual([
      ["upload-1"],
      ["upload-1"],
      ["upload-1", "upload-2"],
    ]);
  });

  it("offers it again once a refused photo answers a repeat", async () => {
    await open([
      offline,
      () =>
        Promise.reject(
          new ApiError("request", "refused", {
            fieldErrors: {
              "photoUploadIds.0": ["This photo is not a JPEG."],
            },
          }),
        ),
    ]);
    await choose(2);
    await send();
    await send();
    await press("Send without photos");

    expect(idsSent()).toEqual([
      ["upload-1", "upload-2"],
      ["upload-1", "upload-2"],
      [],
    ]);
  });

  it("sends what is there once the form has changed", async () => {
    const late = pending();
    uploads.push(arrives, late.upload);
    await open([offline]);
    await choose(2);
    await send();
    late.end();
    await settle();
    type("What is the problem?", "The tap drips badly.");
    await send();

    expect(idsSent()[1]).toEqual(["upload-1", "upload-2"]);
  });

  it("does not repeat a photo that was removed", async () => {
    await open([offline]);
    await choose(2);
    await send();
    await press("Remove photo 1");
    await send();

    expect(idsSent()[1]).toEqual(["upload-2"]);
  });

  it("takes the photos anew after a send that was refused", async () => {
    const late = pending();
    uploads.push(arrives, late.upload);
    await open([
      () => Promise.reject(new ApiError("request", "Not possible.")),
    ]);
    await choose(2);
    await send();
    late.end();
    await settle();
    await send();

    expect(idsSent()[1]).toEqual(["upload-1", "upload-2"]);
  });

  it("is not changed by a photo that gets ready after it was saved", async () => {
    let give: (request: TenantRequestFieldsFragment) => void = () => undefined;
    const late = pending();
    uploads.push(late.upload);
    await open([
      () =>
        new Promise((resolve) => {
          give = resolve;
        }),
    ]);
    await choose(1);
    await send();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    await act(async () => {
      give(stored);
      await vi.advanceTimersByTimeAsync(20);
    });
    late.end();
    await settle();

    const notice = screen.getByRole("link", { name: "View your request" });
    expect(notice.closest('[role="alert"]')?.textContent).toContain(
      "What you wrote has reached us. You do not need to send it again. 1 photo is not part of this request.",
    );
    expect(sendButton().disabled).toBe(true);
    expect(describedBy(sendButton())).toContain(
      "Photo 1 is not part of the saved request.",
    );
  });
});

describe("an answer that comes late", () => {
  const withheld = () => {
    let give: (request: TenantRequestFieldsFragment) => void = () => undefined;
    const promise = new Promise<TenantRequestFieldsFragment>((resolve) => {
      give = resolve;
    });

    return {
      answer: () => promise,
      give: async (request: TenantRequestFieldsFragment) => {
        await act(async () => {
          give(request);
          await vi.advanceTimersByTimeAsync(20);
        });
      },
    };
  };

  it("keeps the failure of a later send with the same text and other photos", async () => {
    const first = withheld();
    await open([first.answer, offline]);
    await choose(1);
    await send();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    await choose(1);
    await send();
    await first.give(withFirstPhoto);

    expect(
      document.querySelector('form [role="alert"]')?.textContent,
    ).toContain("We could not confirm that your request was sent.");
  });

  it("says what is missing also when the form has changed since", async () => {
    const first = withheld();
    uploads.push(breaks);
    await open([first.answer]);
    await choose(1);
    await send();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    type("What is the problem?", "The tap drips badly.");
    await first.give(stored);

    expect(
      screen.getByRole("link", { name: "View your request" }).closest("div")
        ?.textContent,
    ).toContain("1 photo is not part of this request.");
  });

  const notice = () =>
    screen.getByRole("link", { name: "View your request" }).closest("div")
      ?.textContent;
  const withFirstPhoto = {
    ...stored,
    photos: [{ id: "upload-1", url: null }],
  };

  it.each([
    ["after the form gave up", 30_000],
    ["while it was being sent", 0],
  ])("sends on a photo that was chosen %s", async (_when, wait) => {
    const first = withheld();
    await open([first.answer]);
    await choose(1);
    await send();
    await act(() => vi.advanceTimersByTimeAsync(wait));
    await choose(1);
    await first.give(withFirstPhoto);

    expect(fake.replace).not.toHaveBeenCalled();
    expect(notice()).toContain(
      "You changed the form since. Send it to report this too.",
    );
    await send();
    expect(idsSent()).toEqual([["upload-1"], ["upload-1", "upload-2"]]);
  });

  it("gives a way to send a photo that was not ready for the saved request", async () => {
    const first = withheld();
    const late = pending();
    uploads.push(late.upload);
    await open([first.answer]);
    await choose(1);
    await send();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    await first.give(stored);
    late.end();
    await settle();
    await press("Remove photo 1");
    await choose(1);
    await send();

    expect(idsSent()).toEqual([[], ["upload-2"]]);
  });

  it("says that a photo chosen since an emergency was sent is not in it", async () => {
    const first = withheld();
    await open([first.answer]);
    await send();
    await choose(1);
    await first.give(emergency);

    expect(
      screen.getByText(/What you changed after pressing Send is not part/),
    ).toBeTruthy();
  });

  it("says what is missing from an emergency that a new form is given", async () => {
    const first = withheld();
    uploads.push(breaks);
    const view = await open([first.answer]);
    await choose(1);
    await send();
    const page = (key: string) => (
      <QueryClientProvider client={queryClient}>
        <NewRequest key={key} />
      </QueryClientProvider>
    );
    view.rerender(page("second"));
    await settle();
    type("What is the problem?", "The window is stuck.");
    await first.give(emergency);

    expect(screen.getByText("Leave the building now.")).toBeTruthy();
    expect(
      screen.getByText("1 photo is not part of this request."),
    ).toBeTruthy();
  });
});

describe("photos that cannot be sent", () => {
  it("shows the backend's refusal at the field, which the list leads to", async () => {
    await open([refusedPhoto]);
    await choose(1);
    await send();

    expect(describedBy(box("Photos (optional)"))).toContain(
      "A photo was not found. You can send your request without photos.",
    );
    fireEvent.click(
      screen.getByRole("link", { name: /A photo was not found/ }),
    );
    expect(document.activeElement).toBe(box("Photos (optional)"));
  });

  it("sends without photos at one press", async () => {
    await open([refusedPhoto]);
    await choose(1);
    await send();
    await press("Send without photos");

    expect(idsSent()).toEqual([["upload-1"], []]);
    expect(fake.replace).toHaveBeenCalledWith("/requests/request-1");
  });

  it("offers the same when the storage is down", async () => {
    await open([
      () =>
        Promise.reject(
          new ApiError(
            "request",
            "Photos cannot be stored right now. You can send the request without photos.",
          ),
        ),
    ]);
    await choose(1);
    await send();

    expect(describedBy(box("Photos (optional)"))).toContain(
      "Photos cannot be stored right now. You can send your request without photos.",
    );
    await press("Send without photos");
    expect(idsSent()).toEqual([["upload-1"], []]);
  });

  it("takes the refusal back when the photo is removed", async () => {
    await open([refusedPhoto]);
    await choose(1);
    await send();
    await press("Remove photo 1");

    expect(describedBy(box("Photos (optional)"))).not.toContain("not found");
  });

  it("says once, calmly, that photos are off", async () => {
    link = photosOff;
    await open();
    await choose(2);

    expect(
      screen.getAllByText(
        "Photos cannot be added at the moment. You can send your request without them.",
      ),
    ).toHaveLength(1);
    expect(screen.queryByText("Photo uploads are not available.")).toBeNull();
    await send();
    expect(idsSent()).toEqual([[]]);
  });
});

describe("photos that the backend refuses one by one", () => {
  const NOT_JPEG = "This photo is not a JPEG.";
  const TOO_LARGE = "This photo is larger than 4 MB.";

  /** By the place in the list that was sent. */
  const refusal = (texts: Record<number, string>) =>
    new ApiError("request", "refused", {
      fieldErrors: Object.fromEntries(
        Object.entries(texts).map(([index, text]) => [
          `photoUploadIds.${index}`,
          [text],
        ]),
      ),
    });
  const refuses =
    (texts: Record<number, string>): Answer =>
    () =>
      Promise.reject(refusal(texts));
  /** A refusal that a test gives when it wants to. */
  const refusesLater = () => {
    let give: () => void = () => undefined;
    const promise = new Promise<TenantRequestFieldsFragment>(
      (_resolve, reject) => {
        give = () => reject(refusal({ 0: NOT_JPEG, 1: TOO_LARGE }));
      },
    );

    return {
      answer: () => promise,
      give: async () => {
        await act(async () => {
          give();
          await vi.advanceTimersByTimeAsync(20);
        });
      },
    };
  };
  const row = (number: number) => {
    const list = screen.getByRole("list", { name: "Chosen photos" });
    const element = within(list).getAllByRole("listitem")[number - 1];
    if (!element) throw new Error(`There is no photo ${number}.`);

    return element;
  };
  const field = () => describedBy(box("Photos (optional)"));

  it("shows each text at its photo, also behind one that failed", async () => {
    uploads.push(breaks);
    await open([refuses({ 0: NOT_JPEG, 1: TOO_LARGE })]);
    await choose(3);
    await send();

    expect(row(1).textContent).toContain("The upload did not work.");
    expect(row(2).textContent).toContain(NOT_JPEG);
    expect(row(3).textContent).toContain(TOO_LARGE);
    expect(field()).toContain("You can send your request without photos.");
  });

  it("leads from the list of errors to the refused photo", async () => {
    await open([refuses({ 1: NOT_JPEG })]);
    await choose(2);
    await send();

    expect(document.activeElement?.textContent).toContain(
      "Your request was not sent",
    );
    fireEvent.click(screen.getByRole("link", { name: `Photo 2: ${NOT_JPEG}` }));
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Try again with photo 2" }),
    );
  });

  it("does not send a refused photo again", async () => {
    await open([refuses({ 0: NOT_JPEG })]);
    await choose(2);
    await send();

    expect(describedBy(sendButton())).toContain(
      "Photo 1 will not be part of the request if you send now.",
    );
    await send();
    expect(idsSent()[1]).toEqual(["upload-2"]);
  });

  it("sends a refused photo under a new id once it is tried again", async () => {
    await open([refuses({ 0: NOT_JPEG })]);
    await choose(1);
    await send();
    await press("Try again with photo 1");

    expect(screen.queryByRole("link", { name: /Photo 1:/ })).toBeNull();
    expect(row(1).textContent).toContain("Ready");
    await send();
    expect(idsSent()).toEqual([["upload-1"], ["upload-2"]]);
  });

  it("keeps each text with its photo when the choice changed meanwhile", async () => {
    const refused = refusesLater();
    await open([refused.answer]);
    await choose(2);
    await send();
    await press("Remove photo 1");
    await choose(1);
    await refused.give();

    expect(row(1).textContent).toContain(TOO_LARGE);
    expect(row(2).textContent).toContain("Ready");
    expect(field()).toContain(`A photo you removed: ${NOT_JPEG}`);
  });

  it("forgets a refused id also for what was sent before", async () => {
    await open([offline, refuses({ 0: NOT_JPEG })]);
    await choose(1);
    await send();
    type("What is the problem?", "The tap drips badly.");
    await send();
    type("What is the problem?", "The tap drips.");
    await send();

    expect(idsSent()).toEqual([["upload-1"], ["upload-1"], []]);
  });
});

describe("a link for a photo that is refused", () => {
  const homeLoads = () =>
    fake.request.mock.calls.filter(([document]) => document === MyUnitsDocument)
      .length;

  it.each([
    ["unauthorized", "Sign in to continue.", "Sign in to continue.", 2],
    ["request", "Not possible.", "Not possible.", 1],
    ["network", "Could not reach.", "The upload did not work.", 1],
  ] as const)(
    "shows the %s error at the photo, and asks for homes again only if refused",
    async (kind, message, shown, loads) => {
      link = () => Promise.reject(new ApiError(kind, message));
      await open();
      await choose(1);

      expect(
        screen.getByRole("list", { name: "Chosen photos" }).textContent,
      ).toContain(shown);
      // Loading the homes again is what brings up the notice to sign in.
      expect(homeLoads()).toBe(loads);
    },
  );
});
