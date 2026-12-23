---
paths:
  - "apps/backend/**"
---

# Backend rules

- **CQRS**: feature modules use commands and queries. Resolvers only translate input and call the bus. A handler never dispatches another command or query; shared logic goes in an injected service. Skip CQRS for operational endpoints such as `modules/health`.
- Commands and queries take `user: AuthUser` first, then the payload. They never reference GraphQL types.
- **Errors**: throw Nest HTTP exceptions with the message at the throw site. Wrap writes in `safeQuery` so constraint errors become 404 or 409. `AllExceptionsFilter` is the only place that shapes responses.
- **GraphQL**: `@ObjectType("Name")` classes are the public contract. Do not expose database-only columns.
- **Transactions**: related writes go in one `prismaService.$transaction(async (tx) => …)`. No HTTP calls inside it.
- **Config**: read it through `ConfigService<Configuration, true>`. Only `src/config` reads `process.env`. A new variable needs a validator there and a line in `.env.example`.
- **Logs**: use Nest's `Logger` with an object. Never log tokens, personal data or query strings.
