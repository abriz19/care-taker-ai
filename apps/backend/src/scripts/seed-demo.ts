import "reflect-metadata";

import { parseArgs } from "node:util";
import { UserRole, type Prisma, type PrismaClient } from "@prisma/client";

import { AppEnvironment } from "@config";
import { safeQuery } from "@infrastructure/prisma";
import { parseOrUsage, runScript } from "./run-script";
import { setRoleIfNone } from "./set-role-if-none";

const USAGE =
  "Usage: seed:demo --manager-uid <uid> --tenant-uid <uid> [--tenant-uid <uid> ...]";

/** With the manager, this identifies the demo property on a later run. */
const DEMO_PROPERTY = {
  name: "Demo Residence",
  address: "1 Example Street, Springfield",
};

export interface SeedDemoArgs {
  managerUid: string;
  tenantUids: string[];
}

export interface SeedDemoResult {
  managerId: string;
  propertyId: string;
  tenants: { userId: string; unitId: string; tenantId: string }[];
}

export function parseSeedDemoArgs(argv: string[]): SeedDemoArgs {
  const { values } = parseOrUsage(USAGE, () =>
    parseArgs({
      args: argv,
      options: {
        "manager-uid": { type: "string" },
        "tenant-uid": { type: "string", multiple: true },
      },
    }),
  );
  const managerUid = values["manager-uid"];
  const tenantUids = values["tenant-uid"] ?? [];
  if (!managerUid || tenantUids.length === 0 || !tenantUids.every(Boolean)) {
    throw new Error(USAGE);
  }

  return { managerUid, tenantUids };
}

export function assertNotProduction(nodeEnv: AppEnvironment): void {
  if (nodeEnv === AppEnvironment.PRODUCTION) {
    throw new Error("Demo data cannot be created in production.");
  }
}

/**
 * Every uid needs an existing account. Creates the missing demo records and
 * leaves existing ones untouched.
 */
export async function seedDemo(
  prisma: PrismaClient,
  {
    managerUid,
    tenantUids,
    nodeEnv,
  }: SeedDemoArgs & { nodeEnv: AppEnvironment },
): Promise<SeedDemoResult> {
  assertNotProduction(nodeEnv);
  if (tenantUids.includes(managerUid)) {
    throw new Error(
      "The manager uid is also a tenant uid. One account has one role.",
    );
  }

  return safeQuery(() =>
    prisma.$transaction(async (tx) => {
      const managerId = await requireRole(
        tx,
        managerUid,
        UserRole.PROPERTY_MANAGER,
        "the manager",
      );
      const { id: propertyId } =
        (await tx.property.findFirst({
          where: { managerId, name: DEMO_PROPERTY.name },
          orderBy: { createdAt: "asc" },
        })) ??
        (await tx.property.create({
          data: { managerId, ...DEMO_PROPERTY },
        }));

      const tenants: SeedDemoResult["tenants"] = [];
      for (const [index, uid] of tenantUids.entries()) {
        if (tenantUids.indexOf(uid) !== index) continue;
        const userId = await requireRole(
          tx,
          uid,
          UserRole.TENANT,
          `tenant number ${index + 1}`,
        );
        const tenant = await ensureTenant(tx, propertyId, userId);
        tenants.push({ userId, ...tenant });
      }

      return { managerId, propertyId, tenants };
    }),
  );
}

/** `who` names the argument in errors, so the typed value is never printed. */
async function requireRole(
  tx: Prisma.TransactionClient,
  firebaseUid: string,
  role: UserRole,
  who: string,
): Promise<string> {
  const user = await setRoleIfNone(tx, firebaseUid, role);
  if (!user) {
    throw new Error(
      `No account for the uid of ${who}. The person has to sign in once first. Nothing was changed.`,
    );
  }
  if (user.role !== role) {
    throw new Error(
      `User ${user.id} already has the role ${user.role} and one account has one role. Nothing was changed.`,
    );
  }

  return user.id;
}

/** One unit and one active tenant record per user in the demo property. */
async function ensureTenant(
  tx: Prisma.TransactionClient,
  propertyId: string,
  userId: string,
): Promise<{ unitId: string; tenantId: string }> {
  const existing = await tx.tenant.findFirst({
    where: { userId, endedAt: null, unit: { propertyId } },
  });
  if (existing) return { unitId: existing.unitId, tenantId: existing.id };

  const units = await tx.unit.findMany({
    where: { propertyId },
    select: { label: true },
  });
  const taken = new Set(units.map(({ label }) => label));
  let number = 1;
  while (taken.has(`Unit ${number}`)) number += 1;

  const unit = await tx.unit.create({
    data: { propertyId, label: `Unit ${number}` },
  });
  const tenant = await tx.tenant.create({
    data: {
      unitId: unit.id,
      userId,
      name: `Demo Tenant ${number}`,
      email: `demo-tenant-${number}@example.com`,
    },
  });

  return { unitId: unit.id, tenantId: tenant.id };
}

if (require.main === module) {
  void runScript((nodeEnv) => {
    assertNotProduction(nodeEnv);
    const args = parseSeedDemoArgs(process.argv.slice(2));

    return async (prisma) => {
      const { managerId, propertyId, tenants } = await seedDemo(prisma, {
        ...args,
        nodeEnv,
      });

      return [
        `Demo data ready: manager ${managerId}, property ${propertyId}, tenants ${tenants.length}.`,
        ...tenants.map(
          ({ userId, unitId, tenantId }) =>
            `  user ${userId}, unit ${unitId}, tenant ${tenantId}`,
        ),
      ];
    };
  });
}
