import { appConfig } from "./app.config";
import { databaseConfig } from "./database.config";

describe("configuration", () => {
  const original = process.env;

  beforeEach(() => {
    process.env = {};
  });

  afterAll(() => {
    process.env = original;
  });

  it("applies defaults when optional variables are missing", () => {
    expect(appConfig()).toEqual({
      nodeEnv: "development",
      port: 8080,
      corsAllowedOrigins: [],
    });
  });

  it("splits and trims the allowed origins", () => {
    process.env.CORS_ALLOWED_ORIGINS = "http://a.test, http://b.test,";

    expect(appConfig().corsAllowedOrigins).toEqual([
      "http://a.test",
      "http://b.test",
    ]);
  });

  it("rejects an invalid port", () => {
    process.env.PORT = "not-a-port";

    expect(() => appConfig()).toThrow(/PORT/);
  });

  it("names DATABASE_URL when it is missing", () => {
    expect(() => databaseConfig()).toThrow(/DATABASE_URL/);
  });
});
