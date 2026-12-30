import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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
  ReviewMaintenanceRequestDocument,
  type ManagedRequestFieldsFragment,
} from "@abriz/types";

import { ManagedRequestDetail } from "./ManagedRequestDetail";

const fake = vi.hoisted(() => ({ request: vi.fn() }));
/** Who is signed in. */
let uid: string | undefined;

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("~/libs/api/client", () => ({ apiClient: { request: fake.request } }));
vi.mock("~/libs/firebase", () => ({
  getFirebaseAuth: () => ({
    currentUser: uid ? { uid } : null,
  }),
}));

/** Waiting for a person: the AI is not sure. */
const unsure: ManagedRequestFieldsFragment = {
  id: "request-1",
  status: "TRIAGING",
  urgency: null,
  category: null,
  reviewReason: "LOW_CONFIDENCE",
  reviewable: true,
  hazards: [],
  safetyRules: [],
  description: "Smoke in the kitchen.",
  permissionToEnter: true,
  contactName: "Test Tenant",
  contactPhone: "555 0100",
  createdAt: "2030-01-01T09:00:00.000Z",
  updatedAt: "2030-01-01T09:00:00.000Z",
  unit: {
    id: "unit-1",
    label: "Flat 1",
    propertyName: "Test House",
    propertyAddress: "1 Test Street",
  },
  photos: [],
  visitWindows: [],
  triage: {
    category: "PLUMBING",
    urgency: "ROUTINE",
    hazards: [],
    suspectedCause: "A worn tap washer.",
    safetyConcerns: [],
    confidence: "LOW",
    questions: [],
    createdAt: "2030-01-01T09:05:00.000Z",
  },
  clarifications: [],
  activities: [],
};
const aiEmergency: Partial<ManagedRequestFieldsFragment> = {
  status: "EMERGENCY",
  urgency: "EMERGENCY",
  category: "ELECTRICAL",
  reviewReason: null,
  hazards: ["ELECTRICAL"],
  triage: {
    category: "ELECTRICAL",
    urgency: "EMERGENCY",
    hazards: ["ELECTRICAL"],
    suspectedCause: "A damaged socket.",
    safetyConcerns: ["Risk of an electric shock."],
    confidence: "HIGH",
    questions: [],
    createdAt: "2030-01-01T09:05:00.000Z",
  },
};

const decided: ManagedRequestFieldsFragment = {
  ...unsure,
  status: "READY_FOR_DISPATCH",
  urgency: "URGENT",
  category: "PLUMBING",
  reviewReason: null,
  reviewable: false,
  activities: [
    {
      id: "activity-1",
      type: "MANAGER_REVIEWED",
      byUser: true,
      fromStatus: "TRIAGING",
      toStatus: "READY_FOR_DISPATCH",
      note: "PLUMBING, URGENT",
      createdAt: "2030-01-01T10:00:00.000Z",
    },
  ],
};

const server = { current: unsure };
const sent: unknown[] = [];
let client: QueryClient;
/** Set to hold back the next load, so that it is answered after a save. */
let heldLoad: Promise<ManagedRequestFieldsFragment> | undefined;
const LATER = "2030-01-01T11:00:00.000Z";
const SEEN = "2030-01-01T09:00:00.000Z";

const open = async (
  change: Partial<ManagedRequestFieldsFragment> = {},
  review: () => Promise<ManagedRequestFieldsFragment> = () =>
    Promise.resolve(decided),
) => {
  server.current = { ...unsure, ...change };
  fake.request.mockImplementation(
    async (document: unknown, variables: { input: unknown }) => {
      if (document !== ReviewMaintenanceRequestDocument) {
        const load = heldLoad;
        heldLoad = undefined;

        return { managedMaintenanceRequest: (await load) ?? server.current };
      }
      sent.push(variables.input);
      server.current = await review();

      return { reviewMaintenanceRequest: server.current };
    },
  );
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client = queryClient;
  render(
    <QueryClientProvider client={queryClient}>
      <ManagedRequestDetail id="request-1" />
    </QueryClientProvider>,
  );
  await screen.findByText("Smoke in the kitchen.");

  /** What a load finds when somebody else was faster. */
  return async (next: Partial<ManagedRequestFieldsFragment>) => {
    server.current = { ...unsure, ...next };
    await act(() => queryClient.invalidateQueries());
    await settle();
  };
};

