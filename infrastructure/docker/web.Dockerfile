# Build from the repository root. NEXT_PUBLIC_* values are fixed at build time:
#   docker build -f infrastructure/docker/web.Dockerfile \
#     --build-arg NEXT_PUBLIC_API_URL=https://api.example.com/graphql .
FROM node:22-slim AS base
WORKDIR /repo

FROM base AS pruner
COPY . .
RUN npx --yes turbo@2 prune web --docker

FROM base AS builder
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1
COPY --from=pruner /repo/out/json/ ./
COPY .yarnrc.yml ./
COPY .yarn/releases ./.yarn/releases
RUN node .yarn/releases/yarn-4.5.0.cjs install
COPY --from=pruner /repo/out/full/ ./
COPY tsconfig.base.json ./
RUN node .yarn/releases/yarn-4.5.0.cjs web:build

FROM base
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=builder /repo/apps/web/.next/standalone ./
COPY --from=builder /repo/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
