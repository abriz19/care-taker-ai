---
paths:
  - "**/*.ts"
  - "**/*.tsx"
---

# TypeScript rules

- No `any`, no `!` assertions and no `@ts-ignore`. Narrow instead.
- Use `import type` for type-only imports, except classes Nest injects: decorator metadata needs the value.
- Use the app's alias: `@config`, `@infrastructure/*`, `@shared/*` (backend), `~/` (web), `@/` (mobile).
- In web and mobile, read `env` from the app's `env.ts`, never `process.env`.
- Comments explain a non-obvious why. Keep diffs minimal and match neighbouring files.
- Next.js 16 and Expo 57 may be newer than your training data. Read `node_modules/next/dist/docs/` or `https://docs.expo.dev/versions/v57.0.0/` before using an unfamiliar API.
