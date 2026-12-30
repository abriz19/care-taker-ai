import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@abriz/shared";
import {
  MyUnitsDocument,
  type SubmitMaintenanceRequestInput,
  type TenantRequestFieldsFragment,
  type UnitFieldsFragment,
} from "@abriz/types";

import { NewRequest } from "./NewRequest";

const fake = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  request: vi.fn(),
  /** Empty when nobody is signed in. */
  uid: "uid-tenant",
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: fake.push, replace: fake.replace }),
}));
vi.mock("~/libs/firebase", () => ({
  getFirebaseAuth: () => ({
    currentUser: fake.uid ? { uid: fake.uid } : null,
  }),
}));
vi.mock("~/libs/api/client", () => ({ apiClient: { request: fake.request } }));

const unit = (id: string, label: string): UnitFieldsFragment => ({
  id,
  label,
  propertyName: "Test House",
  propertyAddress: "1 Test Street",
});
const HOME = unit("unit-1", "Flat 1");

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

type Answer = () => Promise<TenantRequestFieldsFragment>;

const sent: SubmitMaintenanceRequestInput[] = [];

/** `answers` are used in order, one per submit. */
const renderForm = async (
  answers: Answer[] = [],
  units: UnitFieldsFragment[] = [HOME],
) => {
  fake.request.mockImplementation(
    async (
      document: unknown,
      variables: { input: SubmitMaintenanceRequestInput },
    ) => {
      // A copy, so that a test can change what the next load finds.
      if (document === MyUnitsDocument) return { myUnits: [...units] };
      sent.push(variables.input);
      const answer = answers.shift() ?? (() => Promise.resolve(stored));

      return { submitMaintenanceRequest: await answer() };
    },
  );
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <NewRequest />
    </QueryClientProvider>,
  );
  if (units.length > 0) {
    await screen.findByRole("button", { name: "Send request" });
  }

  return queryClient;
};

const box = (label: string) =>
  screen.getByLabelText<HTMLInputElement>(label, { exact: false });
const type = (label: string, value: string) =>
  fireEvent.change(box(label), { target: { value } });
const send = () =>
  fireEvent.click(screen.getByRole("button", { name: "Send request" }));
const fill = () => {
  fireEvent.click(box("None of these"));
  type("What is the problem?", "The tap drips.");
  type("Visit 1: from", "2030-01-02T09:00");
  type("Visit 1: until", "2030-01-02T11:00");
  type("Your name", "Test Tenant");
  type("Phone number", "555 0100");
};
const nthInput = async (index: number) => {
  await vi.waitFor(() => expect(sent.length).toBeGreaterThan(index));

  return sent[index];
};
const notices = () =>
  screen.queryAllByRole("complementary", { name: "Emergency advice" });
/** The list of errors above the fields, once it says something. */
const summary = () =>
  vi.waitFor(() => {
    const element = document.querySelector<HTMLElement>('form [role="alert"]');
    if (!element?.textContent) throw new Error("No failure is shown.");

    return element;
  });
/** What a screen reader reads with the control. */
const describedBy = (label: string) =>
  (box(label).getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent);
const follow = (link: RegExp | string) =>
  fireEvent.click(screen.getByRole("link", { name: link }));
const offline: Answer = () =>
  Promise.reject(new ApiError("network", "Could not reach the server."));
/** An answer that a test gives when it wants to. */
const held = () => {
  let answer: (request: TenantRequestFieldsFragment) => void = () => undefined;
  const promise = new Promise<TenantRequestFieldsFragment>((resolve) => {
    answer = resolve;
  });

  return { answer: () => promise, give: answer };
};
const wait = (milliseconds: number) =>
  act(() => vi.advanceTimersByTimeAsync(milliseconds));
const UNCONFIRMED =
  "We could not confirm that your request was sent. Please send it again.";
const SLOW = "This is taking longer than usual.";
const NO_VISIT = "Add a visit time, unless you tick a danger above.";

const refusal = (fieldErrors: Record<string, string[]>): Answer => {
  return () =>
    Promise.reject(
      new ApiError("request", "refused", { fieldErrors: fieldErrors }),
    );
};

