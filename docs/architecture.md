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
- `src/infrastructure/<concern>`: AI, auth, errors, GraphQL, logging, mail, Prisma, storage, validation. No business logic.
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
- **A claim is a short transaction** that raises `attempts` and sets `locked_until` to two minutes ahead. The photo downloads, at most 15 seconds, and the AI call, at most 45 seconds, happen outside any transaction. A process that dies leaves the claim, and another one takes it over when the lock ends. An orderly stop releases it at once.
- **Tenants take turns.** First and quick attempts come before hourly ones. Then the request goes first whose tenant sent the fewest requests in the 24 hours before it.
- **The result is a second transaction.** It locks the request row and checks that `attempts`, the round and the status are still those of the claim. A late answer is dropped.
- **Nothing gets stuck.** Every request gets a result, or a `reviewReason` that the manager sees. Once a minute the worker adds a task to requests that have none. The retries depend on the failure:

  | Failure                         | Quick attempts          | Then                                                  |
  | ------------------------------- | ----------------------- | ----------------------------------------------------- |
  | Network, timeout, 408, 429, 5xx | 3, after 30 s and 2 min | `AI_UNAVAILABLE`, then hourly, 24 times               |
  | A photo cannot be read          | 3, without a call       | `AI_UNAVAILABLE`, then hourly, 24 times               |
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
- **Data sent to Google** is the description, the ticked hazards, the answered questions and the photos, with storage switched off. A tenant can still type personal data into the description, or photograph it. Only managers see text written by the AI.
- **No server variable can redirect or print that data.** The address of Google is fixed in `AiClient`, and `ai.config.ts` removes `GOOGLE_GENAI_DEBUG`. Logs hold ids, the kind of failure and the HTTP status.

### Photos

A request can have up to three photos, as JPEG of at most 4 MB. They lie in a private Cloud Storage bucket (`ObjectStorage` in `src/infrastructure/storage`), and the database holds their place, size and position. `RequestPhotosService` has all the steps, and none runs inside a transaction.

- **The browser makes the JPEG**, at most 2048 pixels on the longer side and without metadata, so without the place where it was taken. The backend keeps the bytes as they were uploaded: whoever bypasses the form can store a larger picture, or one with a place in it.
- **The browser uploads straight to the bucket.** `createPhotoUpload` signs a link that takes one JPEG for 10 minutes, under `uploads/<user id>/`. That id comes from the token, so nobody can submit another person's upload. The bucket deletes `uploads/` after a day.
- **The submit copies first and checks the copy.** The browser can still replace its upload, but it can never write to `photos/`. Size and first bytes are read from the copy.
- **Nothing but the bytes comes from the upload.** Whoever bypasses the form can send more headers with the PUT, such as a file name. The copy names all its metadata itself, and a copy that Google does not finish in one request counts as failed. Read links also fix the type and that the photo is shown, not saved. To confirm on the real bucket, because the tests only see what is sent: PUT a photo with an additional `Content-Disposition`, `Content-Encoding` and `x-goog-meta-` header, submit it, and look at the metadata of the kept photo and at the headers its link returns.
- **A request that can wait has all its photos or is refused.** Each photo that is missing, too large or no JPEG has an error of its own at `photoUploadIds.<index>`, counted from 0 as sent. When the storage does not answer within 15 seconds, the tenant is told that the request can go without photos.
- **An emergency is never refused for a photo.** The photos that work are kept, and each of the others leaves a `PHOTO_SKIPPED` entry for the manager. Copies get 2.5 seconds and links 2, so the storage holds up the guidance for less than 5 seconds.
- **A repeated submit is answered before any copy.** The upload ids are part of what makes it a repeat. Copies of a submit that fails later, or that loses against its twin, stay in the bucket without a request.
- **Links are signed when somebody asks for `photos` of one request**, after the check that they may read it, and work for 10 minutes. Lists have no links. Without the storage `url` is null and the page still works.
- **The AI assesses a request with all its photos or not at all.** The worker loads them before the call. A photo that cannot be read counts as a failed attempt, so the manager learns of it instead of getting an assessment without it.
- **When the storage is down or `STORAGE_BUCKET` is empty**, requests without photos work as always, because they never touch it. Logs hold the request id and the kind of failure, never a place or a link.

### Questions and decisions

