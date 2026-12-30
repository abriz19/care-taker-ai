import "reflect-metadata";

import { randomUUID } from "node:crypto";
import { ConfigModule } from "@nestjs/config";
import { Test, type TestingModule } from "@nestjs/testing";
import { UserRole } from "@prisma/client";

import { CONFIGS } from "@config";
import { PrismaModule, PrismaService } from "@infrastructure/prisma";

describe("data model", () => {
  let module: TestingModule;
  let prisma: PrismaService;
  let managerId: string;
  let unitId: string;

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

  beforeEach(async () => {
    const manager = await prisma.user.create({
      data: {
        firebaseUid: `data-model-${randomUUID()}`,
        role: UserRole.PROPERTY_MANAGER,
      },
    });
    managerId = manager.id;
    const property = await prisma.property.create({
      data: { managerId, name: "Test house", address: "1 Test Street" },
    });
    const unit = await prisma.unit.create({
      data: { propertyId: property.id, label: "Unit 1" },
    });
    unitId = unit.id;
  });

  // Invitations go with their tenant.
  afterEach(async () => {
    await prisma.tenant.deleteMany({ where: { unitId } });
    await prisma.unit.deleteMany({ where: { id: unitId } });
    await prisma.property.deleteMany({ where: { managerId } });
    await prisma.user.deleteMany({ where: { id: managerId } });
  });

  afterAll(async () => {
    await module.close();
  });

  const createTenant = () =>
    prisma.tenant.create({
      data: { unitId, name: "Test Tenant", email: "tenant@example.test" },
    });

  it("stores a tenant before they have an account", async () => {
    const tenant = await createTenant();

    await expect(
      prisma.tenant.findUnique({ where: { id: tenant.id } }),
    ).resolves.toMatchObject({ unitId, userId: null, endedAt: null });
  });

  it("stores an invitation with a token hash and an expiry", async () => {
    const { id: tenantId } = await createTenant();
    const tokenHash = randomUUID();
    const expiresAt = new Date("2030-01-01T00:00:00.000Z");

    const { id } = await prisma.invitation.create({
      data: { tenantId, tokenHash, expiresAt },
    });

    await expect(
      prisma.invitation.findUnique({ where: { id } }),
    ).resolves.toMatchObject({
      tenantId,
      tokenHash,
      expiresAt,
      acceptedAt: null,
      revokedAt: null,
    });
  });

  it("refuses the same token hash twice", async () => {
    const { id: tenantId } = await createTenant();
    const data = {
      tenantId,
      tokenHash: randomUUID(),
      expiresAt: new Date("2030-01-01T00:00:00.000Z"),
    };
    await prisma.invitation.create({ data });

    await expect(prisma.invitation.create({ data })).rejects.toMatchObject({
      code: "P2002",
    });
  });
});
