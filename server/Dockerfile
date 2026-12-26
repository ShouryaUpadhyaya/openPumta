FROM node:22-slim AS base

WORKDIR /app

RUN apt-get update -y && \
    apt-get install -y --no-install-recommends openssl && \
    rm -rf /var/lib/apt/lists/*

RUN npm install -g pnpm@10.19.0 --fetch-retries=5 --fetch-timeout=60000

FROM base AS builder

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json ./server/package.json

RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    NODE_OPTIONS=--no-network-family-autoselection \
    pnpm --filter server... install --frozen-lockfile --fetch-retries=5 --fetch-timeout=60000

COPY server ./server

WORKDIR /app/server
RUN pnpm prisma generate && pnpm build

FROM base AS runner

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json ./server/package.json

RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    NODE_OPTIONS=--no-network-family-autoselection \
    pnpm --filter server... install --prod --frozen-lockfile --ignore-scripts --fetch-retries=5 --fetch-timeout=60000

COPY --from=builder /app/server/dist ./server/dist

WORKDIR /app/server

EXPOSE 4000

CMD ["node", "dist/src/index.js"]
