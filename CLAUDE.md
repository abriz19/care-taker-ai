# care-taker-ai

Yarn 4 + Turborepo monorepo with exactly three applications. Do not add another deployable app, backend service or database.

- `apps/backend`: NestJS 11, code-first GraphQL (Apollo), CQRS, Prisma 7, PostgreSQL.
- `apps/web`: Next.js 16, React 19, TanStack Query, Tailwind 3.
- `apps/mobile`: Expo 57, Expo Router, TanStack Query.
- `packages/types`: GraphQL operations and the types generated from `apps/backend/schema.gql`.
- `packages/shared`: code web and mobile both run (API client, API errors).
- `packages/config`: ESLint and Prettier presets. TypeScript base: `tsconfig.base.json`.

Rules in `.claude/rules/` load when you touch matching files. Design and reasons: `docs/architecture.md`. Sign-in: `docs/authentication.md`.

## Commands

- Everything CI checks except integration tests: `yarn check`.
- One workspace: `yarn workspace <backend|web|mobile|@abriz/shared> <typecheck|lint|test>`.
- Integration tests: `yarn test:integration` (needs `DATABASE_URL_TEST`; it migrates that database).
- After changing a resolver, GraphQL model or `.graphql` file: `yarn codegen`, and commit the result.
- After changing `apps/backend/prisma/models`: `yarn prisma:migrate:dev --name <change>`.

## Boundaries

- Web and mobile reach the backend only through GraphQL. They never import from `apps/backend` or `@prisma/client`.
- Business rules live in the backend. `packages/shared` holds client plumbing, not domain logic.
- Backend imports go `modules → shared → infrastructure`, and features never import each other. ESLint enforces this.
- `packages/*` are consumed as TypeScript source: no build step, and nothing Node-only or DOM-only in `packages/shared`.
- Every operation needs a valid token unless marked `@Public()`.

## Add a backend module

1. Create `src/modules/<feature>/`, laid out like `modules/user`: `commands`, `queries`, `graphql`, `<feature>.module.ts`.
2. Add the module to `MODULES` and its resolvers to `RESOLVERS` in `src/modules/index.ts`.
3. Add models in `prisma/models/<feature>.prisma`, then a migration.
4. Code two features need moves to `src/shared/<entity>/`.
5. Run `yarn codegen`.

## Add a web feature

1. Put the operation in `packages/types/src/operations/<feature>.graphql` and run `yarn codegen`.
2. Create `src/components/modules/<feature>/` with a `use-<feature>.ts` hook that calls `apiClient`, and its components.
3. Add the route under `src/app/`. Generic components go in `src/components/ui/`.

## Add a mobile feature

1. Reuse or add the operation in `packages/types`, as above.
2. Create `src/features/<feature>/` with the hook and components.
3. Add the screen under `src/app/`. Only routes belong in that folder.
4. Install native packages with `npx expo install <package>` from `apps/mobile`, so versions match the SDK.

## Shared packages

Add code to a package only when both web and mobile use it. Create a new package only when existing ones cannot hold it. Name it `@abriz/<name>` and export `./src/index.ts`.

## Always

- Never commit or push unless asked. Never edit a committed migration or anything in `packages/types/src/generated`.
- Ask before adding a dependency or changing auth, CI or infrastructure.
- Report the checks you ran and their real results; a check that was not run is reported as not run.
