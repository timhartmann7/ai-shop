# Слайс 1. Петля проверок

Перед работой прочитайте: [README.md](../README.md), [quality.md](../quality.md), [architecture.md](../architecture.md),
[progress.md](../progress.md). Этот слайс не меняет поведение сайта: он ставит инструменты, на которые опираются
все следующие слайсы.

## Что увидит клиент в конце

Для клиента ничего не меняется: витрина выглядит и работает как раньше.

Владелец увидит: одна команда `npm run check` проверяет весь проект и проходит; коммит с плохим сообщением или
сломанным кодом не проходит.

## Что входит

1. **Vitest.** Конфиг с алиасом `@/*` → `src/*`. Скрипт `test` (`vitest run`) и `test:watch`.
2. **Первые тесты на существующий код** — чтобы петля проверяла что-то настоящее:
   - `Money`: формат `$1 099`, `$19,99`, отказ на дробные и отрицательные центы, сравнение разных валют;
   - `Product`: `startingPrice()`, `isAvailable()`, `colorImage()` и ошибка на неизвестный цвет;
   - `JsonCatalogRepository`: настоящий `data/catalog.json` проходит проверку; битый JSON и повтор `sku` падают
     с понятной ошибкой;
   - каталог и фото: для каждого цвета каждого товара есть файл `public/products/<slug>/<colorId>.webp`.
3. **TypeScript:** скрипт `typecheck` (`tsc --noEmit`), проходит без ошибок.
4. **ESLint:** flat config `eslint.config.mjs` на `eslint-config-next` (core-web-vitals + typescript), скрипт `lint`.
   Перед настройкой свериться с документацией Next.js 16.5 в `node_modules/next/dist/docs/` (в Next.js 16
   `next lint` убран, ESLint запускается напрямую).
5. **Prettier:** `.prettierrc` и `.prettierignore`, скрипты `format` и `format:check`. Весь код отформатирован
   одним коммитом `style: format codebase with prettier`.
6. **Knip:** `knip.json` с точками входа Next.js App Router, скрипт `knip`. Найденные мёртвые экспорты удалены или
   обоснованно добавлены в игнор с комментарием.
7. **commitlint** с `@commitlint/config-conventional`.
8. **lefthook:** `lefthook.yml` с `pre-commit` → `npm run check` и `commit-msg` → commitlint. Установка через
   скрипт `prepare`, чтобы хуки ставились при `npm install`.
9. **`npm run check`:** typecheck → lint → format:check → knip → test, падает на первой ошибке.
10. **`.env.example`** — пустой шаблон с комментарием «ключи появятся в следующих слайсах». Сейчас `.gitignore`
    исключает `.env*`, то есть и `.env.example`: добавить исключение `!.env.example`, а `.env` оставить игнорируемым.
11. **`.claude/launch.json`** (если ещё не в репозитории) — запуск `npm run dev` на порту 3000 для превью.
12. Обновить `README.md` (раздел «Запуск» — про `npm run check`) и [progress.md](../progress.md).

## Что не входит

- Чат, агент, база, Stripe, Instagram.
- CI (GitHub Actions) — не требуется; петля работает локально и в хуках.
- Изменения дизайна и витрины, кроме правок, которых требуют линтер и Knip.
- E2E-тесты в браузере.

## Критерии приёмки

Ответьте «да» или «нет» на каждый.

1. После `git clone` и `npm install` на чистой копии `npm run check` проходит без ошибок и без `.env`.
2. `npm run check` последовательно запускает typecheck, lint, format:check, knip и test — это видно в выводе.
3. Если сломать тип (например, передать строку в `new Money(...)`), `npm run check` падает на typecheck.
4. Если испортить форматирование файла, `npm run check` падает на format:check, а `npm run format` чинит.
5. Если добавить неиспользуемый экспорт, `npm run check` падает на knip.
6. Если сломать `Money.format()`, падает тест.
7. Тест на фото проверяет все 23 товара и все их цвета и проходит.
8. Коммит с сообщением `fixed stuff` отклоняется хуком; `fix: correct price format` проходит.
9. Коммит с упавшим `npm run check` отклоняется хуком.
10. `npm run build` проходит, витрина на http://localhost:3000 выглядит и работает как до слайса.
11. В [progress.md](../progress.md) слайс 1 отмечен, записано, что сделано.
