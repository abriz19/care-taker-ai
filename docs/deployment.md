# Deployment

No hosting provider is chosen yet. Each app produces a standard artifact.

## Backend

Image: `infrastructure/docker/backend.Dockerfile`. Run `npx prisma migrate deploy` with the same image before starting the new version. Health check: `GET /api/health` answers 200, or 503 when the database is down.

Required: `DATABASE_URL`. Set for real use: `CORS_ALLOWED_ORIGINS`, `FIREBASE_PROJECT_ID`. The image sets `NODE_ENV=production`, which switches to JSON logs and disables introspection.

## Web

Image: `infrastructure/docker/web.Dockerfile`. `NEXT_PUBLIC_API_URL` is a build argument and is fixed in the bundle, so build one image per environment.

## Mobile

Builds use EAS, with profiles in `apps/mobile/eas.json`. Run `npx eas-cli init` once, set `EXPO_PUBLIC_API_URL` in each EAS environment, then `npx eas-cli build --profile preview`.

Confirm `com.abriz.caretakerai` in `app.json` before the first store upload: it cannot be changed afterwards. Add an app icon and splash screen too.
