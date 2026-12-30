import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TenantRequestFieldsFragment } from "@abriz/types";

import { showOnScreen, useTakesLateEmergencies } from "./late-emergency";

const fake = vi.hoisted(() => ({
  /** Empty when nobody is signed in. */
  uid: "uid-tenant",
}));

vi.mock("~/libs/firebase", () => ({
  getFirebaseAuth: () => ({
    currentUser: fake.uid ? { uid: fake.uid } : null,
  }),
}));

const emergency = { id: "request-1" } as TenantRequestFieldsFragment;

const mount = () => {
  const take = vi.fn(() => true);
  const screen = renderHook(() => useTakesLateEmergencies(take));

  return { take, ...screen };
};

describe("the screen that takes late emergencies", () => {
  beforeEach(() => {
    fake.uid = "uid-tenant";
  });
  afterEach(cleanup);

  it("gets one while it is there", () => {
    const { take } = mount();

    expect(showOnScreen(emergency)).toBe(true);
    expect(take).toHaveBeenCalledWith(emergency);
  });

  it("is forgotten when it goes", () => {
    const { take, unmount } = mount();
    unmount();

    expect(showOnScreen(emergency)).toBe(false);
    expect(take).not.toHaveBeenCalled();
  });

  it.each([
    ["a sign-out", ""],
    ["another account signed in", "uid-other"],
  ])("gets none after %s", (_case, uid) => {
    const { take } = mount();
    fake.uid = uid;

    expect(showOnScreen(emergency)).toBe(false);
    // Also not when the person comes back: it was forgotten.
    fake.uid = "uid-tenant";
    expect(showOnScreen(emergency)).toBe(false);
    expect(take).not.toHaveBeenCalled();
  });
});
