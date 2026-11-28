FROM node:22-slim AS base
RUN apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app

# Prune the monorepo down to one app and its deps
FROM base AS pruner
ARG APP
COPY . .
RUN pnpm dlx turbo@2 prune ${APP} --docker

FROM base AS builder
ARG APP
COPY --from=pruner /app/out/json/ .
RUN pnpm install --frozen-lockfile
COPY --from=pruner /app/out/full/ .
# Next.js inlines NEXT_PUBLIC_* into the client bundle at build time, so it must be set here, not at runtime
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
RUN pnpm turbo build --filter=${APP}...
ENV APP=${APP}
CMD pnpm --filter ${APP} start
