import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FirebaseError } from "firebase/app";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CreateAccountForm } from "./CreateAccountForm";

const fake = vi.hoisted(() => ({
  create: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  onCreated: vi.fn(),
  onEmailInUse: vi.fn(),
}));

vi.mock("~/libs/firebase", () => ({ getFirebaseAuth: () => ({}) }));
vi.mock("firebase/auth", () => ({
  createUserWithEmailAndPassword: fake.create,
}));

const password = () => screen.getByLabelText<HTMLInputElement>("Password");

const submit = () => {
  render(
    <CreateAccountForm
      email="anna@example.com"
      onEmailChange={() => undefined}
      onCreated={fake.onCreated}
      onEmailInUse={fake.onEmailInUse}
    />,
  );
  fireEvent.change(password(), { target: { value: "secret" } });
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
};

const failWith = (code: string) =>
  fake.create.mockRejectedValue(
    new FirebaseError(code, `Firebase: Error (${code}).`),
  );

describe("CreateAccountForm", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });
  afterEach(cleanup);

  it("creates the account with the address and password", async () => {
    fake.create.mockResolvedValue({ user: { uid: "uid-anna" } });
    submit();

    await vi.waitFor(() =>
      expect(fake.create).toHaveBeenCalledExactlyOnceWith(
        {},
        "anna@example.com",
        "secret",
      ),
    );
    await vi.waitFor(() =>
      expect(fake.onCreated).toHaveBeenCalledExactlyOnceWith("uid-anna"),
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  const WEAK =
    "This password is too weak. Choose a longer one, with letters, digits and symbols.";

  it.each([
    ["auth/weak-password", "Password", WEAK],
    ["auth/password-does-not-meet-requirements", "Password", WEAK],
    ["auth/invalid-email", "Email address", "Enter a valid email address."],
    [
      "auth/too-many-requests",
      "Password",
      "Too many attempts. Wait a few minutes and try again.",
    ],
    [
      "auth/network-request-failed",
      "Password",
      "No connection. Check your internet connection and try again.",
    ],
    [
      "auth/admin-restricted-operation",
      "Password",
      "Creating the account did not work. Please try again.",
    ],
  ])("explains %s at the field %s", async (code, label, message) => {
    failWith(code);
    submit();

    expect((await screen.findByRole("alert")).textContent).toBe(message);
    const field = screen.getByLabelText(label);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    await vi.waitFor(() => expect(document.activeElement).toBe(field));
  });

  it("reports an address in use instead of showing an error", async () => {
    failWith("auth/email-already-in-use");
    submit();

    await vi.waitFor(() => expect(fake.onEmailInUse).toHaveBeenCalledOnce());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the password on request", () => {
    fake.create.mockResolvedValue({ user: { uid: "uid-anna" } });
    submit();
    fireEvent.click(screen.getByLabelText("Show password"));

    expect(password().type).toBe("text");
  });

  it("hides the password again with every attempt, together with the box", async () => {
    failWith("auth/weak-password");
    submit();
    await screen.findByRole("alert");
    const box = () => screen.getByLabelText<HTMLInputElement>("Show password");
    fireEvent.click(box());
    fireEvent.change(password(), { target: { value: "secret-2" } });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    await vi.waitFor(() => expect(fake.create).toHaveBeenCalledTimes(2));
    await screen.findByRole("alert");

    expect([password().type, box().checked]).toEqual(["password", false]);
    fireEvent.click(box());
    expect([password().type, box().checked]).toEqual(["text", true]);
  });

  it("keeps box and password together when ticked during an attempt", async () => {
    let fail: (reason: Error) => void = () => undefined;
    fake.create.mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    submit();
    await screen.findByRole("button", { name: "Creating the account…" });
    const box = () => screen.getByLabelText<HTMLInputElement>("Show password");
    fireEvent.click(box());
    expect([password().type, box().checked]).toEqual(["text", true]);
    fail(new Error("boom"));
    await screen.findByRole("alert");

    expect([password().type, box().checked]).toEqual(["password", false]);
  });
});
