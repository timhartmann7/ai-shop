# Архитектура

Факты о внешних API сверены с официальной документацией 2026-12-17. Перед кодом сверяйтесь снова: API меняются.

## Стек

| Что              | Чем                                                                                                       | Примечание                                                          |
| ---------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Рантайм          | Node.js 22+                                                                                               | AI SDK 7 требует Node 22+ и поставляется только как ESM             |
| Веб              | Next.js 16.5 (App Router), React 19.3, TypeScript strict                                                  | уже в проекте; документация версии — `node_modules/next/dist/docs/` |
| Валидация        | zod 4                                                                                                     | уже в проекте                                                       |
| ИИ               | Vercel AI SDK 7: `ai`, `@ai-sdk/react`, `@ai-sdk/google`, `@ai-sdk/anthropic`                             |                                                                     |
| Модель           | сначала Gemini Flash (`gemini-3.8-flash`, бесплатный ключ), потом Claude Sonnet 5.5 (`claude-sonnet-5-5`) | меняется одной строкой                                              |
| База             | SQLite через `better-sqlite3`                                                                             | файл `data/orchard.db` (в `.gitignore`), миграции SQL-файлами       |
| Оплата           | Stripe Checkout, тестовый режим, пакет `stripe`                                                           | локально вебхук через Stripe CLI                                    |
| Instagram        | Instagram API with Unified Login (Meta Graph API)                                                         | вебхук с подписью, Send API                                         |
| Тесты и качество | Vitest, ESLint, Prettier, Knip, commitlint, lefthook                                                      | см. [quality.md](quality.md)                                        |
| Сервер           | Docker + Docker Compose, Caddy для HTTPS                                                                  | только в слайсе 5                                                   |

## Модули

Существующее не трогаем без нужды: `src/domain`, `src/catalog`, `src/components`, `src/app`. Новое:

```
src/
  db/                    подключение к SQLite, миграции (db/migrations/*.sql), запуск миграций при старте
  agent/
    model.ts             ОДНА строка выбора модели (см. «Модель и кэш»)
    instructions.md      роль, правила, запреты (по agent.md)
    knowledge.ts         сборка блока знаний (по knowledge.md), детерминированная
    tools/               инструменты агента, по файлу на инструмент
    run-agent.ts         ход агента, не зависящий от канала: история → streamText → результат
  conversations/         разговоры и сообщения: репозиторий SQLite, статусы active/handoff
  cart/
    pricing.ts           ЧИСТАЯ функция расчёта корзины: позиции, акции, доставка, итог в центах
    cart-repository.ts   корзина разговора в SQLite
  checkout/              Stripe: создание Checkout Session, fulfillCheckout(sessionId)
  channels/
    web/                 cookie посетителя, виджет чата, панель корзины
    instagram/           проверка подписи, разбор вебхука, отправка сообщений, обрезка до 1000 байт
  app/
    api/chat/route.ts               чат сайта (стрим)
    api/cart/route.ts               корзина текущего посетителя для панели
    api/stripe/webhook/route.ts     вебхук Stripe
    api/instagram/webhook/route.ts  вебхук Instagram (GET — проверка, POST — сообщения)
    checkout/success/page.tsx       страница успеха, сама проверяет оплату
    manager/                        список передач менеджеру (пароль из .env)
```

Правила зависимостей:

- `domain` ни от чего не зависит. `cart/pricing.ts` зависит только от `domain` и `catalog` — его легко тестировать.
- `agent` не знает о каналах. Каналы вызывают `run-agent` и сами превращают результат в свой формат.
- Цены и наличие читаются только через `catalog`. Никто не читает `catalog.json` напрямую.
- Ключи читаются в одном модуле конфигурации (`src/config/env.ts`) с проверкой zod; код, которому ключ не нужен,
  не падает без него (чтобы `npm run check` работал без `.env`).

## Данные (SQLite)

Схема-ориентир; точные столбцы фиксирует слайс, который создаёт таблицу.

