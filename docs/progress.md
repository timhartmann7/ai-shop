# Прогресс

Обновляется в конце каждого слайса (см. [quality.md](quality.md#когда-слайс-готов)). Новая сессия читает этот файл,
чтобы понять, где проект сейчас.

## Статус слайсов

| #   | Слайс                       | Статус         | Принят | Файл                                                     |
| --- | --------------------------- | -------------- | ------ | -------------------------------------------------------- |
| 0   | Документация                | на утверждении | —      | этот каталог `docs/`                                     |
| 1   | Петля проверок              | на приёмке     | —      | [slices/01-quality-loop.md](slices/01-quality-loop.md)   |
| 2   | Консультант в чате на сайте | не начат       | —      | [slices/02-site-chat.md](slices/02-site-chat.md)         |
| 3   | Корзина и оплата            | не начат       | —      | [slices/03-cart-checkout.md](slices/03-cart-checkout.md) |
| 4   | Instagram                   | не начат       | —      | [slices/04-instagram.md](slices/04-instagram.md)         |
| 5   | Запуск на сервере           | не начат       | —      | [slices/05-deploy.md](slices/05-deploy.md)               |

Статусы: `не начат` → `в работе` → `на приёмке` → `готов`.

## Исходное состояние (до слайса 1)

- Витрина на Next.js 16.5, React 19.3, TypeScript strict, zod 4. Запуск: `npm install`, `npm run dev`.
- Доменная модель (`Money`, `Product`, `ProductVariant`, `Category`) и `Catalog` поверх `JsonCatalogRepository`.
- Данные: `data/catalog.json` (23 товара), `data/delivery.md`, `data/discounts.md`, фото в `public/products/`.
- Нет: тестов, линтера, форматтера, хуков, чата, корзины, оплаты, базы.
- `AGENTS.md` перезаписывается `next dev`: перед кодом для Next.js читать документацию из `node_modules/next/dist/docs/`.

## Журнал

Новые записи сверху. Формат:

```
### Слайс N — <название> — ГГГГ-ММ-ДД
Сделано: …
Решения, которые поменяли docs/: …
Отложено / известные ограничения: …
Замеры: размер блока знаний в токенах, попадание в кэш, время ответа.
```

### Слайс 1 — Петля проверок — 2026-12-17

Сделано: `npm run check` (typecheck → lint → format:check → knip → test, падает на первой ошибке). Vitest с алиасом
`@/*` (`vitest.config.mts`), скрипты `test` и `test:watch`. 87 тестов: `Money` (формат `$1 099` и `$19,99`, отказ
на дробных и отрицательных центах, сравнение валют), `Product` (`startingPrice`, `isAvailable`, `colorImage`),
`JsonCatalogRepository` (настоящий каталог, битые данные, повтор `sku`), фото для всех 66 цветов 23 товаров.
ESLint 10 flat config на `eslint-config-next` (core-web-vitals + typescript), Prettier (настройки по умолчанию),
Knip с точками входа App Router (мёртвых экспортов не нашлось), commitlint, lefthook (`pre-commit` → `npm run check`,
`commit-msg` → commitlint, ставится скриптом `prepare`). `.env.example` и исключение `!.env.example` в `.gitignore`,
`.claude/launch.json` в репозитории. Код отформатирован коммитом `style: format codebase with prettier`.

Решения, которые поменяли docs/: `lint` запускается с `--max-warnings=0`, чтобы предупреждения не копились
(quality.md). `@types/node` поднят с 20 до 22: Vitest 5 требует его, а проект и так на Node 22.

Отложено / известные ограничения: `eslint-config-next` 16.5 с ESLint 10 даёт предупреждение npm о peer-зависимостях
части плагинов (описано в документации Next.js), установку не ломает. Разделитель тысяч в `Money.format()` —
неразрывный пробел U+00A0 (так форматирует `Intl` для ru-RU); тест проверяет именно его.

Замеры: `npm run check` — около 5 с, из них тесты меньше 1 с.

### Документация — 2026-12-17

Сделано: собрана документация проекта в `docs/`: бизнес, поведение агента, знания, архитектура, качество, пять слайсов.
Ждёт утверждения владельца.
