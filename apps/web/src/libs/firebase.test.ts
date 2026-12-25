import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({
  initializeApp: vi.fn(() => ({ name: "app" })),
  initializeAuth: vi.fn(() => ({ name: "auth" })),
}));

vi.mock("firebase/app", () => ({
  getApps: () => [],
  initializeApp: sdk.initializeApp,
}));
vi.mock("firebase/auth", () => ({
  browserLocalPersistence: "local",
  indexedDBLocalPersistence: "indexeddb",
  initializeAuth: sdk.initializeAuth,
}));

/** Fresh modules, because the settings are read when env.ts is loaded. */
const load = (apiKey?: string, authDomain?: string, projectId?: string) => {
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_API_KEY", apiKey);
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", authDomain);
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", projectId);

  return import("./firebase");
};

const loadAll = () => load("key", "auth.example.com", "project");

describe("firebase", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("creates one instance that keeps people signed in after a reload", async () => {
    const { getFirebaseAuth, isFirebaseConfigured } = await loadAll();

    expect(isFirebaseConfigured).toBe(true);
    expect(getFirebaseAuth()).not.toBeNull();
    expect(getFirebaseAuth()).toBe(getFirebaseAuth());
    expect(sdk.initializeApp).toHaveBeenCalledExactlyOnceWith({
      apiKey: "key",
      authDomain: "auth.example.com",
      projectId: "project",
    });
    expect(sdk.initializeAuth).toHaveBeenCalledExactlyOnceWith(
      { name: "app" },
      { persistence: ["indexeddb", "local"] },
    );
  });

  it.each([
    ["missing", []],
    ["empty", ["", " ", ""]],
  ])("is not set up when all settings are %s", async (_case, settings) => {
    const { getFirebaseAuth, isFirebaseConfigured } = await load(...settings);

    expect(isFirebaseConfigured).toBe(false);
    expect(getFirebaseAuth()).toBeNull();
    expect(sdk.initializeApp).not.toHaveBeenCalled();
  });

  it("names every missing setting, and only those, when partly set", async () => {
    const error = String(
      await load("key", "").catch((reason: unknown) => reason),
    );

    expect(error).toContain("NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN");
    expect(error).toContain("NEXT_PUBLIC_FIREBASE_PROJECT_ID");
    expect(error).not.toContain("NEXT_PUBLIC_FIREBASE_API_KEY");
  });

  it("creates nothing on the server", async () => {
    vi.stubGlobal("window", undefined);
    const { getFirebaseAuth } = await loadAll();

    expect(getFirebaseAuth()).toBeNull();
    expect(sdk.initializeApp).not.toHaveBeenCalled();
  });
});