| Таблица            | Слайс | Ключевые поля                                                                                                                                                      |
| ------------------ | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `conversations`    | 2     | `id`, `channel` (`web`/`instagram`), `external_id` (cookie или IGSID, уникален в канале), `status` (`active`/`handoff`), `handoff_reason`, `handoff_summary`, даты |
| `messages`         | 2     | `id`, `conversation_id`, `role` (`user`/`assistant`/`manager`), содержимое (JSON частей сообщения UI), `created_at`                                                |
| `cart_items`       | 3     | `conversation_id`, `sku`, `color_id`, `quantity`; уникальны `(conversation_id, sku, color_id)`                                                                     |
| `carts`            | 3     | `conversation_id`, `delivery_method`, `promo_code`                                                                                                                 |
| `orders`           | 3     | `id`, `conversation_id`, `stripe_session_id` (уникален), снимок позиций и расчёта (JSON), `amount_cents`, `status` (`pending`/`paid`), `paid_at`                   |
| `stripe_events`    | 3     | `event_id` (первичный ключ) — уже обработанные события                                                                                                             |
| `instagram_events` | 4     | `message_mid` (первичный ключ) — уже обработанные входящие сообщения                                                                                               |

Файл базы — `DATABASE_PATH` (по умолчанию `data/orchard.db`). Тесты используют базу в памяти.

## Модель и кэш

### Одна строка

```ts
// src/agent/model.ts
export const model = google("gemini-3.8-flash");
// export const model = anthropic("claude-sonnet-5-5");
```

Смена модели — правка этой строки и ключа в `.env`. Остальной код от провайдера не зависит: опции кэша
задаются для обоих провайдеров сразу (провайдер игнорирует чужие `providerOptions`).

Не путать: у прямого провайдера id `claude-sonnet-5-5` (через дефис). Строка вида `anthropic/claude-sonnet-5.5`
относится к Vercel AI Gateway, ему нужен свой ключ; в проекте Gateway не используется.

### Как устроен запрос

```
system: блок знаний (неизменный, кэшируется)       ← точка кэша, TTL 1 час
system: динамика — текущие дата и время магазина, канал, статус корзины (короткое, не кэшируется)
messages: последние 20 сообщений разговора
tools: инструменты агента (набор и порядок фиксированы)
```

- `streamText` с `stopWhen: isStepCount(5)` (в AI SDK 7 функция называется `isStepCount`, в 6 — `stepCountIs`).
- Ответ сайта: `createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) })`;
  `result.toUIMessageStreamResponse()` в 7 устарел.
- Клиент: `useChat` из `@ai-sdk/react`.

### Кэш по провайдерам

|                       | Claude Sonnet 5.5                                                                                                                 | Gemini Flash (бесплатный ключ)                                            |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Как включается        | явно: на системном сообщении с блоком знаний `providerOptions: { anthropic: { cacheControl: { type: "ephemeral", ttl: "1h" } } }` | неявный кэш, автоматически, если общий префикс запроса не меньше минимума |
| Минимум префикса      | 512 токенов                                                                                                                       | **4 096 токенов** у Gemini 3.x Flash — отсюда требование к размеру блока  |
| TTL                   | 1 час, задаём сами                                                                                                                | управляет Google, задать нельзя                                           |
| Как увидеть попадание | `usage.inputTokenDetails.cacheReadTokens` и `cacheWriteTokens`                                                                    | `providerMetadata.google.usageMetadata.cachedContentTokenCount`           |
| Цена                  | запись в кэш на 1 час — 2× цены входа, чтение — $0.10 за 1 млн токенов                                                            | чтение кэша дешевле обычного входа                                        |

Решение для Gemini: используем **неявный кэш**. Явный кэш Gemini (`cachedContents` с настраиваемым TTL) требует,
чтобы системная инструкция и инструменты лежали внутри кэша и не передавались в запросе, а AI SDK передаёт их
в каждом запросе. Это ломает «смену модели одной строкой», а доступность явного кэша на бесплатном ключе
не подтверждена. Поэтому TTL 1 час гарантируется на Claude, а на Gemini кэш работает, но его время жизни задаёт
Google. Это **открытый вопрос владельцу** (см. ниже).

Каждый ход агента логирует строкой: модель, входные токены, прочитано из кэша, записано в кэш, выходные токены,
время ответа.

### Thinking у Claude Sonnet 5.5

У Sonnet 5.5 thinking по умолчанию включён (адаптивный), уровень `effort` по умолчанию `high`. Для коротких ответов
в чате при переходе на Claude стоит выставить `effort: "low"` и проверить ответы через `npm run eval`. Это часть
перехода на Claude, а не отдельный слайс.

## Потоки

