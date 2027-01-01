import type { ReactNode } from "react";
import {
  focusManager,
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
  ManagedMaintenanceRequestsDocument,
  ReviewMaintenanceRequestDocument,
  type ManagedRequestFieldsFragment,
} from "@abriz/types";

import { ManagedRequestDetail } from "./ManagedRequestDetail";
import { ManagedRequestList } from "./ManagedRequestList";

const fake = vi.hoisted(() => ({
  replace: vi.fn(),
  request: vi.fn(),
  search: "",
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: fake.replace }),
  useSearchParams: () => new URLSearchParams(fake.search),
}));
vi.mock("~/libs/api/client", () => ({ apiClient: { request: fake.request } }));

const request: ManagedRequestFieldsFragment = {
  id: "request-1",
  status: "EMERGENCY",
  urgency: "EMERGENCY",
  category: null,
  hazards: ["FIRE"],
  safetyRules: ["FIRE_OR_SMOKE", "REPORTED_FIRE", "A_NEW_RULE"],
  description: "Smoke in the kitchen.",
  permissionToEnter: true,
  accessInstructions: "Ring twice.",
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
  reviewable: false,
  clarifications: [],
  activities: [
    {
      id: "activity-1",
      type: "SAFETY_CHECKED",
      byUser: false,
      fromStatus: "SUBMITTED",
      toStatus: "EMERGENCY",
      note: "FIRE_OR_SMOKE, REPORTED_FIRE",
      createdAt: "2030-01-01T09:00:00.000Z",
    },
  ],
};

const renderWithClient = (children: ReactNode) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {children}
    </QueryClientProvider>,
  );

const page = (totalCount: number, items = [request]) => ({
  managedMaintenanceRequests: { totalCount, items },
});

const sentVariables = () => fake.request.mock.calls[0]?.[1] as unknown;

const triage: NonNullable<ManagedRequestFieldsFragment["triage"]> = {
  category: "PLUMBING",
  urgency: "ROUTINE",
  hazards: ["FLOODING"],
  suspectedCause: "A worn tap washer.",
  safetyConcerns: ["Water on the floor."],
  confidence: "MEDIUM",
  questions: ["Is the water still running?"],
  createdAt: "2030-01-01T09:05:00.000Z",
};
/** An assessed request on which no rule fired. */
const assessed: ManagedRequestFieldsFragment = {
  ...request,
  status: "READY_FOR_DISPATCH",
  urgency: "ROUTINE",
  category: "PLUMBING",
  hazards: [],
  safetyRules: [],
  triage,
  activities: [],
};
const showRequest = async (change: Partial<ManagedRequestFieldsFragment>) => {
  fake.request.mockResolvedValue({
    managedMaintenanceRequest: { ...assessed, ...change },
  });
  renderWithClient(<ManagedRequestDetail id="request-1" />);
  await screen.findByText("Smoke in the kitchen.");
};
const suggestion = () =>
  screen.queryByRole("region", { name: "AI suggestion" });
const needsReview = () =>
  screen.queryByRole("region", { name: "Needs review" });
const REVIEW_FILTER = "Needs review, or waiting for the tenant's answers";
const RUNNING =
  "The AI assessment is still running. It appears here by itself when it is finished.";

