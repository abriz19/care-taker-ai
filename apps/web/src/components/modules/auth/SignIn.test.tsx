import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FirebaseError } from "firebase/app";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SignIn } from "./SignIn";
import type { Session } from "./use-session";

const fake = vi.hoisted(() => ({
  session: vi.fn<() => Session>(),
  replace: vi.fn(),
  signIn: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  sendReset: vi.fn<(...args: unknown[]) => Promise<void>>(),
}));

vi.mock("next/navigation", () => {
  const router = { replace: fake.replace };

  return { useRouter: () => router };
});
vi.mock("./use-session", () => ({ useSession: fake.session }));
vi.mock("~/libs/firebase", () => ({ getFirebaseAuth: () => ({}) }));
vi.mock("firebase/auth", () => ({
  signInWithEmailAndPassword: fake.signIn,
  sendPasswordResetEmail: fake.sendReset,
}));

const NO_CONNECTION =
  "No connection. Check your internet connection and try again.";
const TECHNICAL = /firebase|auth\/|error|\(/i;

const firebaseError = (code: string) =>
  new FirebaseError(code, `Firebase: Error (${code}).`);

const typeEmail = () =>
  fireEvent.change(screen.getByLabelText("Email address"), {
    target: { value: "anna@example.com" },
  });

const submitSignIn = () => {
  render(<SignIn />);
  typeEmail();
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "secret" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
};

const signInMessage = async (reason: Error) => {
  fake.signIn.mockRejectedValue(reason);
  submitSignIn();

  return (await screen.findByRole("alert")).textContent;
};

/** Waits, because the focus moves in an effect after the text is shown. */
const expectFocus = (element: HTMLElement) =>
  vi.waitFor(() => expect(document.activeElement).toBe(element));

const submitReset = () => {
  render(<SignIn />);
  typeEmail();
  fireEvent.click(screen.getByRole("button", { name: "Forgot password" }));
  fireEvent.click(screen.getByRole("button", { name: "Send link" }));
};

beforeEach(() => {
  vi.resetAllMocks();
  fake.session.mockReturnValue({ status: "signed-out" });
});
afterEach(cleanup);

describe("SignIn", () => {
  it("signs in with the email address and password", async () => {
    fake.signIn.mockResolvedValue({});
    submitSignIn();

    await vi.waitFor(() =>
      expect(fake.signIn).toHaveBeenCalledWith(
        {},
        "anna@example.com",
        "secret",
      ),
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    "auth/invalid-credential",
    "auth/wrong-password",
    "auth/user-not-found",
    "auth/user-disabled",
  ])("gives the same message for %s", async (code) => {
    expect(await signInMessage(firebaseError(code))).toBe(
      "The email address or password is not correct.",
    );
  });

  it.each([
    ["auth/invalid-email", "Enter a valid email address."],
    [
      "auth/too-many-requests",
      "Too many attempts. Wait a few minutes and try again.",
    ],
    ["auth/network-request-failed", NO_CONNECTION],
    [
      "auth/operation-not-allowed",
      "Signing in did not work. Please try again.",
    ],
  ])("explains %s without technical text", async (code, message) => {
    const shown = await signInMessage(firebaseError(code));

    expect(shown).toBe(message);
    expect(shown).not.toMatch(TECHNICAL);
  });

  it("shows no technical text for an unexpected failure", async () => {
    expect(await signInMessage(new Error("Firebase: boom"))).toBe(
      "Signing in did not work. Please try again.",
    );
  });

  it("focuses the password field after every failed attempt", async () => {
    await signInMessage(firebaseError("auth/invalid-credential"));
    const password = screen.getByLabelText("Password");
    await expectFocus(password);

    password.blur();
    fireEvent.change(password, { target: { value: "secret-2" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await vi.waitFor(() => expect(fake.signIn).toHaveBeenCalledTimes(2));
    await screen.findByRole("alert");

    await expectFocus(password);
  });

  it("says that sign-in is not set up, without a form", () => {
    fake.session.mockReturnValue({ status: "unconfigured" });
    render(<SignIn />);

    expect(screen.getByText(/not set up/)).toBeTruthy();
    expect(screen.queryByLabelText("Password")).toBeNull();
  });

  it("shows no form while the session is loading", () => {
    fake.session.mockReturnValue({ status: "loading" });
    render(<SignIn />);

    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByLabelText("Password")).toBeNull();
  });

  it("sends a signed-in person to the start page", () => {
    fake.session.mockReturnValue({
      status: "signed-in",
      uid: "uid-anna",
      email: null,
    });
    render(<SignIn />);

    expect(fake.replace).toHaveBeenCalledWith("/");
  });
});

describe("password reset", () => {
  it.each([
    ["a known address", null],
    ["an unknown address", "auth/user-not-found"],
    ["too many requests for one address", "auth/too-many-requests"],
  ])("gives the same answer for %s", async (_case, code) => {
    if (code) fake.sendReset.mockRejectedValue(firebaseError(code));
    else fake.sendReset.mockResolvedValue();
    submitReset();

    expect((await screen.findByRole("status")).textContent).toBe(
      "If there is an account for this email address, we have sent a message with a link to set a new password. If it does not arrive, check the address and your spam folder.",
    );
    expect(fake.sendReset).toHaveBeenCalledWith({}, "anna@example.com");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["auth/invalid-email", "Enter a valid email address."],
    ["auth/network-request-failed", NO_CONNECTION],
  ])("reports %s", async (code, message) => {
    fake.sendReset.mockRejectedValue(firebaseError(code));
    submitReset();

    expect((await screen.findByRole("alert")).textContent).toBe(message);
  });

  it("focuses the answer", async () => {
    fake.sendReset.mockResolvedValue();
    submitReset();

    await expectFocus(await screen.findByRole("status"));
  });

  it("focuses the address field after an error", async () => {
    fake.sendReset.mockRejectedValue(firebaseError("auth/invalid-email"));
    submitReset();
    screen.getByRole("button", { name: "Back to sign in" }).focus();
    await screen.findByRole("alert");

    await expectFocus(screen.getByLabelText("Email address"));
  });

  it("goes back to the sign-in form", () => {
    render(<SignIn />);
    fireEvent.click(screen.getByRole("button", { name: "Forgot password" }));
    fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));

    expect(screen.getByLabelText("Password")).toBeTruthy();
  });
});