### Сообщение в чате на сайте (слайс 2)

1. Виджет (`useChat`) шлёт сообщение в `POST /api/chat`. Посетитель определяется cookie `orchard_visitor`
   (httpOnly, случайный UUID, ставится при первом сообщении).
2. Роут находит или создаёт разговор `web` + cookie. Если статус `handoff` — агент не вызывается, ответ:
   «Разговор у менеджера».
3. `run-agent` собирает запрос (блок знаний + динамика + история + инструменты) и стримит ответ.
4. Инструменты выполняются на сервере. `show_product_photo` возвращает название, цвет и URL фото из `catalog` —
   виджет рисует карточку.
5. Сообщения клиента и агента сохраняются в `messages`.
6. Ограничения: сообщение клиента до 1 000 символов, не больше 20 сообщений в минуту на посетителя.

### Корзина и оплата (слайс 3)

1. Агент вызывает `add_to_cart(sku, colorId, quantity)`. Код проверяет, что `sku` и цвет есть в каталоге и вариант
   в наличии, и пишет в `cart_items`. Результат — корзина, посчитанная `pricing.ts`.
2. Панель корзины на сайте читает `GET /api/cart` и обновляется, когда в ответе агента появился результат
   инструмента корзины.
3. `create_checkout_link` пересчитывает корзину, создаёт запись `orders` со снимком позиций и суммы (`pending`) и
   Stripe Checkout Session: `mode: "payment"`, `line_items` с `price_data.unit_amount` в центах из расчёта
   (скидки — отдельной строкой со скидкой или через ценообразование позиций, решает слайс 3; итог в Stripe обязан
   совпасть с `amount_cents`), доставка — отдельной позицией, `client_reference_id` = id заказа,
   `success_url` = `${PUBLIC_BASE_URL}/checkout/success?session_id={CHECKOUT_SESSION_ID}`.
4. Подтверждение оплаты — одна идемпотентная функция `fulfillCheckout(sessionId)`: получает сессию из Stripe, проверяет
   `payment_status === "paid"`, в одной транзакции переводит заказ в `paid` (только если он ещё `pending`) и
   очищает корзину. Повторный и одновременный вызов ничего не меняет.
5. `fulfillCheckout` вызывают и вебхук `checkout.session.completed` (подпись проверяется
   `stripe.webhooks.constructEvent` по сырому телу `await req.text()`, `event.id` записывается в `stripe_events`,
   повтор пропускается), и страница успеха. Страница сама проверяет оплату и не доверяет одному факту перехода.
6. Локально события доставляет Stripe CLI: `stripe listen --forward-to localhost:3000/api/stripe/webhook`
   (секрет `whsec_…` из вывода — в `STRIPE_WEBHOOK_SECRET`; точные флаги — `stripe listen --help`).
   Тестовая карта `4242 4242 4242 4242`, любая будущая дата, любой CVC.

### Instagram (слайс 4)

1. Meta проверяет вебхук: `GET /api/instagram/webhook?hub.mode=subscribe&hub.verify_token=…&hub.challenge=…` →
   сверяем токен с `INSTAGRAM_VERIFY_TOKEN`, отвечаем `hub.challenge`.
2. Сообщения: `POST` с заголовком `X-Hub-Signature-256: sha256=<hex>` — HMAC-SHA256 сырого тела ключом
   `META_APP_SECRET`. Неверная подпись → 401, тело не разбирается.
3. Отвечаем 200 сразу, обработку запускаем после ответа (Meta повторяет недоставленные вебхуки до 36 часов,
   поэтому `mid` сообщения пишется в `instagram_events`, повтор пропускается).
4. Разговор `instagram` + IGSID отправителя → тот же `run-agent` без стрима → ответ через Send API:
   `POST https://graph.facebook.com/v27.0/{INSTAGRAM_ACCOUNT_ID}/messages` с токеном системного пользователя.
   - текст — до 1000 байт UTF-8, обрезка по границе предложения;
   - фото — вложение `type: "image"` с публичным URL `${PUBLIC_BASE_URL}/products/<slug>/<colorId>.webp`;
   - оплата — generic template: `image_url`, `title` (до 80 символов), `subtitle` с итогом, кнопка
     `{ type: "web_url", url, title: "Оплатить" }`.
