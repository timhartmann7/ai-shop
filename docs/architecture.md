# Архитектура

Факты о внешних API сверены с официальной документацией 2026-12-17. Перед кодом сверяйтесь снова: API меняются.

## Стек

| Что              | Чем                                                                                                                                                                  | Примечание                                                          |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Рантайм          | Node.js 22+                                                                                                                                                          | AI SDK 7 требует Node 22+ и поставляется только как ESM             |
| Веб              | Next.js 16.5 (App Router), React 19.3, TypeScript strict                                                                                                             | уже в проекте; документация версии — `node_modules/next/dist/docs/` |
| Валидация        | zod 4                                                                                                                                                                | уже в проекте                                                       |
| ИИ               | Vercel AI SDK 7: `ai`, `@ai-sdk/react`, `@ai-sdk/google`, `@ai-sdk/anthropic`                                                                                        |                                                                     |
| Модель           | Gemini Flash-Lite (`gemini-3.1-flash-lite-preview`, бесплатный ключ); запасные: `gemini-3.5-flash-lite`, `gemini-3.8-flash`, Claude Sonnet 5.5 (`claude-sonnet-5-5`) | меняется одной строкой                                              |
| База             | SQLite через `better-sqlite3`                                                                                                                                        | файл `data/orchard.db` (в `.gitignore`), миграции SQL-файлами       |
| Оплата           | Stripe Checkout, тестовый режим, пакет `stripe`                                                                                                                      | локально вебхук через Stripe CLI                                    |
| Instagram        | Instagram API with Unified Login (Meta Graph API)                                                                                                                    | вебхук с подписью, Send API                                         |
| Тесты и качество | Vitest, ESLint, Prettier, Knip, commitlint, lefthook                                                                                                                 | см. [quality.md](quality.md)                                        |
| Сервер           | Docker + Docker Compose, Caddy для HTTPS                                                                                                                             | только в слайсе 5                                                   |

## Модули

Существующее не трогаем без нужды: `src/domain`, `src/catalog`, `src/components`, `src/app`. Новое:

```
src/
  proxy.ts               Basic Auth перед /manager (в Next.js 16 middleware называется proxy)
  config/env.ts          переменные окружения с проверкой zod, читаются лениво
  db/                    подключение к SQLite, миграции (db/migrations/*.sql), запуск миграций при старте
  agent/
    model.ts             ОДНА строка выбора модели (см. «Модель и кэш»)
    instructions.md      роль, правила, запреты (по agent.md)
    knowledge.ts         сборка блока знаний (по knowledge.md), детерминированная
    tools/               инструменты агента, по файлу на инструмент; index.ts собирает набор для разговора
    run-agent.ts         ход агента, не зависящий от канала: история → streamText → результат
    testing/             mock-модель для тестов (MockLanguageModelV4 из ai/test)
  conversations/         разговоры и сообщения: репозиторий SQLite, статусы active/handoff
  cart/
    pricing.ts           ЧИСТАЯ функция расчёта корзины: позиции, акции, доставка, итог в центах
    cart-repository.ts   корзина разговора в SQLite
    cart-service.ts      проверки по каталогу (sku, цвет, наличие) + запись в базу + расчёт
    present.ts           корзина в формате витрины: для панели и для агента
  checkout/              Stripe: checkout-service.ts (createLink, fulfillCheckout), order-repository.ts,
                         stripe-client.ts (обёртка над пакетом stripe), webhook-handler.ts, deps.ts,
                         testing/fake-stripe.ts (Stripe в памяти для тестов и eval)
  channels/
    web/                 chat-handler.ts (логика API чата), visitor.ts (cookie), chat-widget.tsx,
                         cart-handler.ts (логика API корзины), cart-panel.tsx (кнопка в шапке и панель)
    instagram/           проверка подписи, разбор вебхука, отправка сообщений, обрезка до 1000 байт
  app/
    api/chat/route.ts               чат сайта (стрим)
    api/cart/route.ts               корзина текущего посетителя для панели
    api/stripe/webhook/route.ts     вебхук Stripe
    api/instagram/webhook/route.ts  вебхук Instagram (GET — проверка, POST — сообщения)
    checkout/success/page.tsx       страница успеха, сама проверяет оплату
    checkout/cancel/page.tsx        возврат со Stripe без оплаты: корзина на месте, панель открывается
    manager/                        список передач менеджеру, ответ, «Вернуть агенту» (server actions)
  manager/basic-auth.ts  проверка пароля менеджера (proxy и server actions)
scripts/                 knowledge-tokens.ts и eval.ts (запуск через tsx)
```

