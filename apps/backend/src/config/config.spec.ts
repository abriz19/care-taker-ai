import { aiConfig } from "./ai.config";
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

  it("turns AI off without a key, and has a default model", () => {
    process.env.GEMINI_API_KEY = " ";
    process.env.GEMINI_MODEL = "";

    expect(aiConfig()).toEqual({ apiKey: "", model: "gemini-3.8-flash" });
  });

  it("reads the AI key and model", () => {
    process.env.GEMINI_API_KEY = " key ";
    process.env.GEMINI_MODEL = "other-model";

    expect(aiConfig()).toEqual({ apiKey: "key", model: "other-model" });
  });
});
