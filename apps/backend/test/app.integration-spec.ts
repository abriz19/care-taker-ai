import "reflect-metadata";

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { GraphQLSchemaHost } from "@nestjs/graphql";
import { Test } from "@nestjs/testing";
import { UserRole } from "@prisma/client";
import { buildSchema, lexicographicSortSchema, printSchema } from "graphql";
import { generateKeyPair, SignJWT, type KeyLike } from "jose";
import request from "supertest";
import type { App } from "supertest/types";

import { FIREBASE_JWKS } from "@infrastructure/auth";
import { PrismaService } from "@infrastructure/prisma";
import { AppModule, configureApp } from "../src/app";

const PROJECT_ID = "integration-test";
const UID = `integration-${Date.now()}`;

interface GraphqlBody {
  data?: Record<string, unknown> | null;
  errors?: { message: string; extensions: { code: string } }[];
}

describe("backend", () => {
  let app: INestApplication<App>;
  let privateKey: KeyLike;

  beforeAll(async () => {
    process.env.FIREBASE_PROJECT_ID = PROJECT_ID;

    const keys = await generateKeyPair("RS256");
    privateKey = keys.privateKey;

    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(FIREBASE_JWKS)
      .useValue(({ kid }: { kid?: string }) =>
        kid === "outage"
          ? Promise.reject(new TypeError("fetch failed"))
          : Promise.resolve(keys.publicKey),
      )
      .compile();

    app = module.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app
      .get(PrismaService)
      .user.deleteMany({ where: { firebaseUid: UID } });
    await app.close();
  });

  const token = (kid?: string) =>
    new SignJWT({ email: "person@example.test" })
      .setProtectedHeader({ alg: "RS256", kid })
      .setSubject(UID)
      .setIssuer(`https://securetoken.google.com/${PROJECT_ID}`)
      .setAudience(PROJECT_ID)
      .setExpirationTime("5m")
      .sign(privateKey);

  const graphql = async (query: string, bearer?: string) => {
    const call = request(app.getHttpServer()).post("/graphql");
    if (bearer) call.set("authorization", `Bearer ${bearer}`);

    return (await call.send({ query })).body as GraphqlBody;
  };

  it("reports a healthy database over REST and GraphQL", async () => {
    await request(app.getHttpServer())
      .get("/api/health")
      .expect(200, { status: "OK", database: "UP" });

    expect(await graphql("{ health { status database } }")).toEqual({
      data: { health: { status: "OK", database: "UP" } },
    });
  });

  it("refuses a protected query without a token", async () => {
    const { errors } = await graphql("{ me { id } }");

    expect(errors?.[0]?.extensions.code).toBe("UNAUTHORIZED");
  });

  it("answers a server-side failure in the common error format", async () => {
    const { errors } = await graphql("{ me { id } }", await token("outage"));

    expect(errors?.[0]).toMatchObject({
      message: "Could not verify the session.",
      extensions: { code: "SERVICE_UNAVAILABLE", statusCode: 503 },
    });
  });

  it("creates the user on first sync, then finds it", async () => {
    const bearer = await token();

    const before = await graphql("{ me { id } }", bearer);
    expect(before.errors?.[0]?.extensions.code).toBe("NOT_FOUND");

    const synced = await graphql("mutation { syncCurrentUser { id } }", bearer);
    expect(synced.errors).toBeUndefined();

    const me = await graphql("{ me { email } }", bearer);
    expect(me.data).toEqual({ me: { email: "person@example.test" } });
  });

  it("returns a null role for a newly synced account", async () => {
    const bearer = await token();
    await graphql("mutation { syncCurrentUser { id } }", bearer);

    expect(await graphql("{ me { role } }", bearer)).toEqual({
      data: { me: { role: null } },
    });
  });

  it("returns the role the account has in the database", async () => {
    const bearer = await token();
    await graphql("mutation { syncCurrentUser { id } }", bearer);
    await app.get(PrismaService).user.update({
      where: { firebaseUid: UID },
      data: { role: UserRole.PROPERTY_MANAGER },
    });

    expect(await graphql("{ me { role } }", bearer)).toEqual({
      data: { me: { role: "PROPERTY_MANAGER" } },
    });
  });

  it("answers unknown REST routes in the common error format", async () => {
    await request(app.getHttpServer())
      .get("/api/missing")
      .expect(404)
      .expect(({ body }) => {
        expect(body).toMatchObject({ code: "NOT_FOUND", statusCode: 404 });
      });
  });

  it("matches the committed schema.gql", () => {
    const committed = readFileSync(join(__dirname, "../schema.gql"), "utf8");
    const { schema } = app.get(GraphQLSchemaHost);

    expect(printSchema(lexicographicSortSchema(schema))).toBe(
      printSchema(lexicographicSortSchema(buildSchema(committed))),
    );
  });
});