Правила зависимостей:

- `domain` ни от чего не зависит. `cart/pricing.ts` зависит только от `domain` и `catalog` — его легко тестировать.
- `agent` не знает о каналах. Каналы вызывают `run-agent` и сами превращают результат в свой формат.
- Цены и наличие читаются только через `catalog`. Никто не читает `catalog.json` напрямую.
- Ключи читаются в одном модуле конфигурации (`src/config/env.ts`) с проверкой zod; код, которому ключ не нужен,
  не падает без него (чтобы `npm run check` работал без `.env`).

## Данные (SQLite)

Схема-ориентир; точные столбцы фиксирует слайс, который создаёт таблицу.

| Таблица            | Слайс | Ключевые поля                                                                                                                                                                                                                                        |
| ------------------ | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `conversations`    | 2     | `id` (UUID), `channel` (`web`/`instagram`), `external_id` (cookie или IGSID, уникален в канале), `status` (`active`/`handoff`), `handoff_reason` (`return`/`complaint`/`human`/`other`), `handoff_summary`, `handoff_at`, `created_at`, `updated_at` |
| `messages`         | 2     | `seq` (порядок), `id` (id сообщения UI), `conversation_id`, `role` (`user`/`assistant`/`manager`), `parts` (JSON частей `UIMessage`, текстом — порядок ключей сохраняется для кэша), `created_at`                                                    |
| `cart_items`       | 3     | `seq` (порядок добавления), `conversation_id`, `sku`, `color_id`, `quantity` (> 0); уникальны `(conversation_id, sku, color_id)`. Цен нет: цены всегда из каталога                                                                                   |
| `carts`            | 3     | `conversation_id` (первичный ключ), `delivery_method` (`courier`/`express`/`intercity`/`pickup` или пусто), `promo_code`, `updated_at`                                                                                                               |
| `orders`           | 3     | `id` (число; номер для клиента `ORC-000012`), `conversation_id`, `stripe_session_id` (уникален), `checkout_url`, `snapshot` (расчёт `CartPricing` в JSON), `amount_cents`, `currency`, `status` (`pending`/`paid`), `created_at`, `paid_at`          |
| `stripe_events`    | 3     | `event_id` (первичный ключ), `type`, `processed_at` — уже обработанные события                                                                                                                                                                       |
| `instagram_events` | 4     | `message_mid` (первичный ключ) — уже обработанные входящие сообщения                                                                                                                                                                                 |

Файл базы — `DATABASE_PATH` (по умолчанию `data/orchard.db`, в `.gitignore`). Тесты используют базу в памяти.
Миграции — файлы `src/db/migrations/NNN_name.sql`, применяются по порядку при первом обращении к базе, каждая один раз
(учёт в таблице `schema_migrations`). Путь к миграциям считается от корня проекта (`process.cwd()`): в слайсе 5
каталог `src/db/migrations` нужно положить в образ.

## Модель и кэш

### Одна строка

```ts
// src/agent/model.ts
const models = {
  geminiLitePreview: google("gemini-3.1-flash-lite-preview"),
  geminiLite: google("gemini-3.5-flash-lite"),
  gemini: google("gemini-3.8-flash"),
  claude: anthropic("claude-sonnet-5-5"),
};
export const model = models.geminiLitePreview; // ← models.geminiLite, models.gemini или models.claude
```

