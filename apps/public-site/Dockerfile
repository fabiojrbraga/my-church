# syntax=docker/dockerfile:1

# ──────────────────────────────────────────────
# Stage 1 — dependencies
# ──────────────────────────────────────────────
FROM node:20-alpine AS deps
WORKDIR /app

COPY package.json package-lock.json* ./
COPY apps/public-site/package.json ./apps/public-site/

RUN --mount=type=cache,target=/root/.npm \
    npm ci --ignore-scripts --prefer-offline --no-audit --no-fund

# ──────────────────────────────────────────────
# Stage 2 — build
# ──────────────────────────────────────────────
FROM deps AS builder

# Copia apenas apps/public-site (mudanças na API ou web não invalidam este build)
COPY apps/public-site ./apps/public-site

ARG VITE_ADMIN_LOGIN_URL=http://localhost:5173/entrar
ENV VITE_ADMIN_LOGIN_URL=$VITE_ADMIN_LOGIN_URL

RUN npm run build --workspace=apps/public-site

# ──────────────────────────────────────────────
# Stage 3 — nginx
# ──────────────────────────────────────────────
FROM nginx:alpine AS runner

ENV API_UPSTREAM=http://general_my-church-api:3333
ENV URL_BASE_SITE=""

COPY nginx/spa.conf.template /etc/nginx/templates/default.conf.template
COPY --from=builder /app/apps/public-site/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
