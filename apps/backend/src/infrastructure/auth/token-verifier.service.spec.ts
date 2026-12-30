import {
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import {
  generateKeyPair,
  SignJWT,
  type JWTVerifyGetKey,
  type KeyLike,
} from "jose";

import type { Configuration } from "@config";
import { TokenVerifier } from "./token-verifier.service";

const PROJECT_ID = "test-project";

describe("TokenVerifier", () => {
  let privateKey: KeyLike;
  let publicKey: KeyLike;

  beforeAll(async () => {
    ({ privateKey, publicKey } = await generateKeyPair("RS256"));
  });

  const build = (
    projectId = PROJECT_ID,
    keys: JWTVerifyGetKey = () => Promise.resolve(publicKey),
  ) =>
    new TokenVerifier(keys, {
      get: () => projectId,
    } as unknown as ConfigService<Configuration, true>);

  const sign = ({
    audience = PROJECT_ID,
    expires = "5m",
    key = privateKey,
    claims = {},
  } = {}) =>
    new SignJWT({ email: "person@example.test", ...claims })
      .setProtectedHeader({ alg: "RS256" })
      .setSubject("uid-1")
      .setIssuer(`https://securetoken.google.com/${audience}`)
      .setAudience(audience)
      .setExpirationTime(expires)
      .sign(key);

  it("returns the identity in a valid token", async () => {
    await expect(build().verify(await sign())).resolves.toEqual({
      firebaseUid: "uid-1",
      email: "person@example.test",
      emailVerified: false,
    });
  });

  it("reads the confirmed address and the time of the sign-in", async () => {
    const token = await sign({
      claims: { email_verified: true, auth_time: 1_893_456_000 },
    });

    await expect(build().verify(token)).resolves.toMatchObject({
      emailVerified: true,
      signedInAt: new Date("2030-01-01T00:00:00.000Z"),
    });
  });

  it.each([
    ["missing", {}],
    ["text", { email_verified: "true", auth_time: "1893456000" }],
    ["other numbers", { email_verified: 1, auth_time: 1.5 }],
  ])("does not trust claims that are %s", async (_case, claims) => {
    const user = await build().verify(await sign({ claims }));

    expect(user.emailVerified).toBe(false);
    expect(user.signedInAt).toBeUndefined();
  });

  it("rejects a token issued for another project", async () => {
    const token = await sign({ audience: "other-project" });

    await expect(build().verify(token)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("rejects an expired token", async () => {
    const token = await sign({ expires: "-1m" });

    await expect(build().verify(token)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("rejects a token signed with another key", async () => {
    const { privateKey: otherKey } = await generateKeyPair("RS256");
    const token = await sign({ key: otherKey });

    await expect(build().verify(token)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("reports an outage, not a bad session, when the keys cannot be loaded", async () => {
    const verifier = build(PROJECT_ID, () =>
      Promise.reject(new TypeError("fetch failed")),
    );

    await expect(verifier.verify(await sign())).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it("refuses every token while no project is configured", async () => {
    await expect(build("").verify(await sign())).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