Обе модели объявлены сразу, чтобы оба провайдера были в коде (иначе линтер и Knip ругаются на неиспользуемый
импорт и пакет). Смена модели — правка последней строки и ключа в `.env`. Остальной код от провайдера не зависит: опции кэша
задаются для обоих провайдеров сразу (провайдер игнорирует чужие `providerOptions`).

Не путать: у прямого провайдера id `claude-sonnet-5-5` (через дефис). Строка вида `anthropic/claude-sonnet-5.5`
относится к Vercel AI Gateway, ему нужен свой ключ; в проекте Gateway не используется.

### Как устроен запрос

```
system: блок знаний (неизменный, кэшируется)       ← точка кэша, TTL 1 час
system: динамика — дата и время магазина, канал, корзина и последние заказы клиента (короткое, не кэшируется)
messages: последние 20 сообщений разговора
tools: инструменты агента (набор и порядок фиксированы)
```

- В AI SDK 7 системная часть передаётся опцией `instructions` (бывший `system`): массив из двух системных сообщений,
  первое — блок знаний с `providerOptions.anthropic.cacheControl`, второе — динамика. Системные сообщения внутри
  `messages` AI SDK 7 по умолчанию отклоняет.
- `streamText` с `stopWhen: isStepCount(5)` (в AI SDK 7 функция называется `isStepCount`, в 6 — `stepCountIs`).
- После `handoff_to_manager` `prepareStep` ставит `toolChoice: "none"`: агент только прощается одной фразой.
- Пределы хода: `maxRetries: 1`, таймаут 30 с на первый кусок ответа и 60 с на весь ход. Таймаут прерывает стрим
  (`abort`), обработчик сайта превращает его в понятную ошибку клиенту. Без пределов клиент ждал ответа перегруженного
  Gemini минутами: AI SDK ждёт по `retry-after` до 60 с между повторами.
- Размышления модели минимальные: `anthropic.effort: "low"`, `google.thinkingConfig.thinkingLevel: "low"`.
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
2. Роут находит или создаёт разговор `web` + cookie и сохраняет сообщение клиента. Если статус `handoff` — агент
   не вызывается, ответ `202 { "status": "handoff" }`. Виджет знает статус (из `GET /api/chat` или по результату
   `handoff_to_manager` в стриме) и в этом режиме отправляет сообщения обычным `fetch`, а не через `useChat`.
   Виджет шлёт только новое сообщение (`prepareSendMessagesRequest`), историю сервер берёт из базы.
3. `run-agent` собирает запрос (блок знаний + динамика + история + инструменты) и стримит ответ.
4. Инструменты выполняются на сервере. `show_product_photo` возвращает название, цвет и URL фото из `catalog` —
   виджет рисует карточку.
5. Сообщения клиента и агента сохраняются в `messages`.
6. Ограничения: сообщение клиента до 1 000 символов, не больше 20 сообщений в минуту на посетителя (считаются
   сохранённые сообщения клиента в базе за последние 60 с; ответ 429). Ошибки модели (лимит ключа, перегрузка,
   нет ключа, таймаут) приходят клиенту понятным текстом в стриме, подробности — в лог сервера.
7. `GET /api/chat` отдаёт историю и статус разговора по cookie: виджет загружает её при открытии страницы и раз
   в 5 секунд, пока разговор у менеджера. Ответ менеджера в истории — сообщение `assistant` с
   `metadata.author = "manager"`; модель видит его с пометкой «[Ответ менеджера магазина]».

### Корзина и оплата (слайс 3)

1. Агент вызывает `add_to_cart(sku, colorId, quantity)`. `CartService` проверяет, что `sku` и цвет есть в каталоге и
   вариант в наличии (не больше 10 штук одной позиции), и пишет в `cart_items`. Результат — корзина, посчитанная
   `pricing.ts`, суммы уже строками («$1 240,65»). Ошибки («нет в наличии» с вариантами в наличии, «нет такого цвета»
   со списком цветов) возвращаются агенту текстом.
