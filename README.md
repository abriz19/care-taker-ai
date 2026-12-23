# care-taker-ai

One NestJS backend, one Next.js web app and one Expo mobile app.

## Requirements

- Node 22 or later (`nvm use`) with Corepack enabled
- PostgreSQL 17: through Docker, or your own server
- For mobile: Expo Go on a phone, or Xcode or Android Studio for a simulator

## First run

```bash
yarn install
yarn setup                 # creates each app's .env from its example
yarn db:up                 # Postgres on localhost:5434, needs Docker
yarn prisma:generate
yarn prisma:migrate:deploy
```

Without Docker, create two databases on your own server and set `DATABASE_URL` and `DATABASE_URL_TEST` in `apps/backend/.env`.

Then start each app in its own terminal:

```bash
yarn backend:dev           # http://localhost:8080/graphql
yarn web:dev               # http://localhost:3000
yarn mobile:dev            # http://localhost:8081, press i, a or w
```

The web page and the mobile screen should both show status `OK` and database `UP`.

On a physical phone `localhost` is the phone itself. Set `EXPO_PUBLIC_API_URL` in `apps/mobile/.env` to your computer's LAN address. The Android emulator uses `http://10.0.2.2:8080/graphql`.

## Commands

| Command                                     | What it does                                                         |
| ------------------------------------------- | -------------------------------------------------------------------- |
| `yarn check`                                | Format check, typecheck, lint, unit tests, builds, Prisma validation |
| `yarn test`                                 | Unit tests                                                           |
| `yarn test:integration`                     | Backend against the real `DATABASE_URL_TEST` database                |
| `yarn typecheck`, `yarn lint`, `yarn build` | One check across every workspace                                     |
| `yarn lint:fix`, `yarn format:fix`          | Fix what can be fixed automatically                                  |
| `yarn codegen`                              | Rewrite `schema.gql` and the generated GraphQL types                 |
| `yarn prisma:migrate:dev --name <change>`   | Create and apply a migration locally                                 |
| `yarn prisma:migrate:deploy`                | Apply committed migrations                                           |
| `yarn db:up`, `yarn db:down`                | Start and stop the local database                                    |

## Environment

- `apps/backend/.env`: `DATABASE_URL` (required), `DATABASE_URL_TEST`, `PORT`, `CORS_ALLOWED_ORIGINS`, `FIREBASE_PROJECT_ID`.
- `apps/web/.env`: `NEXT_PUBLIC_API_URL` (required).
- `apps/mobile/.env`: `EXPO_PUBLIC_API_URL` (required).

`.env` files are never committed. `NEXT_PUBLIC_` and `EXPO_PUBLIC_` values are visible to users, so they must not hold secrets.

## Documentation

- [Architecture](docs/architecture.md)
- [Authentication](docs/authentication.md)
- [Deployment](docs/deployment.md)
- [CLAUDE.md](CLAUDE.md): conventions, and how to add a feature to each app
