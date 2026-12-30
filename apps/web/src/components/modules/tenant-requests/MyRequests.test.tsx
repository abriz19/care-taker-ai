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
  MyMaintenanceRequestDocument,
  MyMaintenanceRequestStatusDocument,
  type RequestStatus,
  type TenantRequestFieldsFragment,
} from "@abriz/types";

import { MyRequests } from "./MyRequests";
import { RequestDetail } from "./RequestDetail";

const fake = vi.hoisted(() => ({ push: vi.fn(), request: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: fake.push }),
}));
vi.mock("~/libs/api/client", () => ({ apiClient: { request: fake.request } }));

const stored = (
  status: RequestStatus,
  updatedAt = "2030-01-01T09:00:00.000Z",
): TenantRequestFieldsFragment => ({
  id: "request-1",
  status,
  unit: {
    id: "unit-1",
    label: "Flat 1",
    propertyName: "Test House",
    propertyAddress: "1 Test Street",
  },
  description: "The tap drips.",
  photos: [],
  visitWindows: [],
  permissionToEnter: true,
  contactName: "Test Tenant",
  contactPhone: "555 0100",
  safetyGuidance:
    status === "EMERGENCY"
      ? [{ title: "Possible fire", steps: ["Leave the building now."] }]
      : [],
  openQuestions: [],
  createdAt: "2030-01-01T09:00:00.000Z",
  updatedAt,
});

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

const callsTo = (document: unknown) =>
  fake.request.mock.calls.filter(([sent]) => sent === document).length;

/** The detail answers with `current`, which a test may replace. */
const serve = (initial: TenantRequestFieldsFragment) => {
  const server = { current: initial };
  fake.request.mockImplementation(() =>
    Promise.resolve({ myMaintenanceRequest: server.current }),
  );

  return server;
};

const wait = (milliseconds: number) =>
  act(() => vi.advanceTimersByTimeAsync(milliseconds));

const guidanceRegion = () =>
  screen.queryByRole("region", { name: "Emergency: read this now" });

