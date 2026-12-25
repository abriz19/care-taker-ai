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

A `DateTime` input needs a UTC offset or `Z`, and its `Date` field needs `@IsDate()`, which refuses a time without one. One GraphQL request can select at most 100 fields in production and 500 elsewhere, counted through fragments.

## Maintenance requests

`modules/maintenance-request` lets tenants submit requests and property managers read them.

- **Access is checked in the database on every call.** `UserAccessService` in `src/shared/user` checks the role first (`FORBIDDEN`). The query then contains the link: a tenant reads only their own requests and needs an active tenancy of the unit, a manager must manage its property. A record that is missing and one that belongs to someone else give the same `NOT_FOUND`.
- **Emergencies need no AI.** The rules in `domain/` read the description and the ticked hazards during the submit. If one fires, the same transaction stores the request and moves it to `EMERGENCY`, and the response contains the safety guidance. Visit windows that cannot be used are left out then; without an emergency they are refused.
- **A submit can be repeated.** The form sends a `submissionId`. The stored one is derived from it and the whole content. The same form returns the first request, also when two submits arrive at the same moment. Changed content is a new request that the rules check again.
- **A failed submit leaves one log line** with the submission, unit and user id, the rule ids and the error code. `submissionId` is the id from the form, `storedSubmissionId` the one in the database.
- **History and logs hold no tenant text.** Activity notes contain rule ids and enum values only. Unexpected database errors are replaced before they reach the exception filter, because their message can quote the row.

## What comes from VITALsync, and what differs

Kept: the layer rule, CQRS in feature modules, the global Firebase guard with `@Public()` and `@CurrentUser()`, `safeQuery`, validated config, Prisma models split by file, and the Jest and Vitest split.

- **Prisma is inside the backend**, not in a package. Only the backend uses it, and clients cannot import it by accident.
- **Types come from a committed schema.** VITALsync's codegen needs a running API.
- **Operations are shared** in `packages/types`, because two clients use them.
- **Packages have no build step.** Next.js and Metro compile the source.
- **No Passport or Firebase Admin SDK.** Verifying a token needs only Google's public keys.
- **Stricter checks.** `any` is an error, web builds fail on type errors, and CI runs lint.
- **Roles come from the database**, not from the token. See "Maintenance requests".

## Known version choices

- TypeScript stays on 5.9, as in VITALsync. Expo 57 recommends 6.0, so `apps/mobile/package.json` excludes it from Expo's version check.
- React is pinned to 19.2.3, the version Expo 57 requires, so the repository has one copy.
- `jose` stays on 5.x: 6.x is ESM only, which Jest cannot load in this CommonJS backend.
