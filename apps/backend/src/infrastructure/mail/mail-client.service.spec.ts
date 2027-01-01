import { once } from "node:events";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { inspect } from "node:util";
import type { ConfigService } from "@nestjs/config";
import * as nodemailer from "nodemailer";

import type { Configuration, MailConfig } from "@config";
import { MailClient, type Email } from "./mail-client.service";
import { MailError } from "./mail-error";

const PASSWORD = "zz-secret-password";
const TO = "zz-manager@example.test";
const SERVER_TEXT = "zz-server-text";

const email: Email = {
  to: TO,
  subject: "Emergency: Possible fire",
  text: "A danger was reported.",
  html: "<p>A danger was reported.</p>",
};

/** An SMTP server that speaks just enough. `replies` changes single answers; null never answers. */
async function startServer(replies: Record<string, string | null> = {}) {
  const commands: string[] = [];
  const messages: string[] = [];
  const sockets = new Set<Socket>();
  const answers: Record<string, string | null> = {
    GREETING: "220 test",
    EHLO: "250-test\r\n250 AUTH PLAIN",
    AUTH: "235 ok",
    MAIL: "250 ok",
    RCPT: "250 ok",
    DATA: "354 go on",
    MESSAGE: "250 stored",
    ...replies,
  };
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => undefined);
    const reply = (step: string) => {
      const answer = answers[step] === undefined ? "500 what" : answers[step];
      if (answer !== null) socket.write(`${answer}\r\n`);
    };
    let received = "";
    let isMessage = false;
    socket.on("data", (chunk) => {
      received += chunk.toString();
      for (;;) {
        const end = received.indexOf(isMessage ? "\r\n.\r\n" : "\r\n");
        if (end === -1) return;
        const part = received.slice(0, end);
        received = received.slice(end + (isMessage ? 5 : 2));
        if (isMessage) {
          isMessage = false;
          messages.push(part);
          reply("MESSAGE");
        } else {
          commands.push(part);
          const step = (part.split(" ")[0] ?? "").toUpperCase();
          reply(step);
          isMessage =
            step === "DATA" && answers.DATA?.startsWith("354") === true;
        }
      }
    });
    reply("GREETING");
  }).listen(0, "127.0.0.1");
  await once(server, "listening");

  return {
    commands,
    messages,
    sockets,
    port: (server.address() as AddressInfo).port,
    stop: async () => {
      for (const socket of sockets) socket.destroy();
      server.close();
      await once(server, "close");
    },
  };
}

const clientWith = (change: Partial<MailConfig>) =>
  new MailClient({
    get: () => ({
      isOn: true,
      host: "127.0.0.1",
      port: 465,
      user: "sender@example.test",
      password: PASSWORD,
      from: "sender@example.test",
      webUrl: "https://app.example.test",
      ...change,
    }),
  } as unknown as ConfigService<Configuration, true>);

const failOf = async (client: MailClient, change: Partial<Email> = {}) => {
  const error: unknown = await client
    .send({ ...email, ...change })
    .catch((reason: unknown) => reason);
  if (!(error instanceof MailError)) throw new Error("No MailError");

  return error;
};

