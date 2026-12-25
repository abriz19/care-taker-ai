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
  visitWindows: [],
  permissionToEnter: false,
  contactName: "Test Tenant",
  contactPhone: "555 0100",
  safetyGuidance: [],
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
      if (document === MyUnitsDocument) return { myUnits: units };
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
const NO_VISIT = "Add at least one time when someone can visit.";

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
    expect(document.activeElement).toBe(guidance);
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

  const giveUp = async () => {
    const late = held();
    await renderForm([late.answer]);
    fill();
    vi.useFakeTimers();
    send();
    await wait(31_000);

    return late;
  };

  it("ignores an ordinary answer that comes after giving up", async () => {
    const late = await giveUp();
    late.give(stored);
    await wait(100);

    expect(fake.replace).not.toHaveBeenCalled();
    expect(box("What is the problem?").value).toBe("The tap drips.");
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

  it("fails at once without a connection, instead of waiting", async () => {
    await renderForm([offline]);
    fill();
    onlineManager.setOnline(false);
    send();

    expect((await summary()).textContent).toContain(UNCONFIRMED);
    expect(sent).toHaveLength(1);
  });
});
