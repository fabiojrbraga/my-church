FROM node:20-alpine AS deps
WORKDIR /app

COPY package.json package-lock.json* turbo.json ./
COPY apps/public-site/package.json ./apps/public-site/

RUN npm ci --ignore-scripts

FROM node:20-alpine AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ARG VITE_ADMIN_LOGIN_URL=http://localhost:5173/entrar
ENV VITE_ADMIN_LOGIN_URL=$VITE_ADMIN_LOGIN_URL

RUN npm run build --workspace=apps/public-site

FROM nginx:alpine AS runner

ENV API_UPSTREAM=http://general_my-church-api:3333
ENV URL_BASE_SITE=""

COPY --from=builder /app/apps/public-site/dist /usr/share/nginx/html
COPY nginx/spa.conf.template /etc/nginx/templates/default.conf.template

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
