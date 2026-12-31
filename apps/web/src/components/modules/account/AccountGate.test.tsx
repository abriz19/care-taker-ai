import type { ReactNode } from "react";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UserRole } from "@abriz/types";

type User = { uid: string; email: string | null } | null;

const fake = vi.hoisted(() => ({
  isConfigured: true,
  replace: vi.fn(),
  request: vi.fn<() => Promise<unknown>>(),
  signOut: vi.fn<() => Promise<void>>(),
  emit: (_user: User): void => undefined,
}));

vi.mock("next/navigation", () => {
  const router = { replace: fake.replace };

  return { useRouter: () => router };
});
vi.mock("~/libs/api/client", () => ({ apiClient: { request: fake.request } }));
vi.mock("~/libs/firebase", () => ({
  get isFirebaseConfigured() {
    return fake.isConfigured;
  },
  getFirebaseAuth: () => (fake.isConfigured ? {} : null),
}));
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth: unknown, listener: (user: User) => void) => {
    fake.emit = listener;
  },
  signOut: fake.signOut,
}));

const ANNA = { uid: "uid-anna", email: "anna@example.com" };
const BEN = { uid: "uid-ben", email: "ben@example.com" };

const KEEPS_HAPPENING =
  "If this keeps happening, contact your property manager or whoever set up your account.";

const DISCARDS =
  "Signing in again discards what you entered on this page and have not sent, including photos. Copy your text first if you want to keep it.";

const answer = (role: UserRole | null) => ({
  syncCurrentUser: { id: "user-1", role },
});

/** Fresh modules, because the session is module state: one per page load. */
const renderGate = async (
  role?: UserRole,
  children: ReactNode = <p>Private</p>,
) => {
  const { AccountGate } = await import("./AccountGate");
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const gate = () => (
    <QueryClientProvider client={queryClient}>
      <AccountGate role={role}>{children}</AccountGate>
    </QueryClientProvider>
  );
  const { unmount } = render(gate());

  return {
    navigate: () => {
      unmount();
      render(gate());
    },
  };
};

/** From the same fresh modules as the gate, which compares the class. */
const failure = async (
  kind: "network" | "unauthorized" | "request" | "server",
  message: string,
) => {
  const { ApiError } = await import("@abriz/shared");

  return new ApiError(kind, message);
};

const emit = (user: User) => act(() => fake.emit(user));

