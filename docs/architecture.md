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
- `src/infrastructure/<concern>`: AI, auth, errors, GraphQL, logging, Prisma, validation. No business logic.
- `src/config`: validated environment.

Imports only go down this list, and `src/config` may be used anywhere.

A request passes the request logger, `FirebaseGuard`, validation, the resolver, then a command or query handler. Any exception ends in `AllExceptionsFilter`, which returns `code`, `statusCode`, `message` and optional field `errors`, for REST and GraphQL alike.

## API contract

Resolvers define the schema. `yarn codegen` writes `apps/backend/schema.gql` from them, without a database, then generates the types in `packages/types`. Both are committed. CI fails if they are out of date.

A `DateTime` input needs a UTC offset or `Z`, and its `Date` field needs `@IsDate()`, which refuses a time without one. One GraphQL request can select at most 100 fields in production and 500 elsewhere, counted through fragments.

## Maintenance requests

`modules/maintenance-request` lets tenants submit requests and answer questions, and property managers read and decide them.

- **Access is checked in the database on every call.** `UserAccessService` in `src/shared/user` checks the role first (`FORBIDDEN`). The query then contains the link: a tenant reads only their own requests and needs an active tenancy of the unit, a manager must manage its property. A record that is missing and one that belongs to someone else give the same `NOT_FOUND`.
- **Emergencies need no AI.** The rules in `domain/` read the description and the ticked hazards during the submit. If one fires, the same transaction stores the request and moves it to `EMERGENCY`, and the response contains the safety guidance. Visit windows that cannot be used are left out then; without an emergency they are refused.
- **A submit can be repeated.** The form sends a `submissionId`. The stored one is derived from it and the whole content. The same form returns the first request, also when two submits arrive at the same moment. Changed content is a new request that the rules check again.
- **A failed submit leaves one log line** with the submission, unit and user id, the rule ids and the error code. `submissionId` is the id from the form, `storedSubmissionId` the one in the database.
- **People and the worker write the same rows.** Every change locks the request row first (`lockRequest`), then reads what it decides on. `updatedAt` grows with every change, because the tenant's page compares it.
- **History and logs hold no tenant text.** Activity notes contain rule ids and enum values only. Unexpected database errors are replaced before they reach the exception filter, because their message can quote the row.

### AI triage

Gemini assesses every request for the manager. `AiClient` in `src/infrastructure/ai` makes one call per attempt. The worker in `modules/maintenance-request/worker` does the rest.

- **The queue is a table.** The submit writes the request and its `scheduled_tasks` row in one transaction. The worker runs inside the backend and starts when the server listens, so tests and scripts never run it. Several processes can run at once.
- **A claim is a short transaction** that raises `attempts` and sets `locked_until` to two minutes ahead. The AI call happens outside any transaction and ends after 45 seconds. A process that dies leaves the claim, and another one takes it over when the lock ends. An orderly stop releases it at once.
- **Tenants take turns.** First and quick attempts come before hourly ones. Then the request goes first whose tenant sent the fewest requests in the 24 hours before it.
- **The result is a second transaction.** It locks the request row and checks that `attempts`, the round and the status are still those of the claim. A late answer is dropped.
- **Nothing gets stuck.** Every request gets a result, or a `reviewReason` that the manager sees. Once a minute the worker adds a task to requests that have none. The retries depend on the failure:

  | Failure                         | Quick attempts          | Then                                                  |
  | ------------------------------- | ----------------------- | ----------------------------------------------------- |
  | Network, timeout, 408, 429, 5xx | 3, after 30 s and 2 min | `AI_UNAVAILABLE`, then hourly, 24 times               |
  | Other 4xx                       | 1                       | `AI_UNAVAILABLE`, then hourly, 24 times               |
  | No `GEMINI_API_KEY`             | 1, without a call       | `AI_NOT_CONFIGURED`, then hourly until there is a key |
  | Answer cannot be understood     | 3                       | `AI_INVALID_OUTPUT`, end                              |
  | Refused                         | 1                       | `AI_REFUSED`, end                                     |
  | Process died 3 times            | none                    | `AI_UNAVAILABLE`, then hourly, 24 times               |

- **An hourly attempt is silent** when it fails for the same reason: no activity and no new `updatedAt`. A later success replaces the reason and can still raise an emergency. A request that no longer waits for triage gets no attempt.
- **Wording never costs an emergency.** `parseTriageOutput` refuses an answer only when its category, urgency, confidence or hazards are missing or unknown, or when it has unknown fields. Texts and lists that are too long are cut, and unknown questions dropped.
- **A rule beats the AI.** `decideTriage` looks at the fired rules first, so an answer can raise a request to `EMERGENCY` but never lower one.
- **Retry and lock times use the database clock, in SQL**, because the clocks of the servers can differ.
- **Every database session runs in UTC.** `PrismaService` sets it, because Prisma's adapter reads and writes times as if it were so. Without it, times are hours off from `now()` when the PostgreSQL server uses another zone.
- **Data sent to Google** is the description, the ticked hazards and the answered questions, with storage switched off. A tenant can still type personal data into the description. Only managers see text written by the AI.
- **No server variable can redirect or print that data.** The address of Google is fixed in `AiClient`, and `ai.config.ts` removes `GOOGLE_GENAI_DEBUG`. Logs hold ids, the kind of failure and the HTTP status.

### Questions and decisions

- **The tenant answers every open question at once.** `answerClarifications` stores the answers, raises the round and adds the task of the new round in one transaction. There are at most two rounds of questions.
- **A danger in an answer comes first, in every state.** The rules read every answer, also one that cannot be stored, for example a text of more than 500 characters. If one fires, the request becomes an `EMERGENCY` at once, even when it is assessed again or the manager has decided. The valid answers to open questions are stored and the others stay unanswered. Without a danger, wrong answers are refused with field errors, and late ones are a `CONFLICT`.
- **The input is limited** to 3 answers of 2,000 characters each, as sent. More is refused before anything is read, because the rules need seconds for very long texts and would block the whole process.
- **A late danger starts no round.** The category and `reviewReason` stay: an open triage task goes on, and what a manager decided needs no second decision. From then on a rule stands behind the emergency, also when the AI or a manager raised it before.
- **The same answers can be sent again.** When they hold nothing new, the reply is the request as it is now, with its guidance.
- **A manager decides what is `reviewable`**: a request with a `reviewReason`, one that waits for answers, or an emergency that no rule raised. The decision closes the open triage task in the same transaction, so no running or later attempt changes it. The filter "needs review" lists the first two, so also requests that wait for a tenant's answers. An emergency without a `reviewReason` is not among them: it stands first in the whole list.
- **A decision names the version that the manager saw**, in `seenUpdatedAt`. When the request has another `updatedAt` by then, the decision is a `CONFLICT`, so nobody lowers an emergency they have not seen. The manager's own last decision sent again is no conflict and is stored once. Failed hourly attempts do not make a page outdated.
- **A manager can raise a request that is ready for dispatch** to an emergency, whoever decided before, and lower it again.
- **Nobody lowers an emergency of a rule.** A manager can only add its category while it has a `reviewReason`.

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
