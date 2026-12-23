import "dotenv/config";

import { execFileSync } from "node:child_process";

/** Points the run at DATABASE_URL_TEST, never DATABASE_URL, and migrates it. */
export default function globalSetup(): void {
  const { DATABASE_URL, DATABASE_URL_TEST } = process.env;

  if (!DATABASE_URL_TEST || DATABASE_URL_TEST === DATABASE_URL) {
    throw new Error(
      "Set DATABASE_URL_TEST to a disposable database, not DATABASE_URL.",
    );
  }

  process.env.DATABASE_URL = DATABASE_URL_TEST;
  execFileSync("yarn", ["prisma", "migrate", "deploy"], { stdio: "pipe" });
}
