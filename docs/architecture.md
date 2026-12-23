# Architecture

One backend serves one web app and one mobile app over GraphQL.

```text
apps/web ────┐
             ├─ @abriz/shared (client) ── GraphQL ── apps/backend ── PostgreSQL
apps/mobile ─┘        @abriz/types (contract)
```

## Backend layers

- `src/modules/<feature>`: one Nest module per feature.
- `src/shared/<entity>`: code several features need. Create it when the first case appears.
- `src/infrastructure/<concern>`: auth, errors, GraphQL, logging, Prisma, validation. No business logic.
- `src/config`: validated environment.

Imports only go down this list, and `src/config` may be used anywhere.

A request passes the request logger, `FirebaseGuard`, validation, the resolver, then a command or query handler. Any exception ends in `AllExceptionsFilter`, which returns `code`, `statusCode`, `message` and optional field `errors`, for REST and GraphQL alike.

## API contract

Resolvers define the schema. `yarn codegen` writes `apps/backend/schema.gql` from them, without a database, then generates the types in `packages/types`. Both are committed. CI fails if they are out of date.

## What comes from VITALsync, and what differs

Kept: the layer rule, CQRS in feature modules, the global Firebase guard with `@Public()` and `@CurrentUser()`, `safeQuery`, validated config, Prisma models split by file, and the Jest and Vitest split.

- **Prisma is inside the backend**, not in a package. Only the backend uses it, and clients cannot import it by accident.
- **Types come from a committed schema.** VITALsync's codegen needs a running API.
- **Operations are shared** in `packages/types`, because two clients use them.
- **Packages have no build step.** Next.js and Metro compile the source.
- **No Passport or Firebase Admin SDK.** Verifying a token needs only Google's public keys.
- **Stricter checks.** `any` is an error, web builds fail on type errors, and CI runs lint.
- **No permissions yet.** Every signed-in user is equal until the product defines roles.

## Known version choices

- TypeScript stays on 5.9, as in VITALsync. Expo 57 recommends 6.0, so `apps/mobile/package.json` excludes it from Expo's version check.
- React is pinned to 19.2.3, the version Expo 57 requires, so the repository has one copy.
- `jose` stays on 5.x: 6.x is ESM only, which Jest cannot load in this CommonJS backend.