describe("the manager's requests", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    fake.search = "";
  });
  afterEach(cleanup);

  it("lists requests in the API's order with a link to each", async () => {
    const second = {
      ...request,
      id: "request-2",
      status: "SUBMITTED" as const,
      urgency: null,
      description: "The tap drips.",
    };
    fake.request.mockResolvedValue(page(2, [request, second]));
    renderWithClient(<ManagedRequestList />);

    const links = await screen.findAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/manage/request-1",
      "/manage/request-2",
    ]);
    expect(links[0]?.textContent).toContain("Urgency: Emergency");
    expect(links[1]?.textContent).toContain("Urgency not assessed");
  });

  it("takes filters and page from the URL", async () => {
    fake.search = "status=EMERGENCY&urgency=URGENT&page=2";
    fake.request.mockResolvedValue(page(60));
    renderWithClient(<ManagedRequestList />);

    expect(await screen.findByText("Page 2 of 3")).toBeTruthy();
    expect(sentVariables()).toEqual({
      filter: { status: "EMERGENCY", urgency: "URGENT" },
      page: 2,
    });
    expect(
      screen.getByRole("link", { name: "Next page" }).getAttribute("href"),
    ).toBe("/manage?status=EMERGENCY&urgency=URGENT&page=3");
    expect(
      screen.getByRole("link", { name: "Previous page" }).getAttribute("href"),
    ).toBe("/manage?status=EMERGENCY&urgency=URGENT");
  });

  it("ignores values in the URL that are no filters", async () => {
    fake.search = "status=toString&urgency=NOW&page=-1";
    fake.request.mockResolvedValue(page(1));
    renderWithClient(<ManagedRequestList />);

    await screen.findByText("1 request");
    expect(sentVariables()).toEqual({
      filter: { status: null, urgency: null },
      page: 1,
    });
  });

  it("puts a chosen filter into the URL and starts at page 1", () => {
    fake.search = "urgency=URGENT&page=2";
    fake.request.mockResolvedValue(page(60));
    renderWithClient(<ManagedRequestList />);
    fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "SUBMITTED" },
    });

    expect(fake.replace).toHaveBeenCalledWith(
      "/manage?status=SUBMITTED&urgency=URGENT",
    );
  });

  it("says when no request matches the filters", async () => {
    fake.search = "status=TRIAGING";
    fake.request.mockResolvedValue(page(0, []));
    renderWithClient(<ManagedRequestList />);

    expect(
      await screen.findByText("No request matches these filters."),
    ).toBeTruthy();
  });

  it("shows why the list could not be loaded", async () => {
    fake.request.mockRejectedValue(
      new ApiError("network", "Could not reach the server."),
    );
    renderWithClient(<ManagedRequestList />);

    await vi.waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Could not reach the server.",
      ),
    );
  });

  it("shows the rules and the history in plain words", async () => {
    fake.request.mockResolvedValue({ managedMaintenanceRequest: request });
    renderWithClient(<ManagedRequestDetail id="request-1" />);

    expect(
      await screen.findByText("The text mentions fire or smoke"),
    ).toBeTruthy();
    expect(screen.getByText("The tenant ticked: Fire")).toBeTruthy();
    expect(screen.getByText("Other safety rule (A_NEW_RULE)")).toBeTruthy();
    expect(screen.getByText("Safety check found a danger")).toBeTruthy();
    expect(
      screen.getByText(
        "The text mentions fire or smoke; The tenant ticked: Fire",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Smoke in the kitchen.")).toBeTruthy();
    expect(screen.getByText("Ring twice.")).toBeTruthy();
    expect(screen.getByText("No visit times given.")).toBeTruthy();
  });

  it("names an activity it does not know", async () => {
    fake.request.mockResolvedValue({
      managedMaintenanceRequest: {
        ...request,
        activities: [{ ...request.activities[0], type: "SOMETHING_NEW" }],
      },
    });
    renderWithClient(<ManagedRequestDetail id="request-1" />);

    expect(
      await screen.findByText("Other activity (SOMETHING_NEW)"),
    ).toBeTruthy();
  });

  it("shows that a request was not found", async () => {
    fake.request.mockRejectedValue(
      new ApiError("request", "Request not found."),
    );
    renderWithClient(<ManagedRequestDetail id="request-1" />);

    await vi.waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("Request not found."),
    );
  });

  it("shows access, contact and availability", async () => {
    fake.request.mockResolvedValue({
      managedMaintenanceRequest: {
        ...request,
        permissionToEnter: false,
        accessInstructions: null,
        contactEmail: "tenant@example.test",
        visitWindows: [
          {
            startsAt: "2030-01-02T09:00:00.000Z",
            endsAt: "2030-01-02T11:00:00.000Z",
          },
        ],
      },
    });
    renderWithClient(<ManagedRequestDetail id="request-1" />);

    expect(
      await screen.findByText(
        "Entry is not allowed when the tenant is not there.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("No instructions given.")).toBeTruthy();
    for (const value of [
      "Test Tenant",
      "555 0100",
      "tenant@example.test",
      "Flat 1, Test House, 1 Test Street",
    ]) {
      expect(screen.getByText(value)).toBeTruthy();
    }
    expect(screen.queryByText("No visit times given.")).toBeNull();
    expect(
      screen
        .getAllByRole("listitem")
        .some((item) => /2030.+ to .+2030/.test(item.textContent ?? "")),
    ).toBe(true);
  });

  it("shows the whole AI result, marked as a suggestion", async () => {
    await showRequest({});

    const text = suggestion()?.textContent;
    for (const part of [
      "Made by AI",
      "Suggested categoryPlumbing",
      "Suggested urgencyRoutine",
      "ConfidenceMedium",
      "A worn tap washer.",
      "Water on the floor.",
      "Flooding",
      "Is the water still running?",
    ]) {
      expect(text).toContain(part);
    }
    expect(needsReview()).toBeNull();
    expect(screen.queryByText(RUNNING)).toBeNull();
  });

  it.each([
    [
      "EMERGENCY",
      "Nobody asks the tenant these. Ask them yourself when you call.",
    ],
    ["NEEDS_INFORMATION", "The tenant has not been asked these."],
    ["TRIAGING", "The tenant has not been asked these."],
    ["READY_FOR_DISPATCH", "The tenant has not been asked these."],
  ] as const)(
    "shows the AI's questions while %s, with who asks them",
    async (status, note) => {
      // The API has no clarification for a question that nobody asks.
      await showRequest({ status });

      const text = suggestion()?.textContent;
      expect(text).toContain(note);
      expect(text).toContain("Is the water still running?");
      expect(text).not.toContain("None chosen.");
    },
  );

  it("shows a question once, also when it is waiting for an answer", async () => {
    await showRequest({
      status: "NEEDS_INFORMATION",
      clarifications: [
        {
          id: "question-1",
          question: "Is the water still running?",
          kind: "YES_NO",
          answer: null,
        },
      ],
    });

    expect(screen.getAllByText("Is the water still running?")).toHaveLength(1);
  });

  it("says when the AI named nothing and chose no question", async () => {
    await showRequest({
      triage: { ...triage, hazards: [], safetyConcerns: [], questions: [] },
    });

    const text = suggestion()?.textContent;
    expect(text).toContain("None named.");
    expect(text).toContain("Dangers the AI sawNone.");
    expect(text).toContain("None chosen.");
  });

  it("keeps a rule's emergency apart from a lower AI urgency", async () => {
    await showRequest({
      status: "EMERGENCY",
      urgency: "EMERGENCY",
      safetyRules: ["FIRE_OR_SMOKE"],
    });

    const top = screen.getByText("Urgency").nextElementSibling;
    expect(top?.textContent).toBe("Emergency");
    expect(suggestion()?.textContent).toContain("Suggested urgencyRoutine");
    expect(suggestion()?.textContent).toContain(
      "A safety rule fired, so this request stays an emergency.",
    );
  });

  const HOURLY =
    "It is tried again every hour for about a day. If there is still no suggestion after that, assess the request yourself.";
  const ONCE_SET_UP =
    "It is tried again once AI is set up. If you cannot wait, assess the request yourself.";
  const FINAL = "Please assess this request yourself.";

  it.each([
    ["AI_NOT_CONFIGURED", "AI is not set up.", ONCE_SET_UP],
    ["AI_UNAVAILABLE", "The AI service was not available.", HOURLY],
    ["AI_REFUSED", "The AI declined to assess it.", FINAL],
    [
      "AI_INVALID_OUTPUT",
      "The AI gave an answer that could not be used.",
      FINAL,
    ],
    ["A_NEW_REASON", "Other (A_NEW_REASON).", FINAL],
  ])(
    "says why there is no assessment and what comes next: %s",
    async (reason, words, next) => {
      await showRequest({
        status: "TRIAGING",
        urgency: null,
        category: null,
        triage: null,
        reviewReason: reason as ManagedRequestFieldsFragment["reviewReason"],
      });

      expect(needsReview()?.textContent).toBe(
        `Needs review${words} There is no AI suggestion.${next}`,
      );
      expect(suggestion()).toBeNull();
      expect(screen.queryByText(RUNNING)).toBeNull();
    },
  );

  it("asks for a person's check when the AI is not sure", async () => {
    await showRequest({
      status: "TRIAGING",
      reviewReason: "LOW_CONFIDENCE",
      triage: { ...triage, confidence: "LOW" },
    });

    expect(needsReview()?.textContent).toBe(
      `Needs reviewThe AI is not sure. Treat the AI suggestion below with care.${FINAL}`,
    );
    expect(suggestion()?.textContent).toContain("ConfidenceLow");
  });

  it("does not promise an assessment once a manager has decided", async () => {
    await showRequest({
      status: "EMERGENCY",
      triage: null,
      activities: [
        {
          id: "activity-2",
          type: "MANAGER_REVIEWED",
          byUser: true,
          createdAt: "2030-01-01T10:00:00.000Z",
        },
      ],
    });

    expect(screen.queryByText(RUNNING)).toBeNull();
  });

  it.each(["SUBMITTED", "TRIAGING", "EMERGENCY"] as const)(
    "says that the assessment is still running while %s",
    async (status) => {
      await showRequest({ status, triage: null });

      expect(screen.getByText(RUNNING)).toBeTruthy();
      expect(suggestion()).toBeNull();
    },
  );

  it("shows the photos of a request", async () => {
    await showRequest({
      photos: [{ id: "p-1", url: "https://storage.test/a" }],
    });

    expect(screen.getByRole("img", { name: "Photo 1 of 1" })).toBeTruthy();
  });

  it("names a photo that was left out in the history", async () => {
    await showRequest({
      activities: [
        {
          id: "a-1",
          type: "PHOTO_SKIPPED",
          byUser: false,
          createdAt: "2030-01-01T09:00:00.000Z",
        },
      ],
    });

    expect(screen.getByText("A photo was left out")).toBeTruthy();
  });

  it("names values of an AI result that it does not know", async () => {
    await showRequest({
      triage: {
        ...triage,
        category: "GARDEN" as typeof triage.category,
        confidence: "NONE" as typeof triage.confidence,
      },
    });

    expect(suggestion()?.textContent).toContain("Other (GARDEN)");
    expect(suggestion()?.textContent).toContain("Other (NONE)");
  });

  it("puts the reasons of the history into plain words", async () => {
    const entry = (
      type: "TRIAGE_FAILED" | "TRIAGE_COMPLETED",
      note: string,
    ) => ({
      id: type,
      type,
      byUser: false,
      note,
      createdAt: "2030-01-01T09:00:00.000Z",
    });
    await showRequest({
      activities: [
        entry("TRIAGE_FAILED", "AI_NOT_CONFIGURED"),
        entry("TRIAGE_COMPLETED", "LOW_CONFIDENCE"),
      ],
    });

    expect(screen.getByText("AI is not set up")).toBeTruthy();
    expect(screen.getByText("The AI is not sure")).toBeTruthy();
  });

  it("says whether the email about an emergency was sent, and why not", async () => {
    const entry = (
      type: "EMERGENCY_EMAIL_FAILED" | "EMERGENCY_EMAIL_SENT",
      note: string | null,
    ) => ({
      id: note ?? type,
      type,
      byUser: false,
      note,
      createdAt: "2030-01-01T09:00:00.000Z",
    });
    await showRequest({
      activities: [
        ...[
          "NOT_CONFIGURED",
          "NO_ADDRESS",
          "UNAVAILABLE",
          "REJECTED",
          "LIMIT_REACHED",
          "GAVE_UP",
          "SOMETHING_NEW",
        ].map((note) => entry("EMERGENCY_EMAIL_FAILED", note)),
        entry("EMERGENCY_EMAIL_SENT", null),
      ],
    });

    expect(
      screen.getAllByText("Email about the emergency not sent"),
    ).toHaveLength(7);
    for (const text of [
      /^Email is not set up\..* while this is an emergency\.$/,
      /^The manager's account has no email address\..* while this is an emergency\.$/,
      /^The mail server was not available\..* while this is an emergency\.$/,
      /^The mail server refused the email\..* while this is an emergency\.$/,
      /^10 emails about this tenant and home went out within 24 hours/,
      /^It could not be sent for a day/,
      "Other (SOMETHING_NEW)",
    ]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.getByText("Email about the emergency sent")).toBeTruthy();
  });

  it("marks requests that need review, and only those", async () => {
    fake.request.mockResolvedValue(
      page(2, [
        { ...request, reviewReason: "AI_REFUSED" },
        { ...request, id: "request-2", reviewReason: null },
      ]),
    );
    renderWithClient(<ManagedRequestList />);

    const links = await screen.findAllByRole("link");
    expect(links[0]?.textContent).toContain(
      "Needs review: The AI declined to assess it",
    );
    expect(links[1]?.textContent).not.toContain("Needs review");
  });

  it("asks for the requests that need review when the URL says so", async () => {
    fake.search = "needsReview=true&page=2";
    fake.request.mockResolvedValue(page(30));
    renderWithClient(<ManagedRequestList />);

    const previous = await screen.findByRole("link", { name: "Previous page" });
    expect(previous.getAttribute("href")).toBe("/manage?needsReview=true");
    expect(sentVariables()).toEqual({
      filter: { status: null, urgency: null, needsReview: true },
      page: 2,
    });
    expect(screen.getByLabelText<HTMLInputElement>(REVIEW_FILTER).checked).toBe(
      true,
    );
  });

  it.each([
    ["urgency=URGENT&page=2", "/manage?urgency=URGENT&needsReview=true"],
    ["urgency=URGENT&needsReview=true", "/manage?urgency=URGENT"],
  ])("switches the review filter from %j", (search, href) => {
    fake.search = search;
    fake.request.mockResolvedValue(page(1));
    renderWithClient(<ManagedRequestList />);
    fireEvent.click(screen.getByLabelText(REVIEW_FILTER));

    expect(fake.replace).toHaveBeenCalledWith(href);
  });

  it("says that a mistyped address leads nowhere, in plain words", async () => {
    fake.request.mockRejectedValue(
      new ApiError("request", "Validation failed (uuid is expected)"),
    );
    renderWithClient(<ManagedRequestDetail id="nonsense" />);

    await vi.waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "This address does not lead to a request.",
      ),
    );
  });

  it("takes filters and page along to a request", async () => {
    fake.search = "status=EMERGENCY&page=2";
    fake.request.mockResolvedValue(page(30));
    renderWithClient(<ManagedRequestList />);

    const link = await screen.findByRole("link", { name: /Smoke/ });
    expect(link.getAttribute("href")).toBe(
      "/manage/request-1?status=EMERGENCY&page=2",
    );
  });

  it.each([
    ["status=EMERGENCY&page=2", "/manage?status=EMERGENCY&page=2"],
    ["status=nonsense", "/manage"],
    ["", "/manage"],
  ])("leads back from a request opened with %j to %s", (search, href) => {
    fake.search = search;
    fake.request.mockResolvedValue({ managedMaintenanceRequest: request });
    renderWithClient(<ManagedRequestDetail id="request-1" />);

    expect(
      screen
        .getByRole("link", { name: "Back to all requests" })
        .getAttribute("href"),
    ).toBe(href);
  });

  it("removes a filter that is set back to all", () => {
    fake.search = "status=SUBMITTED&urgency=URGENT";
    fake.request.mockResolvedValue(page(1));
    renderWithClient(<ManagedRequestList />);
    fireEvent.change(screen.getByLabelText("Urgency"), {
      target: { value: "" },
    });

    expect(fake.replace).toHaveBeenCalledWith("/manage?status=SUBMITTED");
  });

  it("offers the way back from a page past the last one", async () => {
    fake.search = "page=9";
    fake.request.mockResolvedValue(page(30, []));
    renderWithClient(<ManagedRequestList />);

    expect(await screen.findByText("Page 9 of 2")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Previous page" }).getAttribute("href"),
    ).toBe("/manage?page=2");
    expect(screen.queryByRole("link", { name: "Next page" })).toBeNull();
  });

  it("says when there are no requests at all, without pages", async () => {
    fake.request.mockResolvedValue(page(0, []));
    renderWithClient(<ManagedRequestList />);

    expect(await screen.findByText("No requests yet.")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull();
  });

  it("asks again when the list is shown again, so a new emergency shows", async () => {
    fake.request.mockResolvedValue(page(1));
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
    });
    const list = () => (
      <QueryClientProvider client={queryClient}>
        <ManagedRequestList />
      </QueryClientProvider>
    );
    const first = render(list());
    await screen.findByText("1 request");
    first.unmount();
    render(list());

    await vi.waitFor(() => expect(fake.request).toHaveBeenCalledTimes(2));
  });
});