describe("the tenant's request form", () => {
  beforeEach(() => {
    sent.length = 0;
    vi.resetAllMocks();
    fake.uid = "uid-tenant";
    vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    // The day before the visits that the tests fill in.
    vi.setSystemTime(new Date("2030-01-01T09:00"));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    onlineManager.setOnline(true);
  });

  it("shows the emergency notice with nothing ticked or filled in", async () => {
    await renderForm();

    expect(notices()).toHaveLength(1);
    expect(notices()[0]?.textContent).toContain("local emergency number");
    expect(
      screen
        .getAllByRole<HTMLInputElement>("checkbox")
        .filter((checkbox) => checkbox.checked),
    ).toEqual([]);
    expect(screen.getAllByRole("checkbox")).toHaveLength(9);
  });

  it("is not sent without an answer to the hazard question", async () => {
    await renderForm();
    fill();
    fireEvent.click(box("None of these"));
    send();

    const failure = await summary();
    expect(failure.textContent).toContain("Your request was not sent");
    expect(document.activeElement).toBe(failure);
    expect(describedBy("You smell gas")).toContain(
      "Tick what is happening, or tick “None of these” if nothing is.",
    );
    expect(notices()).toHaveLength(1);
    expect(sent).toEqual([]);

    follow(/or tick “None of these”/);
    expect(document.activeElement).toBe(box("You smell gas"));
  });

  it("lets “None of these” and the dangers exclude each other", async () => {
    await renderForm();
    fireEvent.click(box("You smell gas"));
    fireEvent.click(box("Fire, smoke"));
    fireEvent.click(box("None of these"));

    expect(box("You smell gas").checked).toBe(false);
    expect(box("Fire, smoke").checked).toBe(false);

    fireEvent.click(box("Fire, smoke"));

    expect(box("None of these").checked).toBe(false);
  });

  it("sends the form with null for empty optional fields and UTC times", async () => {
    await renderForm();
    fill();
    type("What is the problem?", "Drips\u0007 since\tMonday.\u000B\r\n\uD800");
    send();

    expect(await nthInput(0)).toEqual({
      submissionId: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      ) as unknown,
      unitId: "unit-1",
      description: "Drips since\tMonday.\n",
      photoUploadIds: [],
      reportedHazards: [],
      visitWindows: [
        {
          startsAt: new Date("2030-01-02T09:00").toISOString(),
          endsAt: new Date("2030-01-02T11:00").toISOString(),
        },
      ],
      permissionToEnter: false,
      accessInstructions: null,
      contactName: "Test Tenant",
      contactPhone: "555 0100",
      contactEmail: null,
    });
    await vi.waitFor(() =>
      expect(fake.replace).toHaveBeenCalledWith("/requests/request-1"),
    );
  });

  it("sends a ticked danger without a visit time", async () => {
    await renderForm();
    fireEvent.click(box("Fire, smoke"));
    type("Visit 1: from", "2030-01-02T09:00");
    send();

    expect(await nthInput(0)).toMatchObject({
      reportedHazards: ["FIRE"],
      photoUploadIds: [],
      visitWindows: [],
    });
  });

  it("keeps finished visits of a ticked danger", async () => {
    await renderForm();
    fill();
    fireEvent.click(box("Fire, smoke"));
    fireEvent.click(screen.getByRole("button", { name: "Add another time" }));
    type("Visit 2: from", "2030-01-03T09:00");
    send();

    expect((await nthInput(0))?.visitWindows).toHaveLength(1);
  });

  it("leaves it to the backend whether a visit time is needed", async () => {
    await renderForm([
      refusal({ visitWindows: ["must contain at least 1 elements"] }),
    ]);
    fill();
    type("Visit 1: from", "");
    type("Visit 1: until", "");
    send();

    expect((await nthInput(0))?.visitWindows).toEqual([]);
    expect((await summary()).textContent).toContain(NO_VISIT);
    expect(describedBy("Visit 1: from")).toContain(NO_VISIT);
    follow(NO_VISIT);
    expect(document.activeElement).toBe(box("Visit 1: from"));
  });

  it("drops no unfinished visit without saying so", async () => {
    await renderForm([
      refusal({ visitWindows: ["must contain at least 1 elements"] }),
    ]);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Add another time" }));
    type("Visit 2: from", "2030-01-03T09:00");
    send();

    expect((await nthInput(0))?.visitWindows).toEqual([]);
    await summary();
    expect(describedBy("Visit 2: until")).toContain(
      "Enter a date and time here, or remove this visit.",
    );
    follow(/^Visit 2, until: Enter a date and time/);
    expect(document.activeElement).toBe(box("Visit 2: until"));
  });

  it("adds at most five visits", async () => {
    await renderForm();
    for (let count = 1; count < 5; count++) {
      fireEvent.click(screen.getByRole("button", { name: "Add another time" }));
    }

    expect(screen.queryByRole("button", { name: "Add another time" })).toBe(
      null,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove visit 5" }));
    expect(screen.queryByLabelText("Visit 5: from")).toBeNull();
  });

  it("shows field errors at the fields and keeps the text", async () => {
    await renderForm([
      refusal({
        contactPhone: ["contactPhone must be a phone number"],
        "visitWindows.0.endsAt": ["A visit must end in the future."],
      }),
    ]);
    fill();
    // An empty row before the sent one: the backend's numbers skip it.
    fireEvent.click(screen.getByRole("button", { name: "Add another time" }));
    type("Visit 2: from", "2030-01-02T09:00");
    type("Visit 2: until", "2030-01-02T11:00");
    type("Visit 1: from", "");
    type("Visit 1: until", "");
    send();

    const failure = await summary();
    expect(box("Visit 2: until").getAttribute("aria-invalid")).toBe("true");
    expect(box("Visit 1: until").getAttribute("aria-invalid")).toBeNull();
    expect(box("Phone number").getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(failure);
    expect(
      [...failure.querySelectorAll("a")].map((link) => link.textContent),
    ).toEqual([
      "Visit 2, until: A visit must end in the future.",
      "Enter a phone number: digits, spaces, + ( ) - only.",
    ]);
    expect(box("What is the problem?").value).toBe("The tap drips.");
    expect(notices()).toHaveLength(1);
  });

  it("lists a field error that no control can show", async () => {
    await renderForm([refusal({ submissionId: ["submissionId is wrong"] })]);
    fill();
    send();

    const failure = await summary();
    expect(failure.textContent).toContain("submissionId is wrong");
    expect(failure.querySelector("a")).toBeNull();
    expect(document.activeElement).toBe(failure);
  });

  it("shows a failure below the notice and repeats the same id", async () => {
    await renderForm([offline]);
    fill();
    expect(document.querySelector('form [role="alert"]')?.textContent).toBe("");
    send();

    const failure = await summary();
    expect(failure.textContent).toContain(UNCONFIRMED);
    expect(failure.textContent).not.toContain("was not sent");
    expect(failure.textContent).toContain("Could not reach the server.");
    expect(document.activeElement).toBe(failure);
    // The page's notice and then the form, which begins with the failure.
    expect(notices()).toHaveLength(1);
    const between: string[] = [];
    let next = notices()[0]?.nextElementSibling;
    while (next && next !== failure.closest("form")) {
      between.push(next.textContent ?? "");
      next = next.nextElementSibling;
    }
    expect(next).toBe(failure.closest("form"));
    expect(between.join("")).toBe("");
    expect(failure.closest("form")?.firstElementChild).toBe(failure);
    expect(box("What is the problem?").value).toBe("The tap drips.");

    send();

    expect((await nthInput(1))?.submissionId).toBe(sent[0]?.submissionId);
  });

  it("shows the API's guidance first and focuses it after an emergency", async () => {
    await renderForm([() => Promise.resolve(emergency)]);
    fill();
    send();

    const guidance = await screen.findByRole("region", {
      name: "Emergency: read this now",
    });
    await vi.waitFor(() => expect(document.activeElement).toBe(guidance));
    expect(guidance.textContent).toContain("Possible fire");
    expect(screen.getByText("Leave the building now.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send request" })).toBeNull();
    expect(fake.replace).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toMatch(/manager|notified|alerted/i);
  });

  it("preselects the only home", async () => {
    await renderForm();

    expect(screen.getByText(/Flat 1, Test House/)).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("lets a tenant of several homes choose, with none preselected", async () => {
    await renderForm([], [HOME, unit("unit-2", "Flat 2")]);
    fill();
    send();

    await summary();
    expect(describedBy("Which home is this about?")).toContain(
      "Choose the home this is about.",
    );
    expect(sent).toEqual([]);

    type("Which home is this about?", "unit-2");
    send();

    expect((await nthInput(0))?.unitId).toBe("unit-2");
  });

  it("explains that a tenant without a home cannot send one", async () => {
    await renderForm([], []);

    expect(await screen.findByText(/No home is linked/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send request" })).toBeNull();
    expect(notices()).toHaveLength(1);
  });

  it("has the list ask again after a request was sent", async () => {
    const queryClient = await renderForm();
    queryClient.setQueryData(["my-requests"], { myMaintenanceRequests: [] });
    fill();
    send();

    await vi.waitFor(() =>
      expect(queryClient.getQueryState(["my-requests"])?.isInvalidated).toBe(
        true,
      ),
    );
  });

  it("sends once however often the button is used while sending", async () => {
    await renderForm([() => new Promise(() => undefined)]);
    fill();
    send();
    const button = await screen.findByRole<HTMLButtonElement>("button", {
      name: "Sending…",
    });
    fireEvent.click(button);
    const form = button.closest("form");
    if (form) fireEvent.submit(form);

    expect(button.disabled).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it("shows the notice before the homes are known", () => {
    fake.request.mockReturnValue(new Promise(() => undefined));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NewRequest />
      </QueryClientProvider>,
    );

    expect(notices()).toHaveLength(1);
    expect(screen.getByRole("status").textContent).toBe("Loading…");
  });

  it("keeps the notice when the homes cannot be loaded, and tries again", async () => {
    fake.request.mockRejectedValueOnce(
      new ApiError("network", "Could not reach the server."),
    );
    fake.request.mockResolvedValue({ myUnits: [HOME] });
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <NewRequest />
      </QueryClientProvider>,
    );

    await vi.waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Could not reach the server.",
      ),
    );
    expect(notices()).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(
      await screen.findByRole("button", { name: "Send request" }),
    ).toBeTruthy();
  });

  it("puts all of the guidance before anything else", async () => {
    const guidance = [
      { title: "Gas", steps: ["Go outside.", "Do not use switches."] },
      { title: "Fire", steps: ["Close the doors behind you."] },
    ];
    await renderForm([
      () => Promise.resolve({ ...emergency, safetyGuidance: guidance }),
    ]);
    fill();
    send();

    const region = await screen.findByRole("region", {
      name: "Emergency: read this now",
    });
    expect(region.parentElement?.firstElementChild).toBe(region);
    expect(
      [...region.querySelectorAll("h2, li")].map((node) => node.textContent),
    ).toEqual([
      "Gas",
      "Go outside.",
      "Do not use switches.",
      "Fire",
      "Close the doors behind you.",
    ]);
  });

  it.each([
    ["reportedHazards", "You smell gas"],
    ["description", "What is the problem?"],
    ["accessInstructions", "How to get in"],
    ["contactName", "Your name"],
    ["contactPhone", "Phone number"],
    ["contactEmail", "Email address"],
    ["visitWindows.0.startsAt", "Visit 1: from"],
  ])(
    "ties the message about %s to its control until it is edited",
    async (field, label) => {
      await renderForm([refusal({ [field]: ["This is wrong."] })]);
      fill();
      send();
      await summary();

      const control = box(label);
      const described = (control.getAttribute("aria-describedby") ?? "")
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent);
      expect(control.getAttribute("aria-invalid")).toBe("true");
      expect(described).toContain("This is wrong.");

      // A checkbox is edited by a click, everything else by typing.
      if (control.type === "checkbox") fireEvent.click(control);
      else {
        fireEvent.change(control, {
          target: {
            value:
              control.type === "datetime-local" ? "2030-01-02T10:00" : "Other",
          },
        });
      }

      expect(screen.queryByText("This is wrong.")).toBeNull();
      expect(box(label).getAttribute("aria-invalid")).toBeNull();
    },
  );

  it("drops the old field messages when the next attempt fails differently", async () => {
    await renderForm([
      refusal({ contactPhone: ["contactPhone must be a phone number"] }),
      () =>
        Promise.reject(new ApiError("network", "Could not reach the server.")),
    ]);
    fill();
    const plain = "Enter a phone number: digits, spaces, + ( ) - only.";
    send();
    await summary();
    expect(describedBy("Phone number")).toContain(plain);
    send();

    await screen.findByText("Could not reach the server.");
    expect(screen.queryByText(plain)).toBeNull();
    expect(box("Phone number").getAttribute("aria-invalid")).toBeNull();
  });

  it("labels every control and names every button", async () => {
    await renderForm([], [HOME, unit("unit-2", "Flat 2")]);
    fireEvent.click(screen.getByRole("button", { name: "Add another time" }));

    for (const control of document.querySelectorAll<HTMLInputElement>(
      "input, select, textarea",
    )) {
      expect(control.labels?.[0]?.textContent).toBeTruthy();
    }
    expect(
      screen
        .getAllByRole("button")
        .map(
          (button) =>
            button.getAttribute("aria-label") ?? button.textContent ?? "",
        ),
    ).toEqual([
      "Remove visit 1",
      "Remove visit 2",
      "Add another time",
      "Send request",
    ]);
  });

  it("says after 10 seconds that it takes long, next to the button", async () => {
    await renderForm([held().answer]);
    fill();
    vi.useFakeTimers();
    send();
    await wait(9_000);

    expect(screen.queryByText(SLOW)).toBeNull();
    expect(notices()).toHaveLength(1);

    await wait(1_500);

    expect(screen.getByText(SLOW)).toBeTruthy();
    expect(notices()).toHaveLength(2);
  });

  it("gives up after 30 seconds, so that it can be sent again", async () => {
    await renderForm([held().answer]);
    fill();
    vi.useFakeTimers();
    send();
    await wait(29_000);
    expect(screen.getByRole("button", { name: "Sending…" })).toBeTruthy();

    await wait(1_500);

    const failure = document.querySelector('form [role="alert"]');
    expect(failure?.textContent).toContain(UNCONFIRMED);
    expect(document.activeElement).toBe(failure);
    expect(screen.queryByText(SLOW)).toBeNull();
    expect(notices()).toHaveLength(1);

    send();
    await wait(100);

    expect(sent).toHaveLength(2);
    expect(sent[1]?.submissionId).toBe(sent[0]?.submissionId);
    expect(fake.replace).toHaveBeenCalledWith("/requests/request-1");
  });

  /** `next` answers the sends after the first, which is given up on. */
  const giveUp = async (...next: Answer[]) => {
    const late = held();
    await renderForm([late.answer, ...next]);
    fill();
    vi.useFakeTimers();
    send();
    await wait(31_000);

    return late;
  };

  const summaryBox = () => document.querySelector('form [role="alert"]');
  const sendButton = () =>
    screen.getByRole<HTMLButtonElement>("button", { name: "Send request" });
  const UNCHANGED = "You do not need to send it again.";
  const CHANGED = "You changed the form since. Send it to report this too.";

  it("says that it is saved when an ordinary answer comes late", async () => {
    const late = await giveUp();
    late.give(stored);
    await wait(100);

    const saved = summaryBox();
    expect(saved?.textContent).toContain("Your request is saved");
    expect(saved?.textContent).toContain(UNCHANGED);
    expect(saved?.textContent).not.toContain(UNCONFIRMED);
    expect(document.activeElement).toBe(saved);
    expect(
      screen
        .getByRole("link", { name: "View your request" })
        .getAttribute("href"),
    ).toBe("/requests/request-1");
    expect(fake.replace).not.toHaveBeenCalled();
    expect(box("What is the problem?").value).toBe("The tap drips.");

    expect(sendButton().disabled).toBe(true);
    const form = sendButton().closest("form");
    if (form) fireEvent.submit(form);
    await wait(100);
    expect(sent).toHaveLength(1);

    // A correction is a new report, so it is not held back.
    type("What is the problem?", "The tap pours.");
    expect(sendButton().disabled).toBe(false);
  });

  it("sends a danger ticked before the late answer, to the guidance", async () => {
    const late = await giveUp(() => Promise.resolve(emergency));
    fireEvent.click(box("Fire, smoke"));
    late.give(stored);
    await wait(100);

    expect(summaryBox()?.textContent).toContain(CHANGED);
    expect(summaryBox()?.textContent).not.toContain(UNCHANGED);
    expect(sendButton().disabled).toBe(false);
    send();
    await wait(100);

    expect(sent[1]?.reportedHazards).toEqual(["FIRE"]);
    expect(screen.getByText("Leave the building now.")).toBeTruthy();
  });

  it("can send a text corrected before the late answer", async () => {
    const late = await giveUp();
    type("What is the problem?", "The tap pours.");
    late.give(stored);
    await wait(100);

    expect(summaryBox()?.textContent).toContain(CHANGED);
    send();
    await wait(100);

    expect(sent[1]?.description).toBe("The tap pours.");
    expect(fake.replace).toHaveBeenCalledWith("/requests/request-1");
  });

  it("holds Send back only while the form holds what was saved", async () => {
    const late = await giveUp();
    late.give(stored);
    await wait(100);

    fireEvent.click(box("You smell gas"));
    expect(sendButton().disabled).toBe(false);
    expect(summaryBox()?.textContent).toContain(CHANGED);

    fireEvent.click(box("You smell gas"));
    fireEvent.click(box("None of these"));
    expect(sendButton().disabled).toBe(true);
    expect(summaryBox()?.textContent).toContain(UNCHANGED);
  });

  it("keeps the failure of a changed send that the late answer does not cover", async () => {
    const late = await giveUp(offline);
    type("What is the problem?", "The tap pours.");
    send();
    await wait(100);
    late.give(stored);
    await wait(100);

    expect(summaryBox()?.textContent).toContain(UNCONFIRMED);
    expect(summaryBox()?.textContent).toContain("Your request is saved");
    expect(sendButton().disabled).toBe(false);
  });

  it("shows the failure of a send that runs while the late answer comes", async () => {
    const second = held();
    const late = await giveUp(second.answer, held().answer);
    type("What is the problem?", "The tap pours.");
    send();
    await wait(100);
    late.give(stored);
    await wait(100);

    expect(summaryBox()?.textContent).toContain("Your request is saved");
    expect(screen.getByRole("button", { name: "Sending…" })).toBeTruthy();
    await wait(31_000);

    expect(summaryBox()?.textContent).toContain(UNCONFIRMED);
    expect(summaryBox()?.textContent).toContain(CHANGED);

    // The next send removes the failure, without pulling the page up.
    box("What is the problem?").focus();
    send();
    await wait(100);

    expect(summaryBox()?.textContent).not.toContain(UNCONFIRMED);
    expect(document.activeElement).toBe(box("What is the problem?"));
  });

  it("leads on when a send that runs while the late answer comes succeeds", async () => {
    const second = held();
    const late = await giveUp(second.answer);
    send();
    await wait(100);
    late.give(stored);
    await wait(100);
    second.give(stored);
    await wait(100);

    expect(fake.replace).toHaveBeenCalledWith("/requests/request-1");
  });

  it("shows the guidance when the running send turns out an emergency", async () => {
    const second = held();
    const late = await giveUp(second.answer);
    fireEvent.click(box("Fire, smoke"));
    send();
    await wait(100);
    late.give(stored);
    await wait(100);
    second.give(emergency);
    await wait(100);

    expect(screen.getByText("Leave the building now.")).toBeTruthy();
  });

  /** A first send that waits for its answer; `next` answers the later ones. */
  const stillSending = async (...next: Answer[]) => {
    const first = held();
    await renderForm([first.answer, ...next]);
    fill();
    vi.useFakeTimers();
    send();
    await wait(100);

    return first;
  };
  const NOT_SENT_SINCE =
    /What you changed after pressing Send is not part of this request/;
  const tickGas = () => fireEvent.click(box("You smell gas"));
  const typeGas = () => type("What is the problem?", "I smell gas.");

  it.each([
    ["a danger ticked", tickGas],
    ["a danger typed", typeGas],
  ])(
    "keeps %s while sending, when the answer comes in time",
    async (_case, change) => {
      const first = await stillSending();
      change();
      first.give(stored);
      await wait(100);

      expect(fake.replace).not.toHaveBeenCalled();
      expect(summaryBox()?.textContent).toContain("Your request is saved");
      expect(summaryBox()?.textContent).toContain(CHANGED);
      expect(document.activeElement).toBe(summaryBox());
      expect(sendButton().disabled).toBe(false);
    },
  );

  it("sends the danger ticked while sending, to the guidance", async () => {
    const first = await stillSending(() => Promise.resolve(emergency));
    tickGas();
    first.give(stored);
    await wait(100);
    send();
    await wait(100);

    expect(sent[1]?.reportedHazards).toEqual(["GAS_LEAK"]);
    expect(screen.getByText("Leave the building now.")).toBeTruthy();
    expect(screen.queryByText(NOT_SENT_SINCE)).toBeNull();
  });

  it("keeps a danger ticked while a second send runs that answers in time", async () => {
    const second = held();
    await giveUp(second.answer);
    send();
    await wait(100);
    tickGas();
    second.give(stored);
    await wait(100);

    expect(fake.replace).not.toHaveBeenCalled();
    expect(box("You smell gas").checked).toBe(true);
    expect(sendButton().disabled).toBe(false);
  });

  // The route is a mock, so the request's page never opens: the slowest case.
  it("says that it is saved in place of the form while the page opens", async () => {
    const first = await stillSending();
    first.give(stored);
    await wait(60_000);

    expect(fake.replace).toHaveBeenCalledWith("/requests/request-1");
    expect(document.querySelector("form")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    const saved = screen.getByRole("alert");
    expect(saved.textContent).toContain("Your request is saved");
    expect(document.activeElement).toBe(saved);
    expect(
      screen
        .getByRole("link", { name: "View your request" })
        .getAttribute("href"),
    ).toBe("/requests/request-1");
    // The advice stays, above it.
    expect(notices()).toHaveLength(1);
    expect(notices()[0]?.nextElementSibling).toBe(saved);
  });

  it("leads on when only an empty visit time was added while sending", async () => {
    const first = await stillSending();
    fireEvent.click(screen.getByRole("button", { name: "Add another time" }));
    first.give(stored);
    await wait(100);

    expect(fake.replace).toHaveBeenCalledWith("/requests/request-1");
  });

  it("says with an emergency what was not sent with it", async () => {
    const first = await stillSending();
    tickGas();
    first.give(emergency);
    await wait(100);

    expect(screen.getByText("Leave the building now.")).toBeTruthy();
    expect(screen.getByText(NOT_SENT_SINCE)).toBeTruthy();
  });

  it("says nothing of the kind with an emergency for an unchanged form", async () => {
    const first = await stillSending();
    first.give(emergency);
    await wait(100);

    expect(screen.queryByText(NOT_SENT_SINCE)).toBeNull();
  });

  it("does not take half a visit time, which was held back, for a change", async () => {
    await renderForm([() => Promise.resolve(emergency)]);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Add another time" }));
    // jsdom cannot half type a date, so say what the browser would.
    Object.defineProperty(box("Visit 2: from"), "validity", {
      value: { badInput: true },
    });
    send();

    expect(await screen.findByText(/No visit times were saved/)).toBeTruthy();
    expect(screen.queryByText(NOT_SENT_SINCE)).toBeNull();
  });

  it("takes the tenant to a late emergency while another page opens", async () => {
    const first = held();
    await renderForm([first.answer]);
    fill();
    fireEvent.click(box("Fire, smoke"));
    vi.useFakeTimers();
    send();
    await wait(31_000);
    fireEvent.click(box("Fire, smoke"));
    fireEvent.click(box("None of these"));
    send();
    await wait(100);
    expect(fake.replace).toHaveBeenCalledWith("/requests/request-1");

    first.give({ ...emergency, id: "request-2" });
    await wait(100);

    expect(fake.push).toHaveBeenCalledWith("/requests/request-2");
  });

  it("says that a changed report is being sent, while it is", async () => {
    const late = await giveUp(held().answer);
    late.give(stored);
    await wait(100);
    type("What is the problem?", "The tap pours.");
    send();
    await wait(100);

    expect(summaryBox()?.textContent).toContain("It is being sent now.");
    expect(summaryBox()?.textContent).not.toContain("Send it to report");

    tickGas();

    expect(summaryBox()?.textContent).toContain(
      "A report is being sent without what you changed after pressing Send.",
    );
    expect(summaryBox()?.textContent).not.toContain("Send it to report");
  });

  /** A send that the form holds back, between giving up and the late answer. */
  const heldBackAfterGivingUp = async () => {
    const late = await giveUp();
    fireEvent.click(box("None of these"));
    send();
    await wait(100);
    expect(summaryBox()?.textContent).toContain("Your request was not sent");

    return late;
  };

  it("drops the form's own refusal once nothing needs to be sent", async () => {
    const late = await heldBackAfterGivingUp();
    late.give(stored);
    await wait(100);

    expect(summaryBox()?.textContent).not.toContain("was not sent");
    expect(summaryBox()?.textContent).toContain(UNCHANGED);
    expect(screen.queryByText(/Tick what is happening/)).toBeNull();
  });

  it("keeps the form's own refusal while the form holds something unsent", async () => {
    const late = await heldBackAfterGivingUp();
    type("What is the problem?", "The tap pours.");
    late.give(stored);
    await wait(100);

    expect(summaryBox()?.textContent).toContain("Your request was not sent");
    expect(screen.getByRole("group", { name: /Is any of this/ })).toBeTruthy();
    expect(box("You smell gas").getAttribute("aria-invalid")).toBe("true");
    expect(summaryBox()?.textContent).toContain(CHANGED);
  });

  it("shows the guidance of an emergency that comes after giving up", async () => {
    const late = await giveUp();
    late.give(emergency);
    await wait(100);

    expect(screen.getByText("Leave the building now.")).toBeTruthy();
  });

  const leaveWhileSending = async () => {
    const slow = held();
    const queryClient = await renderForm([slow.answer]);
    fill();
    send();
    await nthInput(0);
    cleanup();

    return {
      queryClient,
      answer: async (request: TenantRequestFieldsFragment) => {
        slow.give(request);
        await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      },
    };
  };

  it("takes who left the form to the guidance of an emergency", async () => {
    const { answer } = await leaveWhileSending();
    await answer(emergency);

    expect(fake.push).toHaveBeenCalledWith("/requests/request-1");
  });

  it("pulls nobody away who left, for an ordinary answer", async () => {
    const { answer, queryClient } = await leaveWhileSending();
    queryClient.setQueryData(["my-requests"], { myMaintenanceRequests: [] });
    await answer(stored);

    expect(fake.push).not.toHaveBeenCalled();
    expect(fake.replace).not.toHaveBeenCalled();
    expect(queryClient.getQueryState(["my-requests"])?.isInvalidated).toBe(
      true,
    );
  });

  it.each([
    ["a sign-out", ""],
    ["another person signed in", "uid-other"],
  ])("does nothing with an answer after %s", async (_case, uid) => {
    const { answer, queryClient } = await leaveWhileSending();
    fake.uid = uid;
    await answer(emergency);

    expect(fake.push).not.toHaveBeenCalled();
    expect(fake.replace).not.toHaveBeenCalled();
    expect(
      queryClient.getQueryData(["my-request", "request-1"]),
    ).toBeUndefined();
  });

  const HELD_BACK = /No visit times were saved/;

  it("says that no visit times were saved when they were held back", async () => {
    await renderForm([() => Promise.resolve(emergency)]);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Add another time" }));
    type("Visit 2: from", "2030-01-03T09:00");
    send();

    expect(await screen.findByText(HELD_BACK)).toBeTruthy();
  });

  it("says nothing about visit times that were all sent", async () => {
    await renderForm([() => Promise.resolve(emergency)]);
    fill();
    send();

    await screen.findByText("Leave the building now.");
    expect(screen.queryByText(HELD_BACK)).toBeNull();
  });

  it("marks a missing visit time together with the backend's fields", async () => {
    await renderForm([refusal({ description: ["Too short."] })]);
    fireEvent.click(box("None of these"));
    send();

    await summary();
    expect(describedBy("Visit 1: from")).toContain(NO_VISIT);
    expect(describedBy("What is the problem?")).toContain("Too short.");
  });

  it("asks for no visit time when a danger is ticked", async () => {
    await renderForm([refusal({ description: ["Too short."] })]);
    fireEvent.click(box("Fire, smoke"));
    send();

    await summary();
    expect(screen.queryByText(NO_VISIT)).toBeNull();
  });

  it.each([
    [
      "description",
      "What is the problem?",
      "ab",
      "description must be longer than or equal to 3 characters",
      "Describe the problem in 3 to 2000 characters.",
    ],
    [
      "contactName",
      "Your name",
      "",
      "contactName must be longer than or equal to 1 characters",
      "Enter your name.",
    ],
    [
      "contactPhone",
      "Phone number",
      "call me",
      "contactPhone must be a phone number",
      "Enter a phone number: digits, spaces, + ( ) - only.",
    ],
    [
      "contactPhone",
      "Phone number",
      "555",
      "contactPhone must be longer than or equal to 5 characters",
      "Enter a phone number of 5 to 30 characters.",
    ],
    [
      "contactEmail",
      "Email address",
      "me",
      "contactEmail must be an email",
      "Enter an email address like name@example.com, or leave it empty.",
    ],
    [
      "accessInstructions",
      "How to get in",
      "a".repeat(501),
      "accessInstructions must be shorter than or equal to 500 characters",
      "Use at most 500 characters.",
    ],
  ])(
    "says in plain words what is wrong with %s (%#)",
    async (field, label, value, technical, plain) => {
      await renderForm([refusal({ [field]: [technical] })]);
      fill();
      type(label, value);
      send();

      await summary();
      expect(describedBy(label)).toContain(plain);
      expect(screen.queryByText(technical)).toBeNull();
    },
  );

  it("removes invisible characters from phone and email only", async () => {
    await renderForm();
    fill();
    const text = "a\u200Cb\u200Dc";
    type("What is the problem?", text);
    type("Your name", text);
    type("Phone number", "\u202A555 0100\u202C\u200B");
    type("Email address", "\u200Btenant@example.test\uFEFF");
    send();

    expect(await nthInput(0)).toMatchObject({
      description: text,
      contactName: text,
      contactPhone: "555 0100",
      contactEmail: "tenant@example.test",
    });
  });

  it("focuses the new visit, and its neighbour after a removal", async () => {
    await renderForm();
    const add = () =>
      fireEvent.click(screen.getByRole("button", { name: "Add another time" }));
    const remove = (visit: number) =>
      fireEvent.click(
        screen.getByRole("button", { name: `Remove visit ${visit}` }),
      );
    add();
    expect(document.activeElement).toBe(box("Visit 2: from"));
    add();

    remove(2);
    expect(document.activeElement).toBe(box("Visit 2: from"));
    remove(2);
    expect(document.activeElement).toBe(box("Visit 1: from"));
  });

  it("brings the notice into view after every failed attempt", async () => {
    const scrolled: [Element, unknown][] = [];
    // jsdom has no scrolling, so there is nothing to spy on.
    Element.prototype.scrollIntoView = function (options?: unknown) {
      scrolled.push([this, options]);
    };
    try {
      await renderForm([offline, offline]);
      const toNotice = () =>
        scrolled.filter(([element]) => element === notices()[0]);

      // Refused by the form itself, then twice the same words from the server.
      send();
      await vi.waitFor(() => expect(toNotice()).toHaveLength(1));
      fill();
      send();
      await vi.waitFor(() => expect(toNotice()).toHaveLength(2));
      send();
      await vi.waitFor(() => expect(toNotice()).toHaveLength(3));
      expect(toNotice()[2]?.[1]).toEqual({ block: "start" });
    } finally {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });

  it("cannot say whether it was sent after a server error", async () => {
    await renderForm([
      () =>
        Promise.reject(
          new ApiError("server", "Something went wrong. Please try again."),
        ),
    ]);
    fill();
    send();

    const failure = await summary();
    expect(failure.textContent).toContain(UNCONFIRMED);
    expect(failure.textContent).not.toContain("was not sent");
  });

  it.each([
    [
      "2029-12-31T09:00",
      "2029-12-31T11:00",
      "until",
      "A visit must end in the future.",
    ],
    [
      "2030-01-02T11:00",
      "2030-01-02T09:00",
      "until",
      "A visit must end after it starts.",
    ],
    [
      "2030-03-05T09:00",
      "2030-03-05T11:00",
      "from",
      "A visit must start within 60 days.",
    ],
    [
      "2030-01-02T09:00",
      "2030-01-03T10:00",
      "until",
      "A visit can last at most 24 hours.",
    ],
  ])(
    "reports the visit %s to %s along with the other wrong fields",
    async (from, until, control, message) => {
      await renderForm([refusal({ description: ["Too short."] })]);
      fill();
      // An empty row first: the message belongs to the second one.
      fireEvent.click(screen.getByRole("button", { name: "Add another time" }));
      type("Visit 1: from", "");
      type("Visit 1: until", "");
      type("Visit 2: from", from);
      type("Visit 2: until", until);
      send();

      await summary();
      expect(describedBy(`Visit 2: ${control}`)).toContain(message);
      expect(describedBy("What is the problem?")).toContain("Too short.");
    },
  );

  it("does not report a past visit when a danger is ticked", async () => {
    await renderForm([refusal({ description: ["Too short."] })]);
    fill();
    fireEvent.click(box("Fire, smoke"));
    type("Visit 1: from", "2029-12-31T09:00");
    type("Visit 1: until", "2029-12-31T11:00");
    send();

    await summary();
    expect(screen.queryByText("A visit must end in the future.")).toBeNull();
  });

  it("puts the advice about a slow send below the button", async () => {
    await renderForm([held().answer]);
    fill();
    vi.useFakeTimers();
    send();
    await wait(10_500);

    const button = screen.getByRole("button", { name: "Sending…" });
    expect(
      button.compareDocumentPosition(screen.getByText(SLOW)) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("fails at once without a connection, instead of waiting", async () => {
    await renderForm([offline]);
    fill();
    onlineManager.setOnline(false);
    send();

    expect((await summary()).textContent).toContain(UNCONFIRMED);
    expect(sent).toHaveLength(1);
  });

  const NOT_PART =
    /What you changed after pressing Send is not part of this request/;
  const gasEmergency: TenantRequestFieldsFragment = {
    ...emergency,
    id: "request-2",
    safetyGuidance: [
      { title: "Possible gas leak", steps: ["Do not use any switch."] },
    ],
  };
  const region = () =>
    screen.getByRole("region", { name: "Emergency: read this now" });

  /** A send given up on, then a second one with a danger added. */
  const twoUnderWay = async () => {
    const first = held();
    const second = held();
    await renderForm([first.answer, second.answer]);
    fill();
    vi.useFakeTimers();
    send();
    await wait(31_000);
    fireEvent.click(box("You smell gas"));
    send();
    await wait(100);

    return { first, second };
  };

  it.each([["first"], ["second"]])(
    "keeps the guidance of both emergencies when the %s send answers first",
    async (which) => {
      const { first, second } = await twoUnderWay();
      const answers = [
        () => first.give(emergency),
        () => second.give(gasEmergency),
      ];
      if (which === "second") answers.reverse();
      answers[0]?.();
      await wait(100);
      screen.getByRole("link", { name: "Back to your requests" }).focus();
      answers[1]?.();
      await wait(100);

      expect(screen.getByText("Leave the building now.")).toBeTruthy();
      expect(screen.getByText("Do not use any switch.")).toBeTruthy();
      expect(document.activeElement).toBe(region());
      expect(screen.getByText(/Your requests are saved/)).toBeTruthy();
      // The second send held what the form holds.
      expect(screen.queryByText(NOT_PART)).toBeNull();
    },
  );

  it("keeps the guidance when a later answer is no emergency", async () => {
    const { first, second } = await twoUnderWay();
    first.give(emergency);
    await wait(100);
    second.give({ ...stored, id: "request-2" });
    await wait(100);

    expect(screen.getByText("Leave the building now.")).toBeTruthy();
    expect(screen.getByText(NOT_PART)).toBeTruthy();
    expect(fake.replace).not.toHaveBeenCalled();
  });

  it("announces a late answer without taking the focus from a field", async () => {
    const late = await giveUp();
    box("What is the problem?").focus();
    type("What is the problem?", "The tap pours.");
    late.give(stored);
    await wait(100);

    expect(summaryBox()?.textContent).toContain("Your request is saved");
    expect(document.activeElement).toBe(box("What is the problem?"));
  });

  it("announces a failure without taking the focus from a field", async () => {
    let fail: (error: Error) => void = () => undefined;
    await renderForm([
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    ]);
    fill();
    send();
    await nthInput(0);
    box("Your name").focus();
    await act(async () => {
      fail(new ApiError("network", "Could not reach the server."));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect((await summary()).textContent).toContain(UNCONFIRMED);
    expect(document.activeElement).toBe(box("Your name"));
  });

  it("shows an earlier report's emergency above a form being filled in", async () => {
    const { answer } = await leaveWhileSending();
    await renderForm([() => Promise.resolve({ ...stored, id: "request-2" })]);
    type("What is the problem?", "The window is stuck.");
    box("What is the problem?").focus();
    await answer(emergency);

    expect(fake.push).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(region());
    expect(screen.getByText("Leave the building now.")).toBeTruthy();
    expect(screen.getByText(/a report you sent before/)).toBeTruthy();
    expect(box("What is the problem?").value).toBe("The window is stuck.");

    // Sending the new one does not lead away from that guidance.
    fireEvent.click(box("None of these"));
    type("Visit 1: from", "2030-01-02T09:00");
    type("Visit 1: until", "2030-01-02T11:00");
    send();

    await vi.waitFor(() =>
      expect(summaryBox()?.textContent).toContain("Your request is saved"),
    );
    expect(fake.replace).not.toHaveBeenCalled();
    expect(screen.getByText("Leave the building now.")).toBeTruthy();
    // Sent now, and the page says nothing else.
    expect(summaryBox()?.textContent).toContain(UNCHANGED);
    expect(screen.queryByText(/has not been sent/)).toBeNull();
    expect(screen.getByText(/a report you sent before/)).toBeTruthy();
  });

  it("no longer says that nothing was sent once Send was pressed", async () => {
    const { answer } = await leaveWhileSending();
    await renderForm([offline]);
    type("What is the problem?", "The window is stuck.");
    await answer(emergency);
    expect(screen.getByText(/has not been sent/)).toBeTruthy();
    fireEvent.click(box("None of these"));
    type("Visit 1: from", "2030-01-02T09:00");
    type("Visit 1: until", "2030-01-02T11:00");
    send();

    expect((await summary()).textContent).toContain(UNCONFIRMED);
    expect(screen.queryByText(/has not been sent/)).toBeNull();
    expect(screen.getByText(/a report you sent before/)).toBeTruthy();
  });

  it("goes to the emergency from a new form that nothing was entered in", async () => {
    const { answer } = await leaveWhileSending();
    await renderForm();
    await answer(emergency);

    expect(fake.push).toHaveBeenCalledWith("/requests/request-1");
  });

  const GONE = "This home is no longer linked to your account";
  const unitNotFound: Answer = () =>
    Promise.reject(new ApiError("request", "Unit not found."));
  const flats = [1, 2, 3].map((number) =>
    unit(`unit-${number}`, `Flat ${number}`),
  );
  const choice = () => box("Which home is this about?");

  /** Sends for the first of `homes`, whose tenancy has ended by then. */
  const sendForEndedHome = async (homes: UnitFieldsFragment[]) => {
    const linked = [...homes];
    await renderForm([unitNotFound], linked);
    fill();
    if (homes.length > 1) type("Which home is this about?", "unit-1");
    linked.shift();
    send();
  };

  it("offers the homes that are left when one is taken away", async () => {
    await sendForEndedHome(flats);

    await vi.waitFor(() => expect(summaryBox()?.textContent).toContain(GONE));
    expect(screen.queryByRole("option", { name: /Flat 1/ })).toBeNull();
    expect(screen.getByRole("option", { name: /Flat 2/ })).toBeTruthy();
    expect(choice().value).toBe("");
    expect(document.activeElement).toBe(summaryBox());
    expect(box("What is the problem?").value).toBe("The tap drips.");

    // Nothing goes out for the home that is gone.
    send();
    expect(sent).toHaveLength(1);
    type("Which home is this about?", "unit-3");
    send();

    expect((await nthInput(1))?.unitId).toBe("unit-3");
  });

  it("shows the one home that is left and keeps what was typed", async () => {
    await sendForEndedHome(flats.slice(0, 2));

    await vi.waitFor(() => expect(summaryBox()?.textContent).toContain(GONE));
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByText(/Flat 2, Test House/)).toBeTruthy();
    expect(box("What is the problem?").value).toBe("The tap drips.");
    send();

    expect((await nthInput(1))?.unitId).toBe("unit-2");
  });

  it("says that no home is linked when none is left", async () => {
    await sendForEndedHome([HOME]);

    const text = await screen.findByText(/No home is linked/);
    expect(text.getAttribute("role")).toBe("alert");
    expect(notices()).toHaveLength(1);
  });

  it("keeps the home and the failure when the home is still linked", async () => {
    await renderForm([unitNotFound], flats);
    fill();
    type("Which home is this about?", "unit-2");
    send();

    expect((await summary()).textContent).toContain("Unit not found.");
    expect(choice().value).toBe("unit-2");
    expect(summaryBox()?.textContent).not.toContain(GONE);
  });
});
