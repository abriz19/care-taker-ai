# Build from the repository root:
#   docker build -f infrastructure/docker/backend.Dockerfile .
FROM node:22-slim AS base
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /repo

# Keeps only the backend and the workspaces it needs.
FROM base AS pruner
COPY . .
RUN npx --yes turbo@2 prune backend --docker

FROM base AS builder
COPY --from=pruner /repo/out/json/ ./
COPY .yarnrc.yml ./
COPY .yarn/releases ./.yarn/releases
RUN node .yarn/releases/yarn-4.5.0.cjs install
COPY --from=pruner /repo/out/full/ ./
COPY tsconfig.base.json ./
RUN node .yarn/releases/yarn-4.5.0.cjs prisma:generate \
  && node .yarn/releases/yarn-4.5.0.cjs backend:build \
  && node .yarn/releases/yarn-4.5.0.cjs workspaces focus backend --production \
  && node .yarn/releases/yarn-4.5.0.cjs prisma:generate

FROM base
ENV NODE_ENV=production PORT=8080
COPY --from=builder /repo/node_modules ./node_modules
COPY --from=builder /repo/apps/backend ./apps/backend
WORKDIR /repo/apps/backend
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=6s --start-period=15s \
  CMD ["node", "-e", "fetch('http://localhost:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/main"]