describe("an emergency that comes in while the page is open", () => {
  const BECAME = "This request became an emergency while you had it open.";
  const NEW = "Emergency, new in this list";
  const calm = { ...assessed, status: "TRIAGING" as const, urgency: null };
  const interval = () => act(() => vi.advanceTimersByTimeAsync(30_000));

  beforeEach(() => {
    vi.resetAllMocks();
    fake.search = "";
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    focusManager.setFocused(undefined);
  });

  /** The announcement's region, and how often its content changed since. */
  const watch = () => {
    const region = document.querySelector('[aria-live="assertive"]');
    if (!region) throw new Error("No live region.");
    const changes: MutationRecord[] = [];
    new MutationObserver((records) => changes.push(...records)).observe(
      region,
      { childList: true, characterData: true, subtree: true },
    );

    return { region, changes };
  };

  const openRequest = async (first: ManagedRequestFieldsFragment) => {
    fake.request.mockResolvedValue({ managedMaintenanceRequest: first });
    renderWithClient(<ManagedRequestDetail id="request-1" />);
    await screen.findByText("Smoke in the kitchen.");
  };
  const next = (change: ManagedRequestFieldsFragment) =>
    fake.request.mockResolvedValue({ managedMaintenanceRequest: change });

  it("is announced once on the request's page", async () => {
    await openRequest(calm);
    const { region, changes } = watch();
    expect(region.textContent).toBe("");
    expect(region.getAttribute("aria-atomic")).toBe("true");
    next({ ...request, activities: [] });
    await interval();

    expect(region.textContent).toBe(BECAME);
    const count = changes.length;
    await interval();
    expect(changes).toHaveLength(count);
    expect(fake.request).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["was one when it was opened", request],
    [
      "was raised by the manager",
      {
        ...request,
        activities: [
          {
            id: "a-2",
            type: "MANAGER_REVIEWED" as const,
            byUser: true,
            toStatus: "EMERGENCY" as const,
            createdAt: "2030-01-01T10:00:00.000Z",
          },
        ],
      },
    ],
  ])("is not announced when the request %s", async (_case, after) => {
    await openRequest(_case.startsWith("was one") ? request : calm);
    next(after);
    await interval();

    expect(screen.queryByText(BECAME)).toBeNull();
  });

  it("is announced once in the list", async () => {
    const here = { ...request, id: "request-0", description: "Old one." };
    fake.request.mockResolvedValue(page(2, [here, calm]));
    renderWithClient(<ManagedRequestList />);
    await screen.findByText("2 requests");
    const { region, changes } = watch();
    expect(region.textContent).toBe("");
    fake.request.mockResolvedValue(page(2, [here, request]));
    await interval();

    expect(region.textContent).toBe(`${NEW}Smoke in the kitchen.`);
    expect(region.getAttribute("aria-atomic")).toBe("true");
    const count = changes.length;
    await interval();
    expect(changes).toHaveLength(count);
  });

  // In the backend's order: emergencies first, then the newest first.
  const createdAt = (minutesAgo: number) =>
    new Date(Date.UTC(2030, 0, 1, 9) - minutesAgo * 60_000).toISOString();
  const emergencyAt = (index: number) => ({
    ...request,
    id: `old-${index}`,
    description: `Old ${index}.`,
    createdAt: createdAt(index + 1),
  });
  const fullPage = Array.from({ length: 25 }, (_unused, index) =>
    emergencyAt(index),
  );
  const calmAt = (index: number) => ({ ...calm, id: `calm-${index}` });

  /**
   * The list shows `first`, and the next check finds `then`. `around` is what
   * the other pages hold when the list is first shown.
   */
  const checkList = async (
    first: ManagedRequestFieldsFragment[],
    then: ManagedRequestFieldsFragment[],
    search = "",
    around: Record<number, ManagedRequestFieldsFragment[] | null> = {},
  ) => {
    fake.search = search;
    const shown = Number(new URLSearchParams(search).get("page") ?? 1);
    let items = first;
    fake.request.mockImplementation(
      (_document: unknown, variables: { page: number }) => {
        const found = variables.page === shown ? items : around[variables.page];

        // Null is a page that cannot be loaded.
        return found === null
          ? Promise.reject(new ApiError("server", "Something went wrong."))
          : Promise.resolve(page(60, found ?? []));
      },
    );
    renderWithClient(<ManagedRequestList />);
    await screen.findByText("60 requests");
    const { region } = watch();
    items = then;
    await interval();

    return region.textContent;
  };

  it("is not called new when it moved over from the page before", async () => {
    const news = await checkList(
      [calmAt(1), calmAt(2)],
      [emergencyAt(25), calmAt(1)],
      "page=2",
      { 1: [emergencyAt(25)] },
    );

    expect(news).toBe("");
  });

  it.each([
    [
      "that ended with an older one which is no emergency",
      [...fullPage.slice(0, 24), calmAt(1)],
      emergencyAt(40),
    ],
    [
      "that ended with an older emergency",
      fullPage,
      // Between the last two, so it is newer than the one that was last.
      { ...emergencyAt(40), createdAt: createdAt(24.5) },
    ],
  ])(
    "is called new when it was raised into the last slot of a page %s",
    async (_case, first, raised) => {
      const news = await checkList(first, [...fullPage.slice(0, 24), raised]);

      expect(news).toBe(`${NEW}Old 40.`);
    },
  );

  it("is not called new when it moved up from the next page", async () => {
    const news = await checkList(
      fullPage,
      [...fullPage.slice(1), emergencyAt(25)],
      "",
      { 2: [emergencyAt(25)] },
    );

    expect(news).toBe("");
  });

  const later = Array.from({ length: 25 }, (_unused, index) =>
    emergencyAt(index + 25),
  );
  const raised = { ...emergencyAt(60), description: "Raised." };

  it.each([
    [
      "at the top of a later page",
      later,
      [{ ...raised, createdAt: createdAt(25.5) }, ...later.slice(0, 24)],
      "page=2",
      { 1: fullPage, 3: [{ ...calm, id: raised.id }] },
    ],
    [
      "at the end of a full page that another one left",
      fullPage,
      [...fullPage.slice(1), raised],
      "",
      { 2: [{ ...calm, id: raised.id }] },
    ],
    [
      "at the end of a full page whose next page could not be loaded",
      fullPage,
      [...fullPage.slice(1), raised],
      "",
      { 2: null },
    ],
  ])(
    "is called new when it rose %s",
    async (_case, first, then, search, around) => {
      expect(await checkList(first, then, search, around)).toBe(
        `${NEW}Raised.`,
      );
    },
  );

  it.each([
    [
      "on top of a full page",
      fullPage,
      [request, ...fullPage.slice(0, 24)],
      "",
    ],
    ["on a later page", [calmAt(1), calm], [calmAt(1), request], "page=2"],
    ["below the others", [calmAt(1)], [calmAt(1), request], ""],
    ["on a page that all changed", [calmAt(1)], [request], "page=2"],
  ])("is called new %s", async (_case, first, then, search) => {
    expect(await checkList(first, then, search)).toContain(NEW);
  });

  it("is not called new when the manager raised it", async () => {
    const before = { ...assessed, id: "request-7" };
    const raised = {
      ...before,
      status: "EMERGENCY" as const,
      urgency: "EMERGENCY" as const,
    };
    const server = { current: before };
    fake.request.mockImplementation((document: unknown) => {
      if (document === ReviewMaintenanceRequestDocument) {
        server.current = raised;

        return Promise.resolve({ reviewMaintenanceRequest: raised });
      }

      return Promise.resolve(
        document === ManagedMaintenanceRequestsDocument
          ? page(1, [server.current])
          : { managedMaintenanceRequest: server.current },
      );
    });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const show = (view: ReactNode) =>
      render(<QueryClientProvider client={client}>{view}</QueryClientProvider>);

    const list = show(<ManagedRequestList />);
    await screen.findByText("1 request");
    list.unmount();
    const detail = show(<ManagedRequestDetail id="request-7" />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Raise to emergency" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Yes, raise it" }));
    await screen.findByText("Your decision is saved.");
    detail.unmount();
    show(<ManagedRequestList />);
    await act(() => vi.advanceTimersByTimeAsync(100));

    expect(screen.getByText(/Emergency ·/)).toBeTruthy();
    expect(screen.queryByText(NEW)).toBeNull();
  });

  it.each([
    ["list", () => <ManagedRequestList />, page(1)],
    [
      "request",
      () => <ManagedRequestDetail id="request-1" />,
      { managedMaintenanceRequest: request },
    ],
  ])("is checked for in the %s only while visible", async (_n, view, data) => {
    fake.request.mockResolvedValue(data);
    renderWithClient(view());
    await screen.findByText("Smoke in the kitchen.");
    await interval();
    expect(fake.request).toHaveBeenCalledTimes(2);

    focusManager.setFocused(false);
    await interval();
    await interval();
    expect(fake.request).toHaveBeenCalledTimes(2);
  });
});
