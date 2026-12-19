#!/usr/bin/env bash
# Консистентная копия базы SQLite из работающего контейнера (команда .backup через better-sqlite3), без остановки.
# Запуск на сервере из папки проекта: ./scripts/backup-db.sh  → backups/orchard-YYYYmmdd-HHMMSS.db
# Хранятся последние 14 копий. Восстановление — docs/deploy.md.
set -euo pipefail
umask 077  # в копиях базы — переписка клиентов
cd "$(dirname "$0")/.."
mkdir -p backups
stamp=$(date +%Y%m%d-%H%M%S)
docker compose exec -T app node -e '
  const Database = require("better-sqlite3");
  const db = new Database(process.env.DATABASE_PATH, { readonly: true });
  db.backup("/app/storage/backup.tmp").then(() => { db.close(); });
'
docker compose cp app:/app/storage/backup.tmp "backups/orchard-$stamp.db"
docker compose exec -T app rm -f /app/storage/backup.tmp
ls -1t backups/orchard-*.db | tail -n +15 | xargs -r rm -f
echo "backups/orchard-$stamp.db"
