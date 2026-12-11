# syntax=docker/dockerfile:1

# ──────────────────────────────────────────────
# Stage 1 — dependencies
# ──────────────────────────────────────────────
FROM node:20-alpine AS deps
WORKDIR /app

COPY package.json package-lock.json* ./
COPY apps/api/package.json ./apps/api/
COPY packages/database/package.json ./packages/database/
COPY packages/shared/package.json ./packages/shared/

RUN --mount=type=cache,target=/root/.npm \
    npm ci --ignore-scripts --prefer-offline --no-audit --no-fund

# ──────────────────────────────────────────────
# Stage 2 — Prisma Client (só invalida se schema.prisma ou deps mudarem)
# ──────────────────────────────────────────────
FROM deps AS prisma

COPY packages/database/prisma/schema.prisma ./packages/database/prisma/schema.prisma
RUN ./node_modules/.bin/prisma generate --schema=packages/database/prisma/schema.prisma

# ──────────────────────────────────────────────
# Stage 3 — build em camadas isoladas por workspace
# ──────────────────────────────────────────────
FROM prisma AS builder

COPY tsconfig.base.json ./

# Compila packages/shared (cache hit se apenas apps/api mudar)
COPY packages/shared ./packages/shared
RUN npm run build --workspace=packages/shared

# Compila packages/database (cache hit se apenas apps/api mudar)
COPY packages/database ./packages/database
RUN npm run build --workspace=packages/database

# Compila apps/api (única etapa refeita em mudanças comuns da API)
COPY apps/api ./apps/api
RUN npm run build --workspace=apps/api

# ──────────────────────────────────────────────
# Stage 4 — runner (sem chown -R sobre node_modules)
# ──────────────────────────────────────────────
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 appuser && \
    mkdir -p /app/uploads && \
    chown appuser:nodejs /app/uploads

# Reaproveita node_modules + Prisma Client do stage `prisma` (100% cache hit em mudanças de código)
COPY --from=prisma /app/node_modules ./node_modules
COPY packages/database/prisma ./prisma
COPY --chmod=755 apps/api/entrypoint.sh ./entrypoint.sh
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/database/package.json ./packages/database/package.json
COPY --from=builder /app/packages/database/dist ./packages/database/dist
COPY --from=builder /app/apps/api/package.json ./package.json
COPY --from=builder /app/apps/api/dist ./dist

USER appuser

EXPOSE 3333

CMD ["./entrypoint.sh"]
