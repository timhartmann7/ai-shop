# Запуск на сервере (слайс 5)

Магазин работает на **https://shop.example.com** — здесь и ниже заглушки: настоящие домен, IP, ключ и имена
общего Caddy в репозиторий не попадают (они в `.env` сервера и у владельца). Сервер Ubuntu 24.04, доступ — `root`
по SSH-ключу.

## Как устроено

- Приложение — Docker-образ `ai-shop:latest` (Next.js `output: "standalone"`, Node 22, запуск от пользователя
  `node`). Папка проекта на сервере — `/opt/ai-shop`, compose-проект `ai-shop`, контейнер `ai-shop-app-1`.
- База SQLite — в томе Docker `ai-shop_storage` (`/app/storage/orchard.db` в контейнере). Миграции применяются
  при первом обращении к базе; повторный старт ничего не меняет. Health check — `GET /api/health`.
- **HTTPS и домен — у общего Caddy сервера**, а не у своего. Порты 80/443 на сервере уже занимает контейнер
  `<контейнер-caddy>` (проект в `<папка-caddy>`), он же обслуживает другие сайты сервера. Поэтому:
  - приложение подключено к его сети `<сеть-caddy>` под именем `ai-shop`, наружу портов не открывает;
  - блок `shop.example.com` в `<папка-caddy>/Caddyfile` проксирует на `ai-shop:3000`, `www.shop.example.com`
    перенаправляет на `shop.example.com`, `http://` → `https://` и сертификат Let's Encrypt — сам Caddy;
  - копия Caddyfile до изменений — `<папка-caddy>/Caddyfile.bak-ai-shop-<дата>`.
    Это отступление от плана слайса (свой Caddy в compose): второй Caddy не смог бы занять 80/443.
- Прежний сервис на домене, `voice-stand` (systemd), остановлен и убран из автозапуска по решению владельца.
  Его база `voice-stand-db` (контейнер) не тронута.
- `.env` — только на сервере: `/opt/ai-shop/.env`, права 600. В образ не попадает (`.dockerignore`). Кроме ключей
  в нём `PROXY_NETWORK=<сеть-caddy>`: имя сети общего Caddy, к которой compose подключает приложение.

Снаружи открыты только 22 (SSH), 80 и 443; базы других проектов слушают только `127.0.0.1`.

## Команды

Все — на сервере из `/opt/ai-shop`:

```bash
docker compose ps                     # статус и health
docker compose logs -f --tail 100 app # логи приложения ([agent], [instagram], [stripe])
docker compose restart                # перезапуск
./scripts/backup-db.sh                # копия базы в backups/
```

Caddy (общий): логи — `docker logs -f <контейнер-caddy>`; после правки Caddyfile:

```bash
docker exec <контейнер-caddy> caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
docker exec <контейнер-caddy> caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
```

`reload` не обрывает другие сайты. `docker compose down` в `<папка-caddy>` не делать: он остановит все сайты
сервера, а сеть `<сеть-caddy>` пропадёт, и магазин не стартует до её возвращения.

## Обновление (новая версия кода)

На компьютере разработчика из папки проекта:

```bash
npm run check && npm run build
rsync -az --delete -e "ssh -i ~/.ssh/<ключ-сервера>" \
  --exclude .git --exclude node_modules --exclude .next --include .env.example --exclude '.env' --exclude '.env.*' \
  --exclude 'data/*.db*' --exclude screenshots --exclude backups --exclude coverage \
  ./ root@<IP-сервера>:/opt/ai-shop/
```

На сервере:

```bash
cd /opt/ai-shop
./scripts/backup-db.sh
docker tag ai-shop:latest ai-shop:previous   # для отката
docker compose build && docker compose up -d
docker compose ps                            # ждём (healthy)
```

База в томе и не меняется при пересборке. `--exclude '.env'` в rsync не даёт затереть ключи сервера; `--delete`
не трогает исключённые `.env` и `backups/`.

### Откат

```bash
cd /opt/ai-shop
docker tag ai-shop:previous ai-shop:latest && docker compose up -d --no-build
```

Если новая версия добавила миграцию базы, старая версия её не откатит: тогда восстановите базу из бэкапа,
сделанного перед обновлением.

## Бэкап и восстановление

`./scripts/backup-db.sh` делает консистентную копию работающей базы (`.backup` SQLite) в
`/opt/ai-shop/backups/orchard-ГГГГММДД-ЧЧММСС.db` и хранит последние 14. Чтобы делать её каждую ночь:

```bash
( crontab -l 2>/dev/null; echo '30 3 * * * /opt/ai-shop/scripts/backup-db.sh >/dev/null 2>&1' ) | crontab -
```

Восстановление:

```bash
cd /opt/ai-shop
docker compose stop app
docker compose cp backups/orchard-<дата>.db app:/app/storage/orchard.db
docker compose run --rm --user root --entrypoint sh app -c \
  'rm -f /app/storage/orchard.db-wal /app/storage/orchard.db-shm && chown node:node /app/storage/orchard.db'
docker compose start app
```

## Ключи и модель

- Ключи — в `/opt/ai-shop/.env` (`nano /opt/ai-shop/.env`), затем `docker compose up -d` (пересоздаёт контейнер с
  новым окружением; пересборка не нужна).
- Смена модели — одна строка в `src/agent/model.ts` и ключ в `.env`, затем обновление по разделу выше.
- `PUBLIC_BASE_URL=https://shop.example.com`: на него Stripe возвращает клиента и по нему Meta скачивает фото.

## Stripe на сервере

1. Stripe Dashboard (тестовый режим) → Developers → Webhooks → **Add endpoint**:
   `https://shop.example.com/api/stripe/webhook`, событие `checkout.session.completed` (и
   `checkout.session.async_payment_succeeded`).
2. Секрет `whsec_…` этого endpoint — в `STRIPE_WEBHOOK_SECRET` в `/opt/ai-shop/.env`, затем `docker compose up -d`.
3. Проверка: оплата тестовой картой `4242 4242 4242 4242` → в Dashboard событие доставлено с ответом 200.

Пока секрет не заменён, оплату всё равно подтверждают страница успеха и чат (они сами спрашивают Stripe), но
вебхук отвечает 400.

## Instagram на сервере

В App Dashboard → Instagram → API setup with Unified login → Configure webhooks:

- **Callback URL:** `https://shop.example.com/api/instagram/webhook`, **Verify token** — прежний
  (`INSTAGRAM_VERIFY_TOKEN` из `.env`), **Verify and save**. Поле `messages` остаётся подписанным.
- Redirect URL конфигурации: `https://shop.example.com/manager/instagram/callback`.
- App settings → Basic: Privacy Policy `https://shop.example.com/privacy`, Terms of Service `https://shop.example.com/terms`,
  User data deletion (instructions URL) `https://shop.example.com/data-deletion`, App domains `shop.example.com`.