5. Отвечать можно только в течение 24 часов после последнего сообщения клиента.
6. Локально Meta нужен публичный HTTPS-адрес: туннель (`cloudflared` или `ngrok`) на `localhost:3000`, его адрес —
   в `PUBLIC_BASE_URL` и в настройках вебхука в Meta App Dashboard.

Особенности Unified Login (проверить при старте слайса 4):

- Новые приложения Meta не могут выбрать старый путь Instagram Login, только Unified Login.
- Хост `graph.facebook.com`, токен системного пользователя (Business Integration System User), разрешения
  `instagram_basic` и `instagram_manage_messages`. Id аккаунта — из `GET /me/assigned_instagram_accounts`.
- Подписка на события: вкладка «API setup with Unified login» в App Dashboard и
  `POST /{INSTAGRAM_ACCOUNT_ID}/subscribed_apps` с `subscribed_fields`.
- Для разработки App Review не нужен: Standard Access, тестировщики — люди с ролью в приложении.

### Передача менеджеру (слайс 2, Instagram — слайс 4)

1. `handoff_to_manager(reason, summary)` ставит разговору `status = handoff`, причину и краткое описание.
2. Агент отвечает одной фразой и в разговоре больше не отвечает.
3. Страница `/manager` (Basic Auth, пароль `MANAGER_PASSWORD`): список разговоров в `handoff`, переписка, поле ответа
   и кнопка «Вернуть агенту».
4. Ответ менеджера сохраняется с ролью `manager`. На сайте виджет, пока разговор у менеджера, раз в 5 секунд
   подтягивает новые сообщения. В Instagram ответ уходит через Send API (слайс 4); менеджер может отвечать и прямо
   из приложения Instagram.

## Переменные окружения

Все — в `.env` (не коммитится), шаблон без значений — `.env.example`.

| Переменная                     | Слайс                      | Что это                                                                                                |
| ------------------------------ | -------------------------- | ------------------------------------------------------------------------------------------------------ |
| `GOOGLE_GENERATIVE_AI_API_KEY` | 2                          | ключ Gemini из Google AI Studio (бесплатный)                                                           |
| `ANTHROPIC_API_KEY`            | 2 (при переходе на Claude) | ключ Claude API                                                                                        |
| `DATABASE_PATH`                | 2                          | путь к файлу SQLite, по умолчанию `data/orchard.db`                                                    |
| `STORE_TIMEZONE`               | 2                          | часовой пояс магазина для сроков доставки, например `America/New_York`                                 |
| `MANAGER_PASSWORD`             | 2                          | пароль страницы `/manager`                                                                             |
| `PUBLIC_BASE_URL`              | 3                          | публичный адрес сайта: `http://localhost:3000` локально, адрес туннеля для Instagram, домен на сервере |
| `STRIPE_SECRET_KEY`            | 3                          | тестовый секретный ключ `sk_test_…`                                                                    |
| `STRIPE_WEBHOOK_SECRET`        | 3                          | `whsec_…` из `stripe listen` локально или из Dashboard на сервере                                      |
| `META_APP_SECRET`              | 4                          | App Secret приложения Meta, для проверки подписи                                                       |
| `INSTAGRAM_VERIFY_TOKEN`       | 4                          | любая строка, та же в настройках вебхука Meta                                                          |
| `INSTAGRAM_ACCESS_TOKEN`       | 4                          | токен системного пользователя с `instagram_basic`, `instagram_manage_messages`                         |
| `INSTAGRAM_ACCOUNT_ID`         | 4                          | id Instagram-аккаунта бизнеса                                                                          |
| `DOMAIN`                       | 5                          | домен сервера для Caddy                                                                                |

## Запуск локально (без Docker)

```bash
npm install
npm run dev                                                   # сайт на http://localhost:3000
stripe listen --forward-to localhost:3000/api/stripe/webhook  # слайс 3, во втором терминале
cloudflared tunnel --url http://localhost:3000                # слайс 4, публичный адрес для Meta
```

## Открытые вопросы владельцу

1. **TTL кэша на Gemini.** На бесплатном Gemini Flash кэш работает неявно: TTL задаёт Google. TTL 1 час
   гарантирован только на Claude. Принять так или делать явный кэш Gemini (сложнее и может не работать на
   бесплатном ключе)?
2. **Сервер для слайса 5:** какой VPS и домен. Без них слайс 5 можно подготовить, но не выкатить.
