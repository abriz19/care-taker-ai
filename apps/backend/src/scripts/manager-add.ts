import "reflect-metadata";

import { parseArgs } from "node:util";
import { UserRole, type PrismaClient } from "@prisma/client";

import { safeQuery } from "@infrastructure/prisma";
import { parseOrUsage, runScript } from "./run-script";
import { setRoleIfNone } from "./set-role-if-none";

const USAGE = "Usage: manager:add --uid <firebase uid>";

export function parseManagerAddArgs(argv: string[]): { uid: string } {
  const { values } = parseOrUsage(USAGE, () =>
    parseArgs({ args: argv, options: { uid: { type: "string" } } }),
  );
  if (!values.uid) throw new Error(USAGE);

  return { uid: values.uid };
}

/**
 * Makes an existing account a property manager. Safe to run again. Only this and
 * seed:demo, which is refused in production, give that role.
 */
export async function addManager(
  prisma: PrismaClient,
  uid: string,
): Promise<{ userId: string; changed: boolean }> {
  const user = await safeQuery(() =>
    setRoleIfNone(prisma, uid, UserRole.PROPERTY_MANAGER),
  );
  if (!user) {
    // The value is not echoed: it may be an email address typed by mistake.
    throw new Error(
      "No account with this uid. The person has to sign in once first, then run this again.",
    );
  }
  if (user.role !== UserRole.PROPERTY_MANAGER) {
    throw new Error(
      `User ${user.id} is a tenant and one account has one role. Nothing was changed.`,
    );
  }

  return { userId: user.id, changed: user.changed };
}

if (require.main === module) {
  void runScript(() => {
    const { uid } = parseManagerAddArgs(process.argv.slice(2));

    return async (prisma) => {
      const { userId, changed } = await addManager(prisma, uid);

      return [
        changed
          ? `User ${userId} is now a property manager.`
          : `User ${userId} is already a property manager. Nothing changed.`,
      ];
    };
  });
}
