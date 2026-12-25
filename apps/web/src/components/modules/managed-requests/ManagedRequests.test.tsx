import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@abriz/shared";
import type { ManagedRequestFieldsFragment } from "@abriz/types";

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
  visitWindows: [],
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
