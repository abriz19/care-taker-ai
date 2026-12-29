import "reflect-metadata";

import { AiError } from "@infrastructure/ai";
import { PHOTO_LIMITS_MS } from "../src/modules/maintenance-request/services/request-photos.service";
import {
  aiAnswer,
  codeOf,
  createTriage,
  inputFor,
  type GraphqlBody,
} from "./maintenance-request.fixtures";

const MB = 1024 * 1024;
const OFF = "Photo uploads are not available.";
const UPLOAD =
  "mutation { createPhotoUpload { uploadId url expiresAt headers { name value } } }";
const PHOTOS = "photos { id url }";
const SUBMIT = `mutation ($input: SubmitMaintenanceRequestInput!) {
  submitMaintenanceRequest(input: $input) { id status safetyGuidance { title } ${PHOTOS} }
}`;
const MINE = `query ($id: ID!) { myMaintenanceRequest(id: $id) { id ${PHOTOS} } }`;
const STATUS = "query ($id: ID!) { myMaintenanceRequest(id: $id) { status } }";
const MY_LIST = `{ myMaintenanceRequests { id ${PHOTOS} } }`;
const MANAGED = `query ($id: ID!) {
  managedMaintenanceRequest(id: $id) { id ${PHOTOS} activities { type byUser note } }
}`;
const MANAGED_LIST = "{ managedMaintenanceRequests { items { id } } }";
const REVIEW = `mutation ($input: ReviewMaintenanceRequestInput!) {
  reviewMaintenanceRequest(input: $input) { status ${PHOTOS} }
}`;
const ANSWER = `mutation ($input: AnswerClarificationsInput!) {
  answerClarifications(input: $input) { status ${PHOTOS} }
}`;

interface Sent {
  id: string;
  status: string;
  safetyGuidance: object[];
  photos: { id: string; url: string | null }[];
}

/** A JPEG as far as its first bytes tell, with a text of its own. */
const jpeg = (text = "photo", size = 0) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.from(text),
    Buffer.alloc(Math.max(0, size - 4 - text.length)),
  ]);

