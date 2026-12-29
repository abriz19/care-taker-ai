import "reflect-metadata";

import { randomUUID } from "node:crypto";
import { UserRole } from "@prisma/client";

import { aiAnswer, createTriage } from "./maintenance-request.fixtures";

const SYNC = "mutation { syncCurrentUser { id role } }";
const CREATE_PROPERTY = `mutation ($input: PropertyInput!) {
  createProperty(input: $input) { id }
}`;
const CREATE_UNIT = `mutation ($id: ID!, $label: String!) {
  createUnit(propertyId: $id, label: $label) { id }
}`;
const ADD_TENANT = `mutation ($id: ID!, $input: TenantInput!) {
  addTenant(unitId: $id, input: $input) { id }
}`;
const CREATE_INVITATION = `mutation ($id: ID!) {
  createInvitation(tenantId: $id) { token }
}`;
const ACCEPT = `mutation ($token: String!) {
  acceptInvitation(token: $token) { role }
}`;
const UPLOAD = "mutation { createPhotoUpload { uploadId url } }";
const MINE = `query ($id: ID!) {
  myMaintenanceRequest(id: $id) {
    status photos { url } safetyGuidance { title }
    openQuestions { id kind }
  }
}`;
const ANSWER = `mutation ($input: AnswerClarificationsInput!) {
  answerClarifications(input: $input) { status }
}`;
const MANAGED = `query ($id: ID!) {
  managedMaintenanceRequest(id: $id) {
    status reviewReason updatedAt photos { url }
  }
}`;
const MANAGED_LIST = `{
  managedMaintenanceRequests { totalCount items { id status } }
}`;
const REVIEW = `mutation ($input: ReviewMaintenanceRequestInput!) {
  reviewMaintenanceRequest(input: $input) { status reviewReason category urgency }
}`;

interface Mine {
  status: string;
  photos: { url: string | null }[];
  safetyGuidance: { title: string }[];
  openQuestions: { id: string; kind: string }[];
}
interface Managed {
  status: string;
  reviewReason: string | null;
  updatedAt: string;
  photos: { url: string | null }[];
}

/**
 * Invitations and maintenance requests together, through the API. Only the two
 * accounts are written past it: the manager's role comes from a script.
 */
describe("the whole feature", () => {
  const triage = createTriage();
  const { graphql, read, work, sent, storage } = triage;

  beforeAll(triage.start);
  afterEach(async () => {
    await triage.cleanUp();
  });
  afterAll(triage.stop);

  it("takes a tenant from the invitation to the manager's decision, with and without photos and AI", async () => {
    const manager = await triage.createUser(UserRole.PROPERTY_MANAGER);
    const tenant = await triage.createUser(null);
    const idOf = async (query: string, variables: object) =>
      (await read<{ id: string }>(manager, query, variables)).id;

    const propertyId = await idOf(CREATE_PROPERTY, {
      input: { name: "Elm House", address: "7 Elm Street" },
    });
    const unit = await idOf(CREATE_UNIT, { id: propertyId, label: "Flat 7" });
    const tenantId = await idOf(ADD_TENANT, {
      id: unit,
      input: { name: "Test Tenant", email: "tenant@example.test" },
    });
    const { token } = await read<{ token: string }>(
      manager,
      CREATE_INVITATION,
      { id: tenantId },
    );
    await read(tenant, SYNC);
    await expect(read(tenant, ACCEPT, { token })).resolves.toEqual({
      role: "TENANT",
    });

    const home = { tenant, unit };
    const photos = async (count: number) => {
      const ids: string[] = [];
      for (let index = 0; index < count; index += 1) {
        const { uploadId, url } = await read<{ uploadId: string; url: string }>(
          tenant,
          UPLOAD,
        );
        storage.objects.set(
          url.replace("https://storage.test/", ""),
          Buffer.from([0xff, 0xd8, 0xff, index]),
        );
        ids.push(uploadId);
      }

      return ids;
    };
    const send = async (
      description: string,
      count: number,
      ...answers: object[]
    ) =>
      triage.submitWith(
        home,
        answers.map((change) => () => Promise.resolve(aiAnswer(change))),
        description,
        { photoUploadIds: await photos(count) },
      );
    const mine = (id: string) => read<Mine>(tenant, MINE, { id });
    const managed = (id: string) => read<Managed>(manager, MANAGED, { id });
    const photosSent = () => sent.at(-1)?.jpegs.length;
    const decide = async (id: string, category: string, urgency: string) =>
      read(manager, REVIEW, {
        input: {
          requestId: id,
          category,
          urgency,
          seenUpdatedAt: (await managed(id)).updatedAt,
        },
      });

    const routine = await send("The kitchen tap drips.", 0, {});
    await work();
    expect(photosSent()).toBe(0);
    await expect(mine(routine)).resolves.toMatchObject({
      status: "READY_FOR_DISPATCH",
      photos: [],
    });

    const withPhotos = await send("The wall has a damp patch.", 3, {});
    await work();
    expect(photosSent()).toBe(3);
    expect((await managed(withPhotos)).photos).toHaveLength(3);

    const emergency = await send("I smell gas in the kitchen.", 2, {
      urgency: "EMERGENCY",
    });
    // Before any assessment: the rule alone makes it an emergency.
    const atOnce = await mine(emergency);
    expect(atOnce.status).toBe("EMERGENCY");
    expect(atOnce.safetyGuidance).not.toEqual([]);
    expect(atOnce.photos).toHaveLength(2);
    await work();
    expect(photosSent()).toBe(2);

    const unclear = await send(
      "Something is wrong with the heating.",
      1,
      { questions: ["STILL_HAPPENING"] },
      {},
    );
    await work();
    const asked = await mine(unclear);
    expect(asked.status).toBe("NEEDS_INFORMATION");
    await read(tenant, ANSWER, {
      input: {
        requestId: unclear,
        answers: asked.openQuestions.map(({ id }) => ({
          clarificationId: id,
          answer: "NO",
        })),
      },
    });
    await work();
    expect(photosSent()).toBe(1);
    await expect(mine(unclear)).resolves.toMatchObject({
      status: "READY_FOR_DISPATCH",
    });

    const calls = sent.length;
    const aiOff = await send("The window does not close.", 1, {});
    const off = triage.worker("");
    while (await off.runNext());
    expect(sent).toHaveLength(calls);
    await expect(managed(aiOff)).resolves.toMatchObject({
      status: "TRIAGING",
      reviewReason: "AI_NOT_CONFIGURED",
    });

    await expect(
      decide(aiOff, "DOORS_WINDOWS_LOCKS", "ROUTINE"),
    ).resolves.toMatchObject({
      status: "READY_FOR_DISPATCH",
      reviewReason: null,
      category: "DOORS_WINDOWS_LOCKS",
    });
    await expect(
      decide(withPhotos, "PLUMBING", "EMERGENCY"),
    ).resolves.toMatchObject({ status: "EMERGENCY" });

    const list = await read<{
      totalCount: number;
      items: { id: string; status: string }[];
    }>(manager, MANAGED_LIST);
    expect(list.totalCount).toBe(5);
    expect(
      list.items
        .slice(0, 2)
        .map(({ id }) => id)
        .sort(),
    ).toEqual([emergency, withPhotos].sort());

    // A stranger with a valid token finds none of it.
    const stranger = `requests-${randomUUID()}`;
    const refused = await graphql(stranger, MINE, { id: withPhotos });
    expect(refused.errors).toBeDefined();
    expect(refused.data).toBeNull();
  });
});
