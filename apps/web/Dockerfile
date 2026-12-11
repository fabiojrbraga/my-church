# syntax=docker/dockerfile:1

# ──────────────────────────────────────────────
# Stage 1 — dependencies
# ──────────────────────────────────────────────
FROM node:20-alpine AS deps
WORKDIR /app

COPY package.json package-lock.json* ./
COPY apps/web/package.json ./apps/web/
COPY packages/shared/package.json ./packages/shared/

RUN --mount=type=cache,target=/root/.npm \
    npm ci --ignore-scripts --prefer-offline --no-audit --no-fund

# ──────────────────────────────────────────────
# Stage 2 — build
# ──────────────────────────────────────────────
FROM deps AS builder

# Compila packages/shared (cache hit se apenas apps/web mudar)
COPY packages/shared ./packages/shared
RUN npm run build --workspace=packages/shared

# Copia apenas apps/web (mudanças na API ou public-site não invalidam este build)
COPY apps/web ./apps/web

ARG URL_BASE_SITE=""
ARG VITE_PUBLIC_SITE_URL=""
ENV URL_BASE_SITE=$URL_BASE_SITE
ENV VITE_PUBLIC_SITE_URL=$VITE_PUBLIC_SITE_URL

RUN npm run build --workspace=apps/web

# ──────────────────────────────────────────────
# Stage 3 — nginx
# ──────────────────────────────────────────────
FROM nginx:alpine AS runner

ENV API_UPSTREAM=http://general_my-church-api:3333
ENV URL_BASE_SITE=""

COPY nginx/spa.conf.template /etc/nginx/templates/default.conf.template
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
