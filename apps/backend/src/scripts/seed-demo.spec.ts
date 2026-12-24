import type { PrismaClient } from "@prisma/client";

import { AppEnvironment } from "@config";
import { parseSeedDemoArgs, seedDemo } from "./seed-demo";

describe("parseSeedDemoArgs", () => {
  it("reads the manager and every tenant", () => {
    const argv = ["--manager-uid", "m", "--tenant-uid", "a", "--tenant-uid=b"];

    expect(parseSeedDemoArgs(argv)).toEqual({
      managerUid: "m",
      tenantUids: ["a", "b"],
    });
  });

  it("shows the usage without a manager", () => {
    expect(() => parseSeedDemoArgs(["--tenant-uid", "a"])).toThrow(
      /Usage: seed:demo/,
    );
  });

  it("shows the usage without a tenant", () => {
    expect(() => parseSeedDemoArgs(["--manager-uid", "m"])).toThrow(
      /Usage: seed:demo/,
    );
  });

  it("shows only the usage for a stray argument, without repeating it", () => {
    const argv = ["--manager-uid", "m", "someone@example.test"];

    expect(() => parseSeedDemoArgs(argv)).toThrow(
      /^Usage: seed:demo --manager-uid <uid> --tenant-uid <uid> \[--tenant-uid <uid> \.\.\.\]$/,
    );
  });
});

describe("seedDemo refusals", () => {
  const $transaction = jest.fn();
  const prisma = { $transaction } as unknown as PrismaClient;
  const input = {
    managerUid: "m",
    tenantUids: ["a"],
    nodeEnv: AppEnvironment.DEVELOPMENT,
  };

  afterEach(() => {
    expect($transaction).not.toHaveBeenCalled();
  });

  it("refuses production before touching the database", async () => {
    await expect(
      seedDemo(prisma, { ...input, nodeEnv: AppEnvironment.PRODUCTION }),
    ).rejects.toThrow(/production/);
  });

  it("refuses one uid as manager and tenant", async () => {
    await expect(
      seedDemo(prisma, { ...input, tenantUids: ["a", "m"] }),
    ).rejects.toThrow(/one role/);
  });
});
