---
paths:
  - "**/*.spec.ts"
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "apps/backend/test/**"
---

# Testing rules

- Backend unit tests: `*.spec.ts` next to the code, Jest, Prisma mocked.
- Backend integration tests: `test/*.integration-spec.ts`, real Postgres. Use them for guards, the exception filter, wiring and SQL. Delete the rows you create.
- Web, mobile and packages: `*.test.ts(x)`, Vitest. Mobile tests cover plain TypeScript only, not React Native components.
- Test behaviour and failure cases, one per test. No snapshots, no `.only`.