describe("the tenant's requests", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    focusManager.setFocused(undefined);
  });

  it("lists them with a link to each", async () => {
    fake.request.mockResolvedValue({
      myMaintenanceRequests: [stored("SUBMITTED")],
    });
    renderWithClient(<MyRequests />);

    const link = await screen.findByRole("link", { name: /The tap drips/ });
    expect(link.getAttribute("href")).toBe("/requests/request-1");
    expect(link.textContent).toContain("Received");
  });

  it("says when there are none", async () => {
    fake.request.mockResolvedValue({ myMaintenanceRequests: [] });
    renderWithClient(<MyRequests />);

    expect(
      await screen.findByText("You have not sent a request yet."),
    ).toBeTruthy();
  });

  it("shows why the list could not be loaded", async () => {
    fake.request.mockRejectedValue(
      new ApiError("network", "Could not reach the server."),
    );
    renderWithClient(<MyRequests />);

    expect(await screen.findByText("Could not reach the server.")).toBeTruthy();
  });

  it("shows the guidance of an emergency", async () => {
    serve(stored("EMERGENCY"));
    renderWithClient(<RequestDetail id="request-1" />);

    expect(await screen.findByText("Leave the building now.")).toBeTruthy();
  });

  it("puts the guidance of an open emergency first and focuses it", async () => {
    serve(stored("EMERGENCY"));
    const { container } = renderWithClient(<RequestDetail id="request-1" />);
    await screen.findByText("Leave the building now.");

    expect(document.activeElement).toBe(guidanceRegion());
    expect(container.firstElementChild).toBe(guidanceRegion());
  });

  it("does so when the emergency comes while the page is open", async () => {
    vi.useFakeTimers();
    const server = serve(stored("TRIAGING"));
    const { container } = renderWithClient(<RequestDetail id="request-1" />);
    await wait(100);
    expect(guidanceRegion()).toBeNull();
    const back = screen.getByRole("link", { name: "Back to your requests" });
    back.focus();

    server.current = stored("EMERGENCY", "2030-01-01T10:00:00.000Z");
    await wait(30_000);

    expect(document.activeElement).toBe(guidanceRegion());
    expect(container.firstElementChild).toBe(guidanceRegion());

    // Once: a later change does not take the focus again.
    back.focus();
    server.current = stored("EMERGENCY", "2030-01-01T11:00:00.000Z");
    await wait(30_000);

    expect(document.activeElement).toBe(back);
  });

  it("loads the guidance again with each check until that succeeds", async () => {
    vi.useFakeTimers();
    const server = { current: stored("TRIAGING"), isDown: false };
    fake.request.mockImplementation((document: unknown) =>
      server.isDown && document === MyMaintenanceRequestDocument
        ? Promise.reject(new ApiError("network", "Could not reach the server."))
        : Promise.resolve({ myMaintenanceRequest: server.current }),
    );
    renderWithClient(<RequestDetail id="request-1" />);
    await wait(100);

    server.current = stored("EMERGENCY", "2030-01-01T10:00:00.000Z");
    server.isDown = true;
    await wait(30_000);

    const status = screen.getByRole("status").textContent;
    expect(status).toContain("The safety advice is being loaded.");
    expect(status).toContain("call your local emergency number");
    expect(status).not.toContain("Follow the safety advice.");

    // Nothing between the checks.
    await wait(20_000);
    expect(callsTo(MyMaintenanceRequestDocument)).toBe(2);
    await wait(10_000);
    expect(callsTo(MyMaintenanceRequestDocument)).toBe(3);

    server.isDown = false;
    await wait(30_000);

    expect(document.activeElement).toBe(guidanceRegion());
    expect(screen.getByRole("status").textContent).toContain(
      "Follow the safety advice.",
    );

    await wait(60_000);
    expect(callsTo(MyMaintenanceRequestDocument)).toBe(4);
  });

  it("says that a mistyped address leads nowhere, in plain words", async () => {
    fake.request.mockRejectedValue(
      new ApiError("request", "Validation failed (uuid is expected)"),
    );
    renderWithClient(<RequestDetail id="nonsense" />);

    await vi.waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "This address does not lead to a request.",
      ),
    );
  });

  it("asks for the status every 30 seconds and loads a change", async () => {
    vi.useFakeTimers();
    const server = serve(stored("SUBMITTED"));
    renderWithClient(<RequestDetail id="request-1" />);
    await wait(100);
    const first = callsTo(MyMaintenanceRequestStatusDocument);

    await wait(20_000);
    expect(callsTo(MyMaintenanceRequestStatusDocument)).toBe(first);

    server.current = stored("EMERGENCY", "2030-01-01T10:00:00.000Z");
    await wait(10_000);

    expect(screen.getByText("Emergency")).toBeTruthy();
    expect(screen.getByText("Leave the building now.")).toBeTruthy();
    expect(callsTo(MyMaintenanceRequestDocument)).toBe(2);
  });

  it("asks for nothing while the tab is hidden", async () => {
    vi.useFakeTimers();
    serve(stored("SUBMITTED"));
    renderWithClient(<RequestDetail id="request-1" />);
    await wait(100);
    act(() => focusManager.setFocused(false));
    const calls = fake.request.mock.calls.length;
    await wait(120_000);

    expect(fake.request.mock.calls.length).toBe(calls);
  });

  it("still learns of an emergency after a request was ready", async () => {
    vi.useFakeTimers();
    const server = serve(stored("READY_FOR_DISPATCH"));
    renderWithClient(<RequestDetail id="request-1" />);
    await wait(100);

    server.current = stored("EMERGENCY", "2030-01-01T10:00:00.000Z");
    await wait(30_000);

    expect(screen.getByText("Leave the building now.")).toBeTruthy();
    expect(document.activeElement).toBe(guidanceRegion());
  });

  it("loads the list when trying again succeeds", async () => {
    fake.request.mockRejectedValueOnce(
      new ApiError("network", "Could not reach the server."),
    );
    fake.request.mockResolvedValue({
      myMaintenanceRequests: [stored("SUBMITTED")],
    });
    renderWithClient(<MyRequests />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));

    expect(
      await screen.findByRole("link", { name: /The tap drips/ }),
    ).toBeTruthy();
    expect(screen.queryByText("Could not reach the server.")).toBeNull();
  });

  it("says that a request was not found", async () => {
    fake.request.mockRejectedValue(
      new ApiError("request", "Request not found."),
    );
    renderWithClient(<RequestDetail id="request-1" />);

    await vi.waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("Request not found."),
    );
    expect(screen.getByRole("status").textContent).toBe("");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("keeps the last status and says so when asking again fails", async () => {
    vi.useFakeTimers();
    fake.request.mockImplementation((document: unknown) =>
      document === MyMaintenanceRequestStatusDocument
        ? Promise.reject(new ApiError("network", "Could not reach the server."))
        : Promise.resolve({ myMaintenanceRequest: stored("SUBMITTED") }),
    );
    renderWithClient(<RequestDetail id="request-1" />);
    await wait(31_000);

    expect(screen.getByText("Received")).toBeTruthy();
    expect(
      screen.getByText(
        "The status could not be updated. It will be tried again.",
      ),
    ).toBeTruthy();
  });

  it("does not promise to try again when the sign-in is refused", async () => {
    vi.useFakeTimers();
    fake.request.mockImplementation((document: unknown) =>
      document === MyMaintenanceRequestStatusDocument
        ? Promise.reject(new ApiError("unauthorized", "Sign in to continue."))
        : Promise.resolve({ myMaintenanceRequest: stored("SUBMITTED") }),
    );
    renderWithClient(<RequestDetail id="request-1" />);
    await wait(31_000);

    expect(screen.getByText("Received")).toBeTruthy();
    expect(screen.queryByText(/It will be tried again/)).toBeNull();
  });
});
