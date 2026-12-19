# Сборка Next.js в режиме standalone (слайс 5). Ключей в образе нет: .env исключён в .dockerignore.

FROM node:22-bookworm-slim AS deps
WORKDIR /app
# Инструменты на случай, если для better-sqlite3 нет готовой сборки под платформу.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
# prepare ставит git-хуки (lefthook) — в образе git нет и хуки не нужны.
RUN npm pkg delete scripts.prepare && npm ci --no-audit --no-fund

FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    DATABASE_PATH=/app/storage/orchard.db
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
# Файлы, которые приложение читает во время работы: знания агента, каталог и миграции базы.
COPY --from=build --chown=node:node /app/data ./data
COPY --from=build --chown=node:node /app/src/agent/instructions.md ./src/agent/instructions.md
COPY --from=build --chown=node:node /app/src/db/migrations ./src/db/migrations
# Папка базы SQLite; на сервере на неё смонтирован том.
RUN mkdir -p /app/storage && chown node:node /app/storage
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