/** The real library runs, against a server on this machine. */
describe("MailClient", () => {
  let server: Awaited<ReturnType<typeof startServer>>;
  const start = async (replies?: Record<string, string | null>) => {
    server = await startServer(replies);

    return clientWith({ port: server.port });
  };

  afterEach(async () => {
    jest.restoreAllMocks();
    await server?.stop();
  });

  it("signs in and sends one email to one address, as text and as HTML", async () => {
    const client = await start();

    await client.send(email);

    expect(
      server.commands.filter((command) => !command.startsWith("EHLO")),
    ).toEqual([
      `AUTH PLAIN ${Buffer.from(`\0sender@example.test\0${PASSWORD}`).toString("base64")}`,
      "MAIL FROM:<sender@example.test>",
      `RCPT TO:<${TO}>`,
      "DATA",
    ]);
    expect(server.messages).toHaveLength(1);
    const [message = ""] = server.messages;
    expect(message).toContain("From: sender@example.test\r\n");
    expect(message).toContain(`To: ${TO}\r\n`);
    expect(message).toContain("Subject: Emergency: Possible fire\r\n");
    expect(message).toContain("Content-Type: text/plain");
    expect(message).toContain("Content-Type: text/html");
    expect(message).toContain(email.html);
  });

  it("never reads a second address or a header out of the address or the subject", async () => {
    const client = await start();

    await client.send({
      ...email,
      subject: "Emergency\r\nBcc: zz-other@example.test",
    });
    await client
      .send({ ...email, to: "a@example.test, zz-other@example.test" })
      .catch(() => undefined);

    expect(server.messages[0]).not.toMatch(/^Bcc:/m);
    expect(
      server.commands.filter((command) =>
        command.startsWith("RCPT TO:<zz-other@"),
      ),
    ).toEqual([]);
  });

  it.each([
    ["AUTH", "535 5.7.8", "REJECTED", 535],
    ["RCPT", "550 5.1.1", "REJECTED", 550],
    ["RCPT", "450 4.2.1", "UNAVAILABLE", 450],
    ["MESSAGE", "554 5.7.1", "REJECTED", 554],
    ["GREETING", "421 4.7.0", "UNAVAILABLE", 421],
  ])(
    "turns %s %s into %s and keeps only the code",
    async (step, reply, failure, code) => {
      const client = await start({ [step]: `${reply} ${SERVER_TEXT} ${TO}` });

      const error = await failOf(client);

      expect(error).toMatchObject({ failure, detail: code });
      const everything = inspect(error, { depth: null, showHidden: true });
      expect(everything).not.toContain(SERVER_TEXT);
      expect(everything).not.toContain(TO);
      expect(everything).not.toContain(PASSWORD);
    },
  );

  it("says UNAVAILABLE when nothing listens", async () => {
    const client = await start();
    await server.stop();

    expect(await failOf(client)).toMatchObject({
      failure: "UNAVAILABLE",
      detail: "network",
    });
    server = await startServer();
  });

  it.each(["GREETING", "MESSAGE"])(
    "gives up when the server never answers at %s, and closes the connection",
    async (step) => {
      const client = await start({ [step]: null });
      Object.assign(client, { timeoutMs: 200 });

      expect(await failOf(client)).toMatchObject({
        failure: "UNAVAILABLE",
        detail: "timeout",
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(server.sockets.size).toBe(0);
    },
  );

  it("sends neither the password nor the email to another machine without TLS", async () => {
    await start();
    // Reaches the server of this test, but is not one of the names for this machine.
    const client = clientWith({
      host: "::ffff:127.0.0.1",
      port: server.port,
    });

    expect((await failOf(client)).failure).not.toBe("NOT_CONFIGURED");
    expect(server.commands.map((command) => command.split(" ")[0])).toEqual([
      "EHLO",
      "STARTTLS",
    ]);
    expect(server.messages).toEqual([]);
  });

  it.each([
    [465, true],
    [587, false],
  ])(
    "asks for TLS on port %i, from the start: %s, and checks the certificate",
    (port, secure) => {
      const createTransport = jest.spyOn(nodemailer, "createTransport");

      clientWith({ host: "smtp.example.test", port });

      expect(createTransport).toHaveBeenCalledWith(
        expect.objectContaining({
          secure,
          requireTLS: true,
          tls: { rejectUnauthorized: true },
          disableFileAccess: true,
          disableUrlAccess: true,
          logger: false,
        }),
      );
    },
  );

  it("connects to nothing without the settings", async () => {
    await start();
    const client = clientWith({ isOn: false, port: server.port });

    expect(await failOf(client)).toMatchObject({ failure: "NOT_CONFIGURED" });
    expect(server.commands).toEqual([]);
  });
});
