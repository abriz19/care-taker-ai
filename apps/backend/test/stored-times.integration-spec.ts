import "reflect-metadata";

import { randomUUID } from "node:crypto";
import type { ConfigService } from "@nestjs/config";

import type { Configuration } from "@config";
import { PrismaService } from "@infrastructure/prisma";

/** pg reads an option of the connection string in any of these spellings. */
const withOptions = (options: string) => {
  const url = process.env.DATABASE_URL ?? "";

  return `${url}${url.includes("?") ? "&" : "?"}options=${options}`;
};

describe("stored times", () => {
  let prisma: PrismaService | undefined;

  const connect = (url = process.env.DATABASE_URL) => {
    prisma = new PrismaService({
      get: () => url,
    } as unknown as ConfigService<Configuration, true>);

    return prisma;
  };
  afterEach(() => prisma?.$disconnect());

  // A session outside UTC, wherever the database of the test runs.
  it.each([
    ["the server's own time zone", undefined],
    ["New York", withOptions("-c%20TimeZone%3DAmerica/New_York")],
  ])("are the database's now() in %s", async (_zone, url) => {
    const client = connect(url);
    const firebaseUid = `times-${randomUUID()}`;
    const writtenAt = new Date();
    await client.user.create({ data: { firebaseUid, createdAt: writtenAt } });

    try {
      const [row] = await client.$queryRaw<{ now: Date; age: number }[]>`
        SELECT now() AS now, extract(epoch FROM now() - created_at)::float AS age
        FROM users WHERE firebase_uid = ${firebaseUid}`;
      const { createdAt } = await client.user.findUniqueOrThrow({
        where: { firebaseUid },
      });

      expect(Math.abs(row?.age ?? NaN)).toBeLessThan(60);
      expect(
        Math.abs((row?.now.getTime() ?? NaN) - writtenAt.getTime()),
      ).toBeLessThan(60_000);
      expect(createdAt).toEqual(writtenAt);
    } finally {
      await client.user.delete({ where: { firebaseUid } });
    }
  });

  it.each([
    "-c%20statement_timeout%3D4321",
    "-c+statement_timeout=4321",
    "-c statement_timeout=4321",
  ])("keep the connection string's own options: %s", async (options) => {
    const settings = await connect(withOptions(options)).$queryRaw`
      SELECT current_setting('statement_timeout') AS timeout,
             current_setting('TimeZone') AS zone,
             current_schema()::text AS schema`;

    expect(settings).toEqual([
      { timeout: "4321ms", zone: "UTC", schema: "public" },
    ]);
  });
});
