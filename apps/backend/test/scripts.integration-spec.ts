import "reflect-metadata";

import { randomUUID } from "node:crypto";
import { ConfigModule } from "@nestjs/config";
import { Test, type TestingModule } from "@nestjs/testing";
import { UserRole } from "@prisma/client";

import { AppEnvironment, CONFIGS } from "@config";
import { PrismaModule, PrismaService } from "@infrastructure/prisma";
import { addManager } from "../src/scripts/manager-add";
import { seedDemo, type SeedDemoArgs } from "../src/scripts/seed-demo";

describe("operator scripts", () => {
  let module: TestingModule;
  let prisma: PrismaService;
  const uids: string[] = [];

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: CONFIGS }),
        PrismaModule,
      ],
    }).compile();
    await module.init();
    prisma = module.get(PrismaService);
  });

  // Runs after a failed test too, and only removes what these uids own.
  afterEach(async () => {
    const users = { firebaseUid: { in: uids } };
    const property = { manager: users };

    await prisma.tenant.deleteMany({
      where: { OR: [{ unit: { property } }, { user: users }] },
    });
    await prisma.unit.deleteMany({ where: { property } });
    await prisma.property.deleteMany({ where: property });
    await prisma.user.deleteMany({ where: users });
    uids.length = 0;
  });

  afterAll(async () => {
    await module.close();
  });

  const newUid = () => {
    const uid = `scripts-${randomUUID()}`;
    uids.push(uid);

    return uid;
  };

  // As after a first sign-in: an email and, unless given, no role.
  const createUser = (role: UserRole | null = null) => {
    const firebaseUid = newUid();

    return prisma.user.create({
      data: { firebaseUid, email: `${firebaseUid}@example.test`, role },
    });
  };

  const findUser = (firebaseUid: string) =>
    prisma.user.findUnique({ where: { firebaseUid } });

  describe("manager:add", () => {
    it("makes an existing account a property manager", async () => {
      const user = await createUser();

      await expect(addManager(prisma, user.firebaseUid)).resolves.toEqual({
        userId: user.id,
        changed: true,
      });
      await expect(findUser(user.firebaseUid)).resolves.toMatchObject({
        role: UserRole.PROPERTY_MANAGER,
        email: user.email,
      });
    });

    it("changes nothing on a second run", async () => {
      const { firebaseUid } = await createUser();
      await addManager(prisma, firebaseUid);
      const before = await findUser(firebaseUid);

      await expect(addManager(prisma, firebaseUid)).resolves.toMatchObject({
        changed: false,
      });
      await expect(findUser(firebaseUid)).resolves.toEqual(before);
    });

    it("reports an account that never signed in", async () => {
      const uid = newUid();

      await expect(addManager(prisma, uid)).rejects.toThrow(/sign in once/);
      await expect(findUser(uid)).resolves.toBeNull();
    });

    it("refuses a tenant", async () => {
      const tenant = await createUser(UserRole.TENANT);

      await expect(addManager(prisma, tenant.firebaseUid)).rejects.toThrow(
        /one role/,
      );
      await expect(findUser(tenant.firebaseUid)).resolves.toEqual(tenant);
    });
  });

  describe("seed:demo", () => {
    const seed = (
      args: SeedDemoArgs,
      nodeEnv: AppEnvironment = AppEnvironment.TEST,
    ) => seedDemo(prisma, { ...args, nodeEnv });

    const newAccounts = async () => {
      const manager = await createUser();
      const tenants = [await createUser(), await createUser()];
      const args: SeedDemoArgs = {
        managerUid: manager.firebaseUid,
        tenantUids: tenants.map(({ firebaseUid }) => firebaseUid),
      };

      return { manager, tenants, args };
    };

    const snapshot = async () => {
      const users = { firebaseUid: { in: uids } };
      const property = { manager: users };
      const orderBy = { id: "asc" } as const;

      return {
        users: await prisma.user.findMany({ where: users, orderBy }),
        properties: await prisma.property.findMany({
          where: property,
          orderBy,
        }),
        units: await prisma.unit.findMany({ where: { property }, orderBy }),
        tenants: await prisma.tenant.findMany({
          where: { unit: { property } },
          orderBy,
        }),
      };
    };

    const expectRefusal = async (
      args: SeedDemoArgs,
      message: RegExp,
      nodeEnv?: AppEnvironment,
    ) => {
      const before = await snapshot();

      await expect(seed(args, nodeEnv)).rejects.toThrow(message);
      await expect(snapshot()).resolves.toEqual(before);
    };

    it("sets the roles and creates a property with a linked, active tenant each", async () => {
      const { manager, tenants, args } = await newAccounts();

      const result = await seed(args);

      await expect(findUser(manager.firebaseUid)).resolves.toMatchObject({
        id: result.managerId,
        role: UserRole.PROPERTY_MANAGER,
        email: manager.email,
      });
      const property = await prisma.property.findUnique({
        where: { id: result.propertyId },
        include: {
          units: {
            orderBy: { label: "asc" },
            include: { tenants: { include: { user: true } } },
          },
        },
      });
      expect(property?.managerId).toBe(result.managerId);
      expect(property?.units).toHaveLength(2);
      expect(
        property?.units.map((unit) =>
          unit.tenants.map(({ user, endedAt, email }) => ({
            uid: user?.firebaseUid,
            role: user?.role,
            accountEmail: user?.email,
            endedAt,
            exampleEmail: email.endsWith("@example.com"),
          })),
        ),
      ).toEqual(
        tenants.map(({ firebaseUid, email }) => [
          {
            uid: firebaseUid,
            role: UserRole.TENANT,
            accountEmail: email,
            endedAt: null,
            exampleEmail: true,
          },
        ]),
      );
    });

    it("changes nothing on a second run", async () => {
      const { args } = await newAccounts();
      const first = await seed(args);
      const before = await snapshot();

      await expect(seed(args)).resolves.toEqual(first);
      await expect(snapshot()).resolves.toEqual(before);
    });

    it("refuses an unknown manager uid, and writes nothing", async () => {
      const { args } = await newAccounts();

      await expectRefusal(
        { ...args, managerUid: newUid() },
        /^No account for the uid of the manager\./,
      );
    });

    it("refuses an unknown tenant uid, and writes nothing", async () => {
      const { args } = await newAccounts();
      const known = await createUser();

      await expectRefusal(
        { ...args, tenantUids: [known.firebaseUid, newUid()] },
        /^No account for the uid of tenant number 2\./,
      );
    });

    it("refuses a tenant uid that is a manager, and writes nothing", async () => {
      const manager = await createUser(UserRole.PROPERTY_MANAGER);
      const { args } = await newAccounts();
      args.tenantUids.push(manager.firebaseUid);

      await expectRefusal(args, /one role/);
    });

    it("refuses a manager uid that is a tenant, and writes nothing", async () => {
      const tenant = await createUser(UserRole.TENANT);
      const { args } = await newAccounts();

      await expectRefusal(
        { ...args, managerUid: tenant.firebaseUid },
        /one role/,
      );
    });

    it("refuses to run in production", async () => {
      const { args } = await newAccounts();

      await expectRefusal(args, /production/, AppEnvironment.PRODUCTION);
    });
  });
});