2. Панель корзины на сайте читает `GET /api/cart`. Виджет чата, увидев в ответе агента новый результат инструмента
   корзины, шлёт событие `orchard:cart-changed`, и панель перечитывает корзину без перезагрузки. Из панели
   (`POST /api/cart`) можно убрать позицию, выбрать доставку и перейти к оплате — тем же `createLink`, что у агента.
   Панель рендерится порталом в `body`: у шапки `backdrop-filter`, внутри неё `position: fixed` прижимался бы к шапке.
3. `create_checkout_link` (и кнопка в панели) вызывает `CheckoutService.createLink`: пересчитывает корзину, требует
   выбранную доставку (экспресс — ещё и по времени), создаёт заказ `pending` со снимком расчёта и Checkout Session:
   - `mode: "payment"`, `locale: "ru"`, `client_reference_id` = id заказа, `success_url` =
     `${PUBLIC_BASE_URL}/checkout/success?session_id={CHECKOUT_SESSION_ID}`, `cancel_url` = `/checkout/cancel`;
   - позиции — `price_data.unit_amount` в центах из расчёта; аксессуар со скидкой по акции — отдельной позицией
     на 1 шт. по сниженной цене, остальные штуки — по цене каталога;
   - `ORCHARD10` — купон Stripe `orchard10-1000` (`amount_off` $10, создаётся при первом использовании);
   - платная доставка — отдельной позицией «Доставка: …»; бесплатная — без позиции, способ доставки виден
     подписью у кнопки оплаты (`custom_text.submit`);
   - адрес собирает Stripe (`shipping_address_collection`, США), кроме самовывоза.

   После создания код сверяет `amount_total` сессии с `amount_cents` заказа: не совпало — сессия закрывается,
   ссылки нет. Та же корзина и живая ссылка — отдаётся та же ссылка (без нового заказа); корзина изменилась —
   прежняя неоплаченная сессия закрывается (`expire`), чтобы старую кнопку «Оплатить» из истории чата нельзя было
   оплатить. Ссылку модель не видит (`toModelOutput`): клиент получает кнопку «Оплатить» от виджета.

4. Подтверждение оплаты — одна идемпотентная функция `fulfillCheckout(sessionId)`: получает сессию из Stripe,
   проверяет `payment_status === "paid"` и что `amount_total` равен `amount_cents`, в одной транзакции переводит
   заказ в `paid` (`UPDATE … WHERE status = 'pending'`) и очищает корзину (позиции, доставку, промокод). Повторный
   и одновременный вызов ничего не меняет.
5. `fulfillCheckout` вызывают:
   - вебхук `checkout.session.completed` (и `async_payment_succeeded`): подпись — `Stripe.webhooks.constructEvent`
     по сырому телу `await request.text()`, неверная → 400; уже обработанный `event.id` (таблица `stripe_events`)
     пропускается; ошибка обработки → 500, событие не отмечается, Stripe повторит;
   - страница успеха — сама, не доверяя факту перехода;
   - чат перед каждым ходом агента, если последний заказ ещё `pending` (не старше суток): агент знает об оплате,
     даже если вебхук не дошёл.
6. Динамическое системное сообщение агента: корзина (штук, итог, доставка) и до трёх последних заказов со статусом
   («ОПЛАЧЕН …», «НЕ оплачен», старые — «заменён новым»). Это факт из базы, он важнее истории разговора.
7. Локально события доставляет Stripe CLI: `stripe listen --events checkout.session.completed --forward-to
localhost:3000/api/stripe/webhook` (секрет `whsec_…` из вывода — в `STRIPE_WEBHOOK_SECRET`).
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
3. Страница `/manager` (Basic Auth, пароль `MANAGER_PASSWORD`, имя пользователя любое): список разговоров в
   `handoff` с причиной, переписка, поле ответа и кнопка «Вернуть агенту». Пароль проверяет `src/proxy.ts` и ещё раз
   каждый server action. Без `MANAGER_PASSWORD` страница отвечает 503, а не открывается всем. Страница не
   обновляется сама: менеджер жмёт «Обновить».
