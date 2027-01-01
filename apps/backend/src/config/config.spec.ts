import { aiConfig } from "./ai.config";
import { appConfig } from "./app.config";
import { databaseConfig } from "./database.config";
import { mailConfig } from "./mail.config";
import { storageConfig } from "./storage.config";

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

  it.each([undefined, " "])("turns photos off with bucket %j", (bucket) => {
    if (bucket !== undefined) process.env.STORAGE_BUCKET = bucket;

    expect(storageConfig()).toEqual({ bucket: "" });
  });

  it("reads the bucket", () => {
    process.env.STORAGE_BUCKET = " photos ";

    expect(storageConfig()).toEqual({ bucket: "photos" });
  });

  it.each(["STORAGE_EMULATOR_HOST", "GOOGLE_SDK_NODE_LOGGING"])(
    "removes the storage package's own %s",
    (name) => {
      process.env[name] = "anything";

      storageConfig();

      expect(process.env[name]).toBeUndefined();
    },
  );

  describe("mail", () => {
    const COMPLETE = {
      MAIL_HOST: " smtp.example.test ",
      MAIL_USER: " sender@example.test ",
      MAIL_PASSWORD: "zz-secret",
      MAIL_FROM: " sender@example.test ",
      WEB_URL: " https://app.example.test/ ",
    };

    it("is on when everything but the port is set", () => {
      process.env = { ...COMPLETE };

      expect(mailConfig()).toEqual({
        isOn: true,
        isEmpty: false,
        missing: [],
        host: "smtp.example.test",
        port: 465,
        user: "sender@example.test",
        password: "zz-secret",
        from: "sender@example.test",
        webUrl: "https://app.example.test",
      });
    });

    it("reads the port", () => {
      process.env = { ...COMPLETE, MAIL_PORT: "587" };

      expect(mailConfig().port).toBe(587);
    });

    it("is off without any setting, and with empty ones", () => {
      expect(mailConfig()).toMatchObject({
        isOn: false,
        isEmpty: true,
        port: 465,
        missing: Object.keys(COMPLETE),
      });

      for (const name of [...Object.keys(COMPLETE), "MAIL_PORT"]) {
        process.env[name] = "";
      }

      expect(mailConfig()).toMatchObject({ isOn: false, port: 465 });
    });

    it.each(Object.keys(COMPLETE))("is off without %s", (name) => {
      process.env = { ...COMPLETE, [name]: " " };

      expect(mailConfig()).toMatchObject({
        isOn: false,
        isEmpty: false,
        missing: [name],
      });
    });

    it.each([
      ["MAIL_PORT", "zz-port"],
      ["MAIL_PORT", "70000"],
      ["MAIL_PORT", "0"],
      ["MAIL_FROM", "zz-no-address"],
      ["MAIL_FROM", "Zz <zz@example.test>"],
      ["WEB_URL", "zz.example.test"],
      ["WEB_URL", "ftp://zz.example.test"],
      ["WEB_URL", "https://zz.example.test/?a=b"],
    ])("refuses the %s %j and does not repeat it", (name, value) => {
      process.env = { ...COMPLETE, [name]: value };

      expect(() => mailConfig()).toThrow(name);
      expect(() => mailConfig()).not.toThrow(value);
    });

    it("accepts a local web address", () => {
      process.env = { ...COMPLETE, WEB_URL: "http://localhost:3000" };

      expect(mailConfig().webUrl).toBe("http://localhost:3000");
    });
  });
});
