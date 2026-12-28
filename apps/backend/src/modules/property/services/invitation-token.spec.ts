import { createInvitationToken, hashInvitationToken } from "./invitation-token";

describe("invitation token", () => {
  it("is 32 random bytes that fit in a link", () => {
    const token = createInvitationToken();

    expect(token).toMatch(/^[\w-]{43}$/);
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    expect(createInvitationToken()).not.toBe(token);
  });

  it("is stored as its SHA-256", () => {
    expect(hashInvitationToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
