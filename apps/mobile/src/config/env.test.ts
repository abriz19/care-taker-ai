import { describe, expect, it, vi } from "vitest";

vi.stubEnv("EXPO_PUBLIC_API_URL", "http://api.test/graphql");
const { env, parseEnv } = await import("./env");

describe("env", () => {
  it("exposes the configured API URL", () => {
    expect(env.EXPO_PUBLIC_API_URL).toBe("http://api.test/graphql");
  });

  it("names the variable when it is missing", () => {
    expect(() => parseEnv({})).toThrow(/EXPO_PUBLIC_API_URL/);
  });
});
