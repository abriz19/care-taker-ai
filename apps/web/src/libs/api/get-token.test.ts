import { beforeEach, describe, expect, it, vi } from "vitest";

import { getToken } from "./get-token";

const firebase = vi.hoisted(() => ({
  getFirebaseAuth: vi.fn<() => unknown>(),
}));

vi.mock("~/libs/firebase", () => firebase);

const user = { getIdToken: () => Promise.resolve("token-1") };

describe("getToken", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("is null when sign-in is not set up", async () => {
    firebase.getFirebaseAuth.mockReturnValue(null);

    await expect(getToken()).resolves.toBeNull();
  });

  it("is null when signed out", async () => {
    firebase.getFirebaseAuth.mockReturnValue({
      currentUser: null,
      authStateReady: () => Promise.resolve(),
    });

    await expect(getToken()).resolves.toBeNull();
  });

  it("waits for the stored session before it reads the user", async () => {
    const auth = {
      currentUser: null as typeof user | null,
      authStateReady: () =>
        Promise.resolve().then(() => {
          auth.currentUser = user;
        }),
    };
    firebase.getFirebaseAuth.mockReturnValue(auth);

    await expect(getToken()).resolves.toBe("token-1");
  });
});
