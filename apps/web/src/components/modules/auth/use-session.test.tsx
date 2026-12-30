import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type User = { uid: string; email: string | null } | null;

const fake = vi.hoisted(() => ({
  isConfigured: true,
  signOut: vi.fn<() => Promise<void>>(),
  emit: (_user: User): void => undefined,
}));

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
const KEY = ["requests"];

/** Fresh modules, because the session is module state: one per page load. */
const setup = async () => {
  const { useSession, useSignOut } = await import("./use-session");
  const queryClient = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const hook = renderHook(
    () => ({ session: useSession(), signOut: useSignOut() }),
    { wrapper },
  );

  return { ...hook, queryClient, useSession, wrapper };
};

const emit = (user: User) => act(() => fake.emit(user));

describe("useSession", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();
    fake.isConfigured = true;
    fake.signOut.mockResolvedValue();
  });
  afterEach(cleanup);

  it("is loading until the stored session is restored", async () => {
    const { result } = await setup();

    expect(result.current.session).toEqual({ status: "loading" });
  });

  it("is unconfigured without the Firebase settings", async () => {
    fake.isConfigured = false;
    const { result } = await setup();

    expect(result.current.session).toEqual({ status: "unconfigured" });
  });

  it("is signed out when nobody is signed in", async () => {
    const { result } = await setup();
    emit(null);

    expect(result.current.session).toEqual({ status: "signed-out" });
  });

  it("has the uid and email of the signed-in person", async () => {
    const { result } = await setup();
    emit(ANNA);

    expect(result.current.session).toEqual({ status: "signed-in", ...ANNA });
  });

  it("clears the cache on sign-out", async () => {
    const { result, queryClient } = await setup();
    emit(ANNA);
    queryClient.setQueryData(KEY, "Anna's");
    await act(() => result.current.signOut());

    expect(fake.signOut).toHaveBeenCalledOnce();
    expect(queryClient.getQueryData(KEY)).toBeUndefined();
  });

  it("keeps the cache when signing out fails", async () => {
    const { result, queryClient } = await setup();
    emit(ANNA);
    queryClient.setQueryData(KEY, "Anna's");
    fake.signOut.mockRejectedValue(new Error("storage"));

    await expect(result.current.signOut()).rejects.toThrow("storage");
    expect(queryClient.getQueryData(KEY)).toBe("Anna's");
  });

  it.each([
    ["another tab signs out", null],
    ["another person signs in", BEN],
  ])("clears the cache when %s", async (_case, next) => {
    const { queryClient } = await setup();
    emit(ANNA);
    queryClient.setQueryData(KEY, "Anna's");
    emit(next);

    expect(queryClient.getQueryData(KEY)).toBeUndefined();
  });

  it("clears the cache before the next account is rendered", async () => {
    const { queryClient, useSession, wrapper } = await setup();
    emit(ANNA);
    queryClient.setQueryData(KEY, "Anna's");
    const seenByBen: unknown[] = [];
    renderHook(
      () => {
        const session = useSession();
        if (session.status === "signed-in" && session.uid === BEN.uid) {
          seenByBen.push(queryClient.getQueryData(KEY));
        }
      },
      { wrapper },
    );
    emit(BEN);

    expect(seenByBen).not.toHaveLength(0);
    expect(seenByBen.every((data) => data === undefined)).toBe(true);
  });

  it("clears the cache while no component uses the session", async () => {
    const { queryClient, unmount } = await setup();
    emit(ANNA);
    queryClient.setQueryData(KEY, "Anna's");
    unmount();
    emit(BEN);

    expect(queryClient.getQueryData(KEY)).toBeUndefined();
  });

  it("keeps the cache when the stored session is restored", async () => {
    const { queryClient } = await setup();
    queryClient.setQueryData(["health"], "OK");
    emit(ANNA);

    expect(queryClient.getQueryData(["health"])).toBe("OK");
  });
});