/** Photos from the upload to the assessment, against PostgreSQL, with stand-ins for the bucket and Gemini. */
describe("request photos", () => {
  const triage = createTriage();
  const { graphql, read, household, stored, work, storage } = triage;
  const { objects, calls, failing, hanging, hooks } = storage;

  let home: Awaited<ReturnType<typeof household>>;

  beforeAll(triage.start);
  beforeEach(async () => {
    objects.clear();
    failing.clear();
    hanging.clear();
    hooks.onCall = undefined;
    triage.sent.length = 0;
    triage.logged.length = 0;
    home = await household("House A");
    calls.length = 0;
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await triage.cleanUp();
  });
  afterAll(triage.stop);

  /** Uploads as the browser does, and returns the id for the submit. */
  const upload = async (bytes: Buffer | null = jpeg(), uid = home.tenant) => {
    const { uploadId, url } = await read<{ uploadId: string; url: string }>(
      uid,
      UPLOAD,
    );
    if (bytes) objects.set(url.replace("https://storage.test/", ""), bytes);

    return uploadId;
  };
  const send = (photoUploadIds: string[], change: object = {}) =>
    graphql(home.tenant, SUBMIT, {
      input: inputFor(home.unit, { photoUploadIds, ...change }),
    });
  const resultOf = ({ data, errors }: GraphqlBody) => {
    expect(errors).toBeUndefined();

    return Object.values(data ?? {})[0] as Sent;
  };
  const photosOf = (requestId: string) =>
    triage.prisma().maintenancePhoto.findMany({
      where: { requestId },
      orderBy: { position: "asc" },
    });
  const requests = () =>
    triage.prisma().maintenanceRequest.count({ where: { unitId: home.unit } });
  const methods = () => calls.map(({ method }) => method);
  /** The photos that were left out, as the manager reads them. */
  const skipped = async (id: string) => {
    const { activities } = await read<{
      activities: { type: string; note: string | null }[];
    }>(home.manager, MANAGED, { id });

    return activities
      .filter(({ type }) => type === "PHOTO_SKIPPED")
      .map(({ note }) => note);
  };
  const DANGER = { description: "There is a fire", visitWindows: [] };

  /** Whether a storage call was made while a transaction was open. */
  const watchTransactions = () => {
    const prisma = triage.prisma();
    const run = prisma.$transaction.bind(prisma) as (
      ...args: unknown[]
    ) => Promise<unknown>;
    let open = 0;
    let isInside = false;
    jest
      .spyOn(prisma, "$transaction")
      .mockImplementation(async (...args: unknown[]) => {
        open += 1;
        try {
          return await run(...args);
        } finally {
          open -= 1;
        }
      });
    hooks.onCall = () => {
      if (open > 0) isInside = true;
    };

    return () => isInside;
  };

  describe("createPhotoUpload", () => {
    it("gives a tenant a new place of their own for one JPEG", async () => {
      const userId = await triage.userIdOf(home.tenant);

      const first = await read<{ uploadId: string }>(home.tenant, UPLOAD);
      const second = await read<{ uploadId: string }>(home.tenant, UPLOAD);

      expect(first).toEqual({
        uploadId: expect.any(String) as unknown,
        url: `https://storage.test/uploads/${userId}/${first.uploadId}`,
        expiresAt: expect.any(String) as unknown,
        headers: [
          { name: "Content-Type", value: "image/jpeg" },
          { name: "x-goog-content-length-range", value: `1,${4 * MB}` },
        ],
      });
      expect(second.uploadId).not.toBe(first.uploadId);
    });

    it("is for tenants, and says when photos are off", async () => {
      expect(codeOf(await graphql(null, UPLOAD))).toBe("UNAUTHORIZED");
      expect(codeOf(await graphql(home.manager, UPLOAD))).toBe("FORBIDDEN");
      expect(calls).toEqual([]);

      failing.add("all");
      const body = await graphql(home.tenant, UPLOAD);
      expect(codeOf(body)).toBe("SERVICE_UNAVAILABLE");
      expect(body.errors?.[0]?.message).toBe(OFF);
    });
  });

  describe("submit", () => {
    it("keeps references, sizes and positions of checked copies, for tenant and manager", async () => {
      const bytes = [jpeg("one"), jpeg("two!"), jpeg("three")];
      const ids: string[] = [];
      for (const each of bytes) ids.push(await upload(each));

      const sent = resultOf(await send(ids));

      const rows = await photosOf(sent.id);
      expect(rows.map(({ position }) => position)).toEqual([1, 2, 3]);
      expect(rows.map(({ sizeBytes }) => sizeBytes)).toEqual([7, 8, 9]);
      expect(rows.map(({ objectKey }) => objects.get(objectKey))).toEqual(
        bytes,
      );
      for (const { objectKey } of rows) {
        expect(objectKey).toMatch(/^photos\/[\da-f-]{36}$/);
      }
      const photos = rows.map(({ id, objectKey }) => ({
        id,
        url: `https://storage.test/${objectKey}?signed`,
      }));
      expect(sent.photos).toEqual(photos);
      for (const [uid, query] of [
        [home.tenant, MINE],
        [home.manager, MANAGED],
      ] as const) {
        await expect(read(uid, query, { id: sent.id })).resolves.toMatchObject({
          photos,
        });
      }
    });

    it("never touches the storage without photos, also when it is off", async () => {
      failing.add("all");

      resultOf(await send([]));
      resultOf(await send([], DANGER));

      expect(calls).toEqual([]);
    });

    it("takes a photo of exactly 4 MB", async () => {
      const id = await upload(jpeg("big", 4 * MB));

      expect(resultOf(await send([id])).photos).toHaveLength(1);
    });

    it("names every photo that cannot be kept by its place in the list, and stores nothing", async () => {
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
      const ids = [await upload(null), await upload(), await upload(png)];

      const body = await send(ids);
      const tooLarge = await send([await upload(jpeg("big", 4 * MB + 1))]);

      expect(codeOf(body)).toBe("UNPROCESSABLE_ENTITY");
      expect(body.errors?.[0]?.extensions.errors).toEqual({
        "photoUploadIds.0": ["This photo has not arrived. Add it again."],
        "photoUploadIds.2": ["This photo is not a JPEG."],
      });
      expect(tooLarge.errors?.[0]?.extensions.errors).toEqual({
        "photoUploadIds.0": ["This photo is larger than 4 MB."],
      });
      await expect(requests()).resolves.toBe(0);
    });

    it("finds no upload of another tenant", async () => {
      const other = await household("House B");
      const id = await upload(jpeg("theirs"), other.tenant);

      const body = await send([id]);

      expect(codeOf(body)).toBe("UNPROCESSABLE_ENTITY");
      const userId = await triage.userIdOf(home.tenant);
      expect(calls.filter(({ method }) => method === "copy")).toEqual([
        { method: "copy", key: `uploads/${userId}/${id}` },
      ]);
    });

    it("checks and keeps the copy, whatever happens to the upload after it", async () => {
      const id = await upload(jpeg("first"));
      hooks.onCall = (method) => {
        if (method !== "inspect") return;
        for (const key of objects.keys()) {
          if (key.startsWith("uploads/")) objects.set(key, Buffer.from("evil"));
        }
      };

      const sent = resultOf(await send([id]));

      const [photo] = await photosOf(sent.id);
      expect(objects.get(photo?.objectKey ?? "")).toEqual(jpeg("first"));
      expect(calls).toContainEqual({
        method: "inspect",
        key: photo?.objectKey,
      });
    });

    it("gives two requests with the same upload a copy each", async () => {
      const id = await upload();

      const first = resultOf(await send([id]));
      const second = resultOf(await send([id]));

      const keys = [
        ...(await photosOf(first.id)),
        ...(await photosOf(second.id)),
      ];
      expect(new Set(keys.map(({ objectKey }) => objectKey)).size).toBe(2);
    });

    it("answers a repeat without copying again, also when the storage is off", async () => {
      const input = inputFor(home.unit, { photoUploadIds: [await upload()] });
      const first = resultOf(await graphql(home.tenant, SUBMIT, { input }));
      calls.length = 0;
      failing.add("all");
      objects.clear();

      const again = resultOf(await graphql(home.tenant, SUBMIT, { input }));

      expect(again).toEqual({
        ...first,
        photos: first.photos.map(({ id }) => ({ id, url: null })),
      });
      expect(methods()).toEqual(["createDownloadUrl"]);
    });

    it.each([
      ["a routine request", {}],
      ["an emergency", DANGER],
    ])(
      "stores %s once when it arrives twice at once",
      async (_case, change) => {
        const input = inputFor(home.unit, {
          photoUploadIds: [await upload(jpeg("a")), await upload(jpeg("b"))],
          ...change,
        });

        const [first, second] = (
          await Promise.all([
            graphql(home.tenant, SUBMIT, { input }),
            graphql(home.tenant, SUBMIT, { input }),
          ])
        ).map(resultOf);

        expect(second).toEqual(first);
        expect(first?.photos).toHaveLength(2);
        await expect(requests()).resolves.toBe(1);
      },
    );

    it("returns the stored request when only the storage of its twin fails", async () => {
      const input = inputFor(home.unit, { photoUploadIds: [await upload()] });
      let twin: Promise<Sent> | undefined;
      hooks.onCall = async (method) => {
        if (method !== "copy" || twin) return;
        twin = graphql(home.tenant, SUBMIT, { input }).then(resultOf);
        await twin;
        failing.add("copy");
      };

      const sent = resultOf(await graphql(home.tenant, SUBMIT, { input }));

      expect(sent).toEqual(await twin);
      await expect(requests()).resolves.toBe(1);
    });

    it.each([
      ["is off", () => failing.add("all")],
      ["hangs", () => hanging.add("inspect")],
    ])(
      "says that the request can go without photos when the storage %s",
      async (_case, fail) => {
        const ids = [await upload()];
        jest.replaceProperty(PHOTO_LIMITS_MS, "submit", 200);
        fail();

        const body = await send(ids);

        expect(codeOf(body)).toBe("SERVICE_UNAVAILABLE");
        expect(body.errors?.[0]?.message).toBe(
          "Photos cannot be stored right now. You can send the request without photos.",
        );
        await expect(requests()).resolves.toBe(0);
      },
    );
  });

  describe("an emergency", () => {
    it.each<[string, object]>([
      ["a rule", DANGER],
      ["a ticked box", { reportedHazards: ["GAS_LEAK"] }],
    ])(
      "by %s keeps the photos that work and names the others",
      async (_case, change) => {
        const ids = [
          await upload(null),
          await upload(jpeg("good")),
          await upload(Buffer.from("no photo")),
        ];

        const sent = resultOf(await send(ids, change));

        expect(sent).toMatchObject({ status: "EMERGENCY", photos: [{}] });
        expect(sent.safetyGuidance).toHaveLength(1);
        await expect(photosOf(sent.id)).resolves.toMatchObject([
          { position: 2 },
        ]);
        await expect(skipped(sent.id)).resolves.toEqual([
          "Photo 1: missing",
          "Photo 3: not a JPEG",
        ]);
        const { activities } = await read<{ activities: { type: string }[] }>(
          home.manager,
          MANAGED,
          { id: sent.id },
        );
        expect(activities.map(({ type }) => type)).toEqual([
          "SUBMITTED",
          "PHOTO_SKIPPED",
          "PHOTO_SKIPPED",
          "SAFETY_CHECKED",
        ]);
        expect(activities[1]).toMatchObject({ byUser: false });
      },
    );

    it("names the photos that were left out in the order of the form", async () => {
      const ids = [await upload(null), await upload(null), await upload(null)];
      const { id } = resultOf(await send(ids, DANGER));
      const { activityLog } = triage.prisma();
      const where = { requestId: id, type: "PHOTO_SKIPPED" } as const;
      const entries = await activityLog.findMany({
        where,
        orderBy: { note: "asc" },
      });
      // The first photo gets the highest id, so that an order by id shows.
      const descending = entries
        .map((entry) => entry.id)
        .sort()
        .reverse();
      await activityLog.deleteMany({ where });
      await activityLog.createMany({
        data: entries.map((entry, index) => ({
          ...entry,
          id: descending[index],
        })),
      });

      await expect(skipped(id)).resolves.toEqual([
        "Photo 1: missing",
        "Photo 2: missing",
        "Photo 3: missing",
      ]);
    });

    it("is stored with its guidance when the storage is off", async () => {
      const ids = [await upload(), await upload()];
      failing.add("all");

      const sent = resultOf(await send(ids, DANGER));

      expect(sent).toMatchObject({
        status: "EMERGENCY",
        safetyGuidance: [{ title: "Possible fire" }],
        photos: [],
      });
      await expect(skipped(sent.id)).resolves.toEqual([
        "Photo 1: storage unavailable",
        "Photo 2: storage unavailable",
      ]);
    });

    it("waits less than 5 seconds for a storage that hangs at every step", async () => {
      const ids = [await upload(jpeg("good")), await upload()];
      const userId = await triage.userIdOf(home.tenant);
      hanging.add(`copy uploads/${userId}/${ids[1]}`).add("createDownloadUrl");
      const start = Date.now();

      const sent = resultOf(await send(ids, DANGER));

      expect(Date.now() - start).toBeLessThan(5_000);
      expect(sent).toMatchObject({
        status: "EMERGENCY",
        safetyGuidance: [{ title: "Possible fire" }],
        photos: [{ url: null }],
      });
      await expect(skipped(sent.id)).resolves.toEqual([
        "Photo 2: storage unavailable",
      ]);
    }, 10_000);
  });

  describe("reading", () => {
    it.each([
      ["is off", () => failing.add("all")],
      ["hangs", () => hanging.add("createDownloadUrl")],
    ])(
      "shows the request without links when the storage %s",
      async (_case, fail) => {
        const { id, photos } = resultOf(await send([await upload()]));
        jest.replaceProperty(PHOTO_LIMITS_MS, "links", 200);
        fail();

        const expected = { photos: [{ id: photos[0]?.id, url: null }] };
        await expect(read(home.tenant, MINE, { id })).resolves.toMatchObject(
          expected,
        );
        await expect(
          read(home.manager, MANAGED, { id }),
        ).resolves.toMatchObject(expected);
      },
    );

    it("signs nothing for a list or a status, nor for strangers", async () => {
      const { id, photos } = resultOf(await send([await upload()]));
      const other = await household("House B");
      calls.length = 0;

      await expect(read(home.tenant, MY_LIST)).resolves.toEqual([
        { id, photos: [{ id: photos[0]?.id, url: null }] },
      ]);
      await read(home.manager, MANAGED_LIST);
      await read(home.tenant, STATUS, { id });
      expect(codeOf(await graphql(other.tenant, MINE, { id }))).toBe(
        "NOT_FOUND",
      );
      expect(codeOf(await graphql(other.manager, MANAGED, { id }))).toBe(
        "NOT_FOUND",
      );

      expect(calls).toEqual([]);
    });
  });

  describe("triage", () => {
    const sendTo = async (
      ids: string[],
      ...replies: (() => Promise<unknown>)[]
    ) => {
      // The marker of the stand-in goes into the description.
      const id = await triage.submitWith(home, replies, undefined, {
        photoUploadIds: ids,
      });
      calls.length = 0;

      return id;
    };
    const good = () => Promise.resolve(aiAnswer());

    it("sends the photos in their order, and nothing new without photos", async () => {
      await sendTo([await upload(jpeg("1")), await upload(jpeg("2"))], good);
      await work();
      await sendTo([], good);
      await work();

      const [withPhotos, without] = triage.sent;
      expect(withPhotos?.jpegs).toEqual([jpeg("1"), jpeg("2")]);
      expect(withPhotos?.instructions).toContain("photos after the report");
      expect(without?.jpegs).toEqual([]);
      expect(without?.instructions).not.toMatch(/photo/i);
    });

    it.each([
      ["cannot be read", () => failing.add("download")],
      ["was deleted", () => objects.clear()],
      ["hangs", () => hanging.add("download")],
    ])(
      "never assesses without a photo that %s: three attempts, then the manager",
      async (_case, fail) => {
        const id = await sendTo([await upload()], good);
        jest.replaceProperty(PHOTO_LIMITS_MS, "triage", 100);
        const before = new Map(objects);
        fail();

        for (const reviewReason of [null, null, "AI_UNAVAILABLE"]) {
          await work();
          await expect(stored(id)).resolves.toMatchObject({
            status: "TRIAGING",
            reviewReason,
            triageResults: [],
          });
          await triage.makeDue(id);
        }
        expect(triage.sent).toEqual([]);

        // An hourly attempt finds the photo again.
        failing.clear();
        hanging.clear();
        for (const [key, bytes] of before) objects.set(key, bytes);
        await work();
        expect(triage.sent[0]?.jpegs).toEqual([jpeg()]);
        await expect(stored(id)).resolves.toMatchObject({
          status: "READY_FOR_DISPATCH",
          reviewReason: null,
        });
      },
    );

    it("waits for a key without loading photos, also while the storage is down", async () => {
      const id = await sendTo([await upload()], good);
      const off = triage.worker("");
      failing.add("all");

      // More often than the 24 hourly attempts of any other failure.
      for (let hour = 0; hour < 30; hour += 1) {
        while (await off.runNext());
        await triage.makeDue(id);
      }

      expect(calls).toEqual([]);
      await expect(stored(id)).resolves.toMatchObject({
        status: "TRIAGING",
        reviewReason: "AI_NOT_CONFIGURED",
        tasks: [{ completedAt: null }],
      });

      failing.clear();
      await work();
      expect(triage.sent[0]?.jpegs).toEqual([jpeg()]);
      await expect(stored(id)).resolves.toMatchObject({
        status: "READY_FOR_DISPATCH",
        reviewReason: null,
      });
    });

    it("leaves the decision of a manager alone that came during a download", async () => {
      const id = await sendTo([await upload()], () =>
        Promise.reject(new AiError("REJECTED", 400)),
      );
      await work();
      await triage.makeDue(id);
      hooks.onCall = async (method) => {
        if (method !== "download") return;
        hooks.onCall = undefined;
        const { updatedAt } = await stored(id);
        resultOf(
          await graphql(home.manager, REVIEW, {
            input: {
              requestId: id,
              category: "GENERAL",
              urgency: "ROUTINE",
              seenUpdatedAt: updatedAt,
            },
          }),
        );
      };

      await work();

      const request = await stored(id);
      expect(request).toMatchObject({
        status: "READY_FOR_DISPATCH",
        category: "GENERAL",
        reviewReason: null,
        triageResults: [],
      });
      expect(request.activities.at(-1)?.type).toBe("MANAGER_REVIEWED");
    });
  });

  it("makes no storage call while a transaction is open", async () => {
    const isInside = watchTransactions();
    const id = await triage.submitWith(
      home,
      [() => Promise.resolve(aiAnswer({ questions: ["SMELL_OF_GAS"] }))],
      undefined,
      { photoUploadIds: [await upload()] },
    );
    await work();
    await read(home.tenant, MINE, { id });
    const { clarifications } = await stored(id);
    const answered = resultOf(
      await graphql(home.tenant, ANSWER, {
        input: {
          requestId: id,
          answers: clarifications.map((asked) => ({
            clarificationId: asked.id,
            answer: "NO",
          })),
        },
      }),
    );
    expect(answered.photos).toHaveLength(1);
    const { updatedAt } = await stored(id);
    const other = resultOf(await send([await upload()], DANGER));
    expect(other.photos).toHaveLength(1);
    await triage.prisma().maintenanceRequest.update({
      where: { id },
      data: { reviewReason: "AI_UNAVAILABLE", updatedAt },
    });
    const reviewed = resultOf(
      await graphql(home.manager, REVIEW, {
        input: {
          requestId: id,
          category: "GENERAL",
          urgency: "ROUTINE",
          seenUpdatedAt: updatedAt,
        },
      }),
    );
    expect(reviewed.photos).toMatchObject([
      { url: expect.any(String) as unknown },
    ]);

    expect(new Set(methods())).toEqual(
      new Set([
        "createUploadUrl",
        "copy",
        "inspect",
        "createDownloadUrl",
        "download",
      ]),
    );
    expect(isInside()).toBe(false);
  });

  it("logs the request and the kind of failure, but no place, link or upload", async () => {
    const userId = await triage.userIdOf(home.tenant);
    const ids = [await upload(), await upload(null), await upload(jpeg("c"))];
    failing.add(`copy uploads/${userId}/${ids[0]}`).add("createDownloadUrl");
    failing.add("download");

    const { id } = resultOf(await send(ids, DANGER));
    await work();

    expect(triage.logged).toContainEqual(
      expect.objectContaining({
        message: "A photo could not be kept",
        requestId: id,
        position: 1,
      }),
    );
    expect(triage.logged).toContainEqual(
      expect.objectContaining({
        message: "A photo link could not be made",
        requestId: id,
      }),
    );
    expect(triage.logged).toContainEqual(
      expect.objectContaining({
        message: "A triage attempt failed",
        requestId: id,
        failure: "PHOTO_UNAVAILABLE",
      }),
    );
    const output = JSON.stringify(triage.logged);
    for (const secret of ["uploads/", "photos/", "storage.test", userId]) {
      expect(output).not.toContain(secret);
    }
    for (const uploadId of ids) expect(output).not.toContain(uploadId);
  });
});