- **The tenant answers every open question at once.** `answerClarifications` stores the answers, raises the round and adds the task of the new round in one transaction. There are at most two rounds of questions.
- **A danger in an answer comes first, in every state.** The rules read every answer, also one that cannot be stored, for example a text of more than 500 characters. If one fires, the request becomes an `EMERGENCY` at once, even when it is assessed again or the manager has decided. The valid answers to open questions are stored and the others stay unanswered. Without a danger, wrong answers are refused with field errors, and late ones are a `CONFLICT`.
- **The input is limited** to 3 answers of 2,000 characters each, as sent. More is refused before anything is read, because the rules need seconds for very long texts and would block the whole process.
- **A late danger starts no round.** The category and `reviewReason` stay: an open triage task goes on, and what a manager decided needs no second decision. From then on a rule stands behind the emergency, also when the AI or a manager raised it before.
- **The same answers can be sent again.** When they hold nothing new, the reply is the request as it is now, with its guidance.
- **A manager decides what is `reviewable`**: a request with a `reviewReason`, one that waits for answers, or an emergency that no rule raised. The decision closes the open triage task, not an open email, in the same transaction, so no running or later attempt changes it. The filter "needs review" lists the first two, so also requests that wait for a tenant's answers. An emergency without a `reviewReason` is not among them: it stands first in the whole list.
- **A decision names the version that the manager saw**, in `seenUpdatedAt`. When the request has another `updatedAt` by then, the decision is a `CONFLICT`, so nobody lowers an emergency they have not seen. The manager's own last decision sent again is no conflict and is stored once. Failed hourly attempts do not make a page outdated.
- **A manager can raise a request that is ready for dispatch** to an emergency, whoever decided before, and lower it again.
- **Nobody lowers an emergency of a rule.** A manager can only add its category while it has a `reviewReason`.

### Emails about emergencies

The manager of the property gets an email each time a request becomes an `EMERGENCY` through a rule, an answer or the AI, not when a manager raises it. `MailClient` in `src/infrastructure/mail` sends one email per attempt over SMTP, and `EmergencyEmailWorker`, next to the triage worker, does the rest.

- **Set-up:** `MAIL_HOST`, `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM` and `WEB_URL` in `apps/backend/.env`, and `MAIL_PORT` unless it is 465. For Gmail: `smtp.gmail.com`, a mailbox with 2-step verification and an app password. If one is missing, everything else works, and the history says that email is not set up. The start of the backend logs an error with the names of the missing settings, or a warning when there are none at all. Use `https` for `WEB_URL` in production; the backend does not check it.
- **Release:** apply the migration first, and stop the old backends before the new one starts. An old one raises emergencies without an email, and cannot read the new history entries. After a rollback, the old backend cannot read requests with such entries until their activity rows `EMERGENCY_EMAIL_SENT` and `EMERGENCY_EMAIL_FAILED` are deleted.
- **No emergency without its email task.** The transaction that changes the status also adds the `NOTIFY_EMERGENCY` task. Its key holds the id of the activity that raised the emergency, so a request that was lowered and raised again gets a new email. Emergencies from before this feature get none.
- **It has a worker of its own**, so a slow AI answer holds up no email and a slow mail server no assessment. It looks every 2 seconds and sends outside any transaction, for at most 30 seconds. Each process sends three at a time, so one slow send does not hold up the next.
- **Tenants take turns.** Hourly attempts come last. Before that, the email goes first whose tenant raised the fewest emergencies in the 24 hours before it, then the one with fewer attempts.
- **At most 10 emails go out per tenant account and home in 24 hours**, so that one tenant cannot use up what the mailbox may send in a day. From the 10th on, or a little earlier when several are sent at once, the email says that further emergencies from this tenant and home are only in the app for now. The next emergency sends no email, also not later, and its history says why (`LIMIT_REACHED`). It still stands at the top of the manager's list, and the tenant notices nothing. Only emails that went out count, so failed and held-back ones keep nobody silent for longer. Other homes, tenants and managers are not affected. Sends at the same moment can go a few over the limit. Many invited accounts together could still use up the mailbox's daily limit.
- **When it fails**, it is tried again after 30 seconds, 2 minutes and 10 minutes, then hourly until a day after the emergency. Without the settings or an address in the manager's account, it is hourly from the start. The end leaves an error in the log.
- **It stops** when the request is no longer the emergency the task is about: a manager lowered it, or lowered it and raised it again.
- **Twice rather than never.** An email can go out again in three cases:
  - The process dies, or is stopped, after the send and before that is stored. Its claim ends after a minute. An orderly stop waits up to 5 seconds for running sends, and keeps their claims after that.
  - The mail server takes the email but confirms it after more than 30 seconds. That counts as a failure.
  - The database is away for longer than the claim. The worker repeats only the storing, every 2 seconds, renews its claim meanwhile, and claims nothing new while it cannot. A call without an answer counts as failed after 10 seconds. But another process can be faster when the database is back.
- **The history shows** `EMERGENCY_EMAIL_SENT`, or `EMERGENCY_EMAIL_FAILED` with the reason, only when the reason is another one than before. These entries leave the request's `updatedAt` alone, so an email is never a conflict for the manager who decides.
- **Nothing from the tenant or the AI's texts is in it**: only the danger, property, home, time and a link that needs a sign-in. The input type of `emergencyEmail` has no field for more. Logs hold ids, the kind of failure and the SMTP code, never an address or the server's text.
- **Never without TLS.** Port 465 uses it from the start, and on any other port the server has to offer STARTTLS. Certificates are always checked. Only a server on the same machine may do without, for tests.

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