4. Ответ менеджера сохраняется с ролью `manager`. На сайте виджет, пока разговор у менеджера, раз в 5 секунд
   подтягивает новые сообщения. В Instagram ответ уходит через Send API (слайс 4); менеджер может отвечать и прямо
   из приложения Instagram.

## Переменные окружения

Все — в `.env` (не коммитится), шаблон без значений — `.env.example`.

| Переменная                     | Слайс                      | Что это                                                                                                    |
| ------------------------------ | -------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `GOOGLE_GENERATIVE_AI_API_KEY` | 2                          | ключ Gemini из Google AI Studio (бесплатный)                                                               |
| `ANTHROPIC_API_KEY`            | 2 (при переходе на Claude) | ключ Claude API                                                                                            |
| `DATABASE_PATH`                | 2                          | путь к файлу SQLite, по умолчанию `data/orchard.db`                                                        |
| `STORE_TIMEZONE`               | 2                          | часовой пояс магазина для сроков доставки, по умолчанию `America/New_York`                                 |
| `EVAL_RPM`                     | 2 (только `npm run eval`)  | предел запросов к модели в минуту при eval; по умолчанию 10 для Gemini (бесплатный ключ), 0 — без предела  |
| `MANAGER_PASSWORD`             | 2                          | пароль страницы `/manager`                                                                                 |
| `PUBLIC_BASE_URL`              | 3                          | публичный адрес сайта, по умолчанию `http://localhost:3000`; адрес туннеля для Instagram, домен на сервере |
| `STRIPE_SECRET_KEY`            | 3                          | тестовый секретный ключ `sk_test_…`                                                                        |
| `STRIPE_WEBHOOK_SECRET`        | 3                          | `whsec_…` из `stripe listen` локально или из Dashboard на сервере                                          |
| `META_APP_SECRET`              | 4                          | App Secret приложения Meta, для проверки подписи                                                           |
| `INSTAGRAM_VERIFY_TOKEN`       | 4                          | любая строка, та же в настройках вебхука Meta                                                              |
| `INSTAGRAM_ACCESS_TOKEN`       | 4                          | токен системного пользователя с `instagram_basic`, `instagram_manage_messages`                             |
| `INSTAGRAM_ACCOUNT_ID`         | 4                          | id Instagram-аккаунта бизнеса                                                                              |
| `DOMAIN`                       | 5                          | домен сервера для Caddy                                                                                    |

## Запуск локально (без Docker)

```bash
npm install
npm run dev                                                   # сайт на http://localhost:3000
stripe listen --events checkout.session.completed --forward-to localhost:3000/api/stripe/webhook  # слайс 3
cloudflared tunnel --url http://localhost:3000                # слайс 4, публичный адрес для Meta
```

## Открытые вопросы владельцу

1. **TTL кэша на Gemini.** На бесплатном Gemini Flash кэш работает неявно: TTL задаёт Google. TTL 1 час
   гарантирован только на Claude. Принять так или делать явный кэш Gemini (сложнее и может не работать на
   бесплатном ключе)?
2. **Сервер для слайса 5:** какой VPS и домен. Без них слайс 5 можно подготовить, но не выкатить.
3. ~~Бесплатный Gemini не тянет приёмку~~ — **решено 2026-12-17:** владелец выбрал Gemini Flash-Lite. У
   `gemini-3.8-flash` на бесплатном ключе 5 запросов в минуту и 20 в сутки (eval не проходит). Основная модель —
   `gemini-3.1-flash-lite-preview`: на нашем промпте не выводит клиенту рассуждения и отвечает за 1–2 с, а
   `gemini-3.5-flash-lite` (около 15 в минуту и 500 в сутки) в 2 из 9 ответов писала разбор условий и id товаров.
   Preview Google может убрать — тогда одна строка на `models.geminiLite`. Лимит считается для каждой модели
   отдельно.