const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 20)));
const select = (name: "Category" | "Urgency") =>
  screen.getByRole<HTMLSelectElement>("combobox", { name });
const choose = (name: "Category" | "Urgency", value: string) =>
  fireEvent.change(select(name), { target: { value } });
const save = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Save decision" }));
  await settle();
};
const click = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
};
const form = () => screen.queryByRole("form", { name: "Your decision" });
const question = () =>
  screen.queryByRole("group", { name: /Lower this emergency/ });
const REPLACED = /This request changed while you had it open/;
const raise = () => click("Raise to emergency");
const describedBy = (element: HTMLElement) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent);

describe("the manager's decision", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sent.length = 0;
    uid = "manager-1";
    heldLoad = undefined;
  });
  afterEach(cleanup);

  it("starts with the AI's suggestion and says so", async () => {
    await open();

    expect(select("Category").value).toBe("PLUMBING");
    expect(describedBy(select("Category"))).toContain(
      "Suggested by the AI: Plumbing. Not decided yet.",
    );
    expect(select("Urgency").value).toBe("ROUTINE");
    expect(describedBy(select("Urgency"))).toContain(
      "Suggested by the AI: Routine. Not decided yet.",
    );
  });

  it("starts with the values of the request and says whose they are", async () => {
    await open(aiEmergency);

    expect(select("Urgency").value).toBe("EMERGENCY");
    expect(describedBy(select("Urgency"))).toContain(
      "Now: Emergency, from the AI's assessment.",
    );
  });

  it("is not offered when the request cannot be reviewed", async () => {
    await open({ reviewable: false });

    expect(form()).toBeNull();
  });

  it("asks for both values when there is no suggestion", async () => {
    await open({ triage: null, reviewReason: "AI_REFUSED" });
    await save();

    expect(describedBy(select("Category"))).toContain("Choose a category.");
    expect(describedBy(select("Urgency"))).toContain("Choose an urgency.");
    expect(document.activeElement).toBe(select("Category"));
    expect(sent).toHaveLength(0);
  });

  it("saves, says so and shows the decision in the history", async () => {
    await open();
    choose("Urgency", "URGENT");
    await save();

    expect(sent).toEqual([
      {
        requestId: "request-1",
        category: "PLUMBING",
        urgency: "URGENT",
        seenUpdatedAt: SEEN,
      },
    ]);
    expect(document.activeElement?.textContent).toBe("Your decision is saved.");
    expect(
      screen.getByText("Category: Plumbing. Urgency: Urgent."),
    ).toBeTruthy();
    // Decided: only raising is left, and no word that somebody else did it.
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByText(REPLACED)).toBeNull();
  });

  it("keeps a rule's emergency and lets the category be set", async () => {
    await open({
      status: "EMERGENCY",
      urgency: "EMERGENCY",
      safetyRules: ["ANSWER_SMELL_OF_GAS"],
      hazards: ["GAS_LEAK"],
    });

    expect(screen.queryByRole("combobox", { name: "Urgency" })).toBeNull();
    expect(form()?.textContent).toContain(
      "A safety rule raised this emergency, so its urgency cannot be lowered.",
    );
    expect(
      screen.getByText("The tenant did not rule out a smell of gas"),
    ).toBeTruthy();

    choose("Category", "HEATING_COOLING");
    await save();

    expect(question()).toBeNull();
    expect(sent).toEqual([
      {
        requestId: "request-1",
        category: "HEATING_COOLING",
        urgency: "EMERGENCY",
        seenUpdatedAt: SEEN,
      },
    ]);
  });

  it("asks before lowering the AI's emergency and names its report", async () => {
    await open(aiEmergency);
    choose("Urgency", "URGENT");
    await save();

    expect(sent).toHaveLength(0);
    expect(document.activeElement).toBe(question());
    for (const part of [
      "Lower this emergency to Urgent?",
      "Urgency: Emergency",
      "Dangers: Electrical danger",
      "Risk of an electric shock.",
      "A damaged socket.",
    ]) {
      expect(question()?.textContent).toContain(part);
    }

    await click("Yes, lower it");

    expect(sent).toEqual([
      {
        requestId: "request-1",
        category: "ELECTRICAL",
        urgency: "URGENT",
        seenUpdatedAt: SEEN,
      },
    ]);
  });

  it("sends nothing when the emergency is kept", async () => {
    await open(aiEmergency);
    choose("Urgency", "ROUTINE");
    await save();
    await click("Keep it an emergency");

    expect(question()).toBeNull();
    expect(select("Urgency").value).toBe("EMERGENCY");
    expect(sent).toHaveLength(0);
  });

  it("does not ask when the emergency stays", async () => {
    await open(aiEmergency);
    await save();

    expect(question()).toBeNull();
    expect(sent).toHaveLength(1);
  });

  it("sends once however often the button is used", async () => {
    let give: (request: ManagedRequestFieldsFragment) => void = () => undefined;
    await open(
      {},
      () =>
        new Promise((resolve) => {
          give = resolve;
        }),
    );
    await save();
    const button = screen.getByRole<HTMLButtonElement>("button", {
      name: "Saving…",
    });
    fireEvent.click(button);
    const element = button.closest("form");
    if (element) fireEvent.submit(element);
    await settle();

    expect(button.disabled).toBe(true);
    expect(sent).toHaveLength(1);
    give(decided);
    await settle();
  });

  it("loads the request again after a conflict and says so", async () => {
    await open({}, () => {
      server.current = { ...decided, urgency: "ROUTINE" };

      return Promise.reject(
        new ApiError("request", "This request cannot be reviewed now."),
      );
    });
    await save();

    expect(document.activeElement?.textContent).toBe(
      "Your decision was not saved. This request cannot be reviewed now. The request is loaded again: check it before you decide.",
    );
    expect(await screen.findByText("Ready for dispatch")).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("does not claim a result after a lost connection", async () => {
    await open({}, () =>
      Promise.reject(new ApiError("network", "Could not reach the server.")),
    );
    choose("Urgency", "URGENT");
    await save();

    expect(document.activeElement?.textContent).toContain(
      "We could not confirm that your decision was saved.",
    );
    expect(select("Urgency").value).toBe("URGENT");
  });

  it("offers only to raise a request that is ready for dispatch", async () => {
    await open({ ...decided });

    expect(screen.queryByRole("combobox")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Raise to emergency" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save decision" })).toBeNull();
  });

  it("asks before raising and keeps the category", async () => {
    await open({ ...decided }, () =>
      Promise.resolve({
        ...decided,
        status: "EMERGENCY",
        urgency: "EMERGENCY",
        reviewable: true,
      }),
    );
    await raise();

    expect(sent).toHaveLength(0);
    const asked = screen.getByRole("group", {
      name: "Raise this request to an emergency?",
    });
    expect(document.activeElement).toBe(asked);
    await click("Yes, raise it");

    expect(sent).toEqual([
      {
        requestId: "request-1",
        category: "PLUMBING",
        urgency: "EMERGENCY",
        seenUpdatedAt: SEEN,
      },
    ]);
    expect(document.activeElement?.textContent).toBe("Your decision is saved.");
    expect(screen.queryByText(REPLACED)).toBeNull();
  });

  it("raises nothing when cancelled", async () => {
    await open({ ...decided });
    await raise();
    await click("Cancel");

    expect(sent).toHaveLength(0);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Raise to emergency" }),
    );
  });

  it.each([
    [
      "the tenant answered",
      { reviewReason: null, reviewable: false },
      "The tenant answered, and the request is being assessed again.",
    ],
    [
      "a rule raised it",
      {
        status: "EMERGENCY",
        urgency: "EMERGENCY",
        safetyRules: ["SPARKS"],
        reviewReason: null,
        reviewable: false,
      },
      "A safety rule made it an emergency, so there is nothing left to decide.",
    ],
    [
      "it was decided",
      { ...decided },
      "It is ready for dispatch now, so you can only raise it to an emergency.",
    ],
  ] as const)(
    "says why the form is gone after %s",
    async (_case, next, reason) => {
      const reload = await open();
      select("Category").focus();
      await reload(next as Partial<ManagedRequestFieldsFragment>);

      expect(screen.getByText(REPLACED).textContent).toContain(reason);
      expect(
        screen.getByText(REPLACED).closest('[role="status"]'),
      ).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: "Save decision" }),
      ).toBeNull();
    },
  );

  it("says so also after the manager's own decision", async () => {
    const reload = await open();
    await save();
    await reload({
      ...decided,
      status: "EMERGENCY",
      urgency: "EMERGENCY",
      safetyRules: ["SPARKS"],
    });

    expect(screen.getByText(REPLACED).textContent).toContain(
      "A safety rule made it an emergency",
    );
    expect(screen.queryByRole("button", { name: /Raise/ })).toBeNull();
  });

  it("says nothing when a load leaves the form as it was", async () => {
    const reload = await open();
    choose("Urgency", "URGENT");
    await reload({ updatedAt: "2030-01-01T11:00:00.000Z" });

    expect(screen.queryByText(REPLACED)).toBeNull();
    expect(select("Urgency").value).toBe("URGENT");
  });

  const ruled: Partial<ManagedRequestFieldsFragment> = {
    status: "EMERGENCY",
    urgency: "EMERGENCY",
    safetyRules: ["SPARKS"],
    reviewReason: "AI_UNAVAILABLE",
  };

  it.each([
    [
      "the AI's retry succeeded",
      "TRIAGE_COMPLETED",
      "The AI assessment has finished, so there is nothing left to decide.",
    ],
    [
      "it was decided elsewhere",
      "MANAGER_REVIEWED",
      "A manager has decided it, so there is nothing left to decide.",
    ],
  ] as const)(
    "says why the form of a rule's emergency is gone when %s",
    async (_case, type, reason) => {
      const reload = await open(ruled);
      await reload({
        ...ruled,
        category: "ELECTRICAL",
        reviewReason: null,
        reviewable: false,
        activities: [
          { id: "a-2", type, byUser: false, createdAt: "2030-01-01T10:00Z" },
        ],
      });

      expect(screen.getByText(REPLACED).textContent).toContain(reason);
    },
  );

  const conflict = (next: Partial<ManagedRequestFieldsFragment>) => () => {
    server.current = { ...unsure, updatedAt: LATER, ...next };

    return Promise.reject(
      new ApiError(
        "request",
        "This request has changed since the page was loaded.",
      ),
    );
  };

  it("keeps the choice after a conflict and then names the new version", async () => {
    await open({}, conflict({}));
    choose("Urgency", "URGENT");
    await save();

    expect(document.activeElement?.textContent).toContain(
      "Your decision was not saved. This request has changed since the page was loaded. The request is loaded again: check it before you decide.",
    );
    expect(select("Urgency").value).toBe("URGENT");

    await save();

    expect(sent).toMatchObject([
      { urgency: "URGENT", seenUpdatedAt: SEEN },
      { urgency: "URGENT", seenUpdatedAt: LATER },
    ]);
  });

  it("asks about an emergency that the conflict brought", async () => {
    await open({}, conflict(aiEmergency));
    choose("Urgency", "URGENT");
    await save();
    await save();

    expect(question()?.textContent).toContain("Risk of an electric shock.");
    expect(sent).toHaveLength(1);
  });

  it("says after a conflict that nothing is left to decide", async () => {
    await open(
      {},
      conflict({ ...ruled, reviewReason: null, reviewable: false }),
    );
    await save();

    expect(screen.getByText(REPLACED).textContent).toContain(
      "nothing left to decide",
    );
    expect(form()).toBeNull();
  });

  const closedByRule: Partial<ManagedRequestFieldsFragment> = {
    status: "EMERGENCY",
    urgency: "EMERGENCY",
    safetyRules: ["SPARKS"],
    reviewReason: null,
    reviewable: false,
  };

  it("leaves a manager who is only reading where they are", async () => {
    const reload = await open();
    await reload(closedByRule);

    expect(screen.getByText(REPLACED)).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves the focus alone once the manager has left the form", async () => {
    const reload = await open();
    select("Category").focus();
    select("Category").blur();
    await reload(closedByRule);

    expect(document.activeElement).toBe(document.body);
  });

  it("moves on to the notice when a rule takes the urgency field away", async () => {
    const reload = await open();
    select("Urgency").focus();
    await reload({ ...ruled, updatedAt: LATER });

    expect(document.activeElement).toBe(
      screen.getByText(REPLACED).parentElement,
    );
    expect(screen.getByText(REPLACED).textContent).toContain(
      "A safety rule made it an emergency, so its urgency cannot be lowered.",
    );
  });

  it("does not lose the focus at a second change", async () => {
    const reload = await open();
    await reload({ ...ruled, updatedAt: LATER });
    select("Category").focus();
    await reload(closedByRule);

    expect(document.activeElement).toBe(
      screen.getByText(REPLACED).parentElement,
    );
  });

  const WITHDRAWN = /changed while you were being asked, so nothing was sent/;

  it("takes its question back when the request changes under it", async () => {
    const reload = await open(aiEmergency);
    choose("Urgency", "URGENT");
    await save();
    await reload({ ...aiEmergency, updatedAt: LATER, hazards: ["GAS_LEAK"] });

    expect(question()).toBeNull();
    expect(document.activeElement?.textContent).toMatch(WITHDRAWN);
    expect(select("Urgency").value).toBe("URGENT");
    expect(sent).toHaveLength(0);

    await save();

    expect(screen.queryByText(WITHDRAWN)).toBeNull();
    expect(question()?.textContent).toContain("Gas leak");
    await click("Yes, lower it");
    expect(sent).toMatchObject([{ seenUpdatedAt: LATER }]);
  });

  it("leaves the focus where it is when it takes its question back", async () => {
    const reload = await open(aiEmergency);
    choose("Urgency", "URGENT");
    await save();
    select("Category").focus();
    await reload({ ...aiEmergency, updatedAt: LATER });

    expect(screen.getByText(WITHDRAWN)).toBeTruthy();
    expect(document.activeElement).toBe(select("Category"));
  });

  it("asks before lowering an emergency that came in under the form", async () => {
    const reload = await open();
    choose("Urgency", "URGENT");
    select("Urgency").focus();
    await reload({ ...aiEmergency, updatedAt: LATER });

    expect(select("Urgency").value).toBe("URGENT");
    expect(document.activeElement).toBe(select("Urgency"));

    await save();

    expect(question()).toBeTruthy();
    expect(sent).toHaveLength(0);
  });

  it("is not undone by a load that was under way when it was saved", async () => {
    await open();
    let answer: (request: ManagedRequestFieldsFragment) => void = () =>
      undefined;
    heldLoad = new Promise((resolve) => {
      answer = resolve;
    });
    void client.invalidateQueries({ queryKey: ["managed-request"] });
    await settle();
    await save();
    answer(unsure);
    await settle();

    expect(screen.getByText("Ready for dispatch")).toBeTruthy();
  });

  it("does not put a decision into the cache that signing out emptied", async () => {
    let give: (request: ManagedRequestFieldsFragment) => void = () => undefined;
    await open(
      {},
      () =>
        new Promise((resolve) => {
          give = resolve;
        }),
    );
    await save();
    cleanup();
    client.clear();
    uid = undefined;
    give(decided);
    await settle();

    expect(
      client.getQueryData(["managed-request", "request-1"]),
    ).toBeUndefined();
  });

  it("shows what the tenant was asked and answered", async () => {
    await open({
      status: "NEEDS_INFORMATION",
      reviewReason: null,
      clarifications: [
        {
          id: "q-1",
          question: "Is the problem getting worse?",
          kind: "YES_NO",
          answer: "NOT_SURE",
        },
        { id: "q-2", question: "When did it start?", kind: "TEXT" },
      ],
    });

    const questions = screen.getByText("Questions to the tenant").parentElement;
    expect(questions?.textContent).toContain(
      "Is the problem getting worse?Not sure",
    );
    expect(questions?.textContent).toContain("When did it start?No answer");
    expect(form()?.textContent).toContain("The tenant has not answered yet.");
  });
});