describe("AccountGate", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();
    fake.isConfigured = true;
    fake.signOut.mockResolvedValue();
  });
  afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
  });

  it("shows the children to the right role", async () => {
    fake.request.mockResolvedValue(answer("TENANT"));
    await renderGate("TENANT");
    emit(ANNA);

    expect(await screen.findByText("Private")).toBeTruthy();
    expect(fake.replace).not.toHaveBeenCalled();
  });

  it.each(["TENANT", "PROPERTY_MANAGER"] as const)(
    "lets a linked %s sign out",
    async (role) => {
      fake.request.mockResolvedValue(answer(role));
      await renderGate(role);
      emit(ANNA);
      await screen.findByText("Private");
      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

      await vi.waitFor(() => expect(fake.signOut).toHaveBeenCalledOnce());
    },
  );

  it("says so when signing out fails", async () => {
    fake.request.mockResolvedValue(answer("TENANT"));
    fake.signOut.mockRejectedValue(new Error("auth/internal-error"));
    await renderGate("TENANT");
    emit(ANNA);
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Signing out did not work. Please try again.",
    );
    expect(screen.getByText("Private")).toBeTruthy();
  });

  it("syncs once per page load, also after a navigation", async () => {
    fake.request.mockResolvedValue(answer("TENANT"));
    const { navigate } = await renderGate("TENANT");
    emit(ANNA);
    await screen.findByText("Private");
    navigate();

    expect(await screen.findByText("Private")).toBeTruthy();
    expect(fake.request).toHaveBeenCalledOnce();
  });

  it("waits for the session without calling the backend", async () => {
    await renderGate("TENANT");

    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByText("Private")).toBeNull();
    expect(fake.request).not.toHaveBeenCalled();
  });

  it("does not show the children before the role is known", async () => {
    fake.request.mockReturnValue(new Promise(() => undefined));
    await renderGate("TENANT");
    emit(ANNA);

    await vi.waitFor(() => expect(fake.request).toHaveBeenCalled());
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByText("Private")).toBeNull();
    expect(fake.replace).not.toHaveBeenCalled();
  });

  it("sends a signed-out person to the sign-in page", async () => {
    await renderGate("TENANT");
    emit(null);

    expect(fake.replace).toHaveBeenCalledWith("/sign-in");
    expect(screen.queryByText("Private")).toBeNull();
    expect(fake.request).not.toHaveBeenCalled();
  });

  it("sends people to the sign-in page when sign-in is not set up", async () => {
    fake.isConfigured = false;
    await renderGate("TENANT");

    expect(fake.replace).toHaveBeenCalledWith("/sign-in");
    expect(screen.queryByText("Private")).toBeNull();
  });

  it.each([
    ["TENANT", "PROPERTY_MANAGER", "/requests"],
    ["PROPERTY_MANAGER", "TENANT", "/manage"],
    ["TENANT", undefined, "/requests"],
    ["PROPERTY_MANAGER", undefined, "/manage"],
  ] as const)(
    "sends a %s who opens the area of %s to %s",
    async (role, area, target) => {
      fake.request.mockResolvedValue(answer(role));
      await renderGate(area);
      emit(ANNA);

      await vi.waitFor(() => expect(fake.replace).toHaveBeenCalledWith(target));
      expect(screen.queryByText("Private")).toBeNull();
    },
  );

  it.each(["TENANT", undefined] as const)(
    "explains an account that is not linked (area: %s)",
    async (area) => {
      fake.request.mockResolvedValue(answer(null));
      await renderGate(area);
      emit(ANNA);

      expect(
        await screen.findByText("Your account is not linked yet"),
      ).toBeTruthy();
      expect(screen.getByText("anna@example.com")).toBeTruthy();
      // Before the manager: the account may only lack the last click.
      expect(document.body.textContent).toMatch(
        /invitation link\? Open it again.*contact your property manager/,
      );
      expect(screen.queryByText("Private")).toBeNull();
      expect(fake.replace).not.toHaveBeenCalled();
    },
  );

  it("lets a person who is not linked sign out", async () => {
    fake.request.mockResolvedValue(answer(null));
    await renderGate("TENANT");
    emit(ANNA);
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));

    await vi.waitFor(() => expect(fake.signOut).toHaveBeenCalledOnce());
  });

  it("shows a failed call and keeps the person signed in", async () => {
    fake.request.mockRejectedValue(
      await failure("network", "Could not reach the server."),
    );
    await renderGate("TENANT");
    emit(ANNA);

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Could not reach the server.",
    );
    expect(screen.queryByText("Private")).toBeNull();
    expect(fake.signOut).not.toHaveBeenCalled();
    expect(fake.replace).not.toHaveBeenCalled();
  });

  it("asks to sign in again when the session is refused, and only that", async () => {
    fake.request.mockRejectedValue(
      await failure("unauthorized", "Sign in to continue."),
    );
    await renderGate("TENANT");
    emit(ANNA);

    expect(
      await screen.findByRole("heading", { name: "Please sign in again" }),
    ).toBeTruthy();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Your sign-in is no longer valid.");
    expect(alert.textContent).toContain(KEEPS_HAPPENING);
    expect(document.activeElement).toBe(alert);
    // Instead of a page, so there is nothing to lose.
    expect(document.body.textContent).not.toContain("discards");
    expect(screen.queryByText("Private")).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(fake.request).toHaveBeenCalledOnce();
    expect(fake.signOut).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Sign in again" }));
    await vi.waitFor(() => expect(fake.signOut).toHaveBeenCalledOnce());
    emit(null);
    expect(fake.replace).toHaveBeenCalledWith("/sign-in");
  });

  it.each([
    ["unauthorized", true],
    ["network", false],
    ["request", false],
  ] as const)(
    "keeps an open page when a later check fails as %s, with a notice: %s",
    async (kind, hasNotice) => {
      const check = vi.fn<() => Promise<string>>();
      check.mockResolvedValue("fine");
      function Page() {
        const { data, error, refetch } = useQuery({
          queryKey: ["regular-check"],
          queryFn: check,
        });

        return (
          <>
            <input aria-label="Typed" />
            <button onClick={() => void refetch()}>Check</button>
            <output>
              {data} {error?.message}
            </output>
          </>
        );
      }
      fake.request.mockResolvedValue(answer("TENANT"));
      await renderGate("TENANT", <Page />);
      emit(ANNA);
      const typed = await screen.findByLabelText<HTMLInputElement>("Typed");
      fireEvent.change(typed, { target: { value: "a report" } });
      typed.focus();
      await screen.findByText("fine");
      check.mockRejectedValue(await failure(kind, "Refused."));
      fireEvent.click(screen.getByRole("button", { name: "Check" }));
      await screen.findByText("fine Refused.");

      expect(
        screen.queryByText("Your sign-in is no longer valid.") !== null,
      ).toBe(hasNotice);
      expect(screen.queryByText(DISCARDS) !== null).toBe(hasNotice);
      expect(screen.getByLabelText<HTMLInputElement>("Typed").value).toBe(
        "a report",
      );
      expect(document.activeElement).toBe(typed);
      expect(fake.request).toHaveBeenCalledOnce();
      expect(fake.replace).not.toHaveBeenCalled();
    },
  );

  it("keeps the notice while a page without data tries again", async () => {
    const check = vi.fn<() => Promise<string>>();
    check.mockRejectedValue(await failure("unauthorized", "Refused."));
    function Page() {
      const { fetchStatus, refetch } = useQuery({
        queryKey: ["regular-check"],
        queryFn: check,
      });

      return (
        <button onClick={() => void refetch()}>Check {fetchStatus}</button>
      );
    }
    fake.request.mockResolvedValue(answer("TENANT"));
    await renderGate("TENANT", <Page />);
    emit(ANNA);
    const again = await screen.findByRole("button", { name: "Sign in again" });
    expect(screen.getByRole("alert").textContent).toContain(KEEPS_HAPPENING);
    again.focus();
    check.mockReturnValue(new Promise(() => undefined));
    fireEvent.click(await screen.findByRole("button", { name: "Check idle" }));
    await screen.findByRole("button", { name: "Check fetching" });

    expect(document.activeElement).toBe(again);
  });

  it("shows the failure instead of waiting when offline", async () => {
    onlineManager.setOnline(false);
    fake.request.mockRejectedValue(
      await failure("network", "Could not reach the server."),
    );
    await renderGate("TENANT");
    emit(ANNA);

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Could not reach the server.",
    );
  });

  it("loads the account when a retry succeeds", async () => {
    fake.request.mockRejectedValueOnce(await failure("server", "Failed."));
    fake.request.mockResolvedValue(answer("TENANT"));
    await renderGate("TENANT");
    emit(ANNA);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Private")).toBeTruthy();
  });

  it("hides the children at once when another person signs in", async () => {
    fake.request.mockResolvedValue(answer("TENANT"));
    await renderGate("TENANT");
    emit(ANNA);
    await screen.findByText("Private");
    fake.request.mockResolvedValue(answer(null));
    emit(BEN);

    expect(screen.queryByText("Private")).toBeNull();
    expect(await screen.findByText("ben@example.com")).toBeTruthy();
  });
});
