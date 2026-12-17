# Orchard · Apple Tech Store

**English** · [Русский](README.ru.md)

A demo store for the s6ptember guide. A plain Next.js storefront: iPhone, Mac and accessories with prices, colors
and stock for every configuration. In the guide, an AI sales assistant is built on top of it in this same folder:
a chat on the Vercel AI SDK, a cart, Stripe checkout and Instagram. That is why there is no cart or "Buy" button yet:
purchases will go through the chat.

The storefront UI is in Russian, prices are in US dollars.

Orchard is not affiliated with Apple Inc. This is an educational project; iPhone, MacBook and other trademarks belong to Apple Inc.

## Getting started

Requires Node.js 22.

```bash
npm install
npm run dev
```

Open http://localhost:3000. Production build: `npm run build`, then `npm start`.

### AI sales assistant

Copy `.env.example` to `.env` and set `GOOGLE_GENERATIVE_AI_API_KEY` (a free key from
[Google AI Studio](https://aistudio.google.com/apikey)) and `MANAGER_PASSWORD`. The chat button is in the bottom
right corner of every page; conversations handed off to a human are at http://localhost:3000/manager (Basic Auth,
any user name, password from `MANAGER_PASSWORD`). The SQLite database is created at `data/orchard.db` on first use.

- `npm run knowledge:tokens` — exact size of the knowledge block in tokens, via the provider API.
- `npm run eval` — agent scenarios against the real model (uses API requests; the free Gemini key allows 5 per
  minute, so the run takes about 10 minutes).

The model is chosen by one line in `src/agent/model.ts`.

### Checks

```bash
npm run check
```

One command runs `typecheck` (tsc), `lint` (ESLint), `format:check` (Prettier), `knip` (unused code) and `test`
(Vitest) in order and stops at the first failure. It needs no keys and no `.env`. Format the code with
`npm run format`. Watch mode for tests: `npm run test:watch`.

`npm install` sets up git hooks (lefthook): `npm run check` runs before every commit, and commitlint checks the
commit message against [Conventional Commits](https://www.conventionalcommits.org/) (`fix: correct price format`).

## Structure

```
data/
  catalog.json        catalog: products, colors, variants, prices, stock
  delivery.md         demo delivery terms (assistant knowledge)
  discounts.md        demo promotions (assistant knowledge)
  tone-of-voice.md    the assistant's tone of voice, goes into the prompt verbatim
public/products/      product photos: <slug>/<color id>.webp, sources in SOURCES.md
src/
  config/store.ts     store name, subtitle and disclaimer: rename the store here
  config/env.ts       environment variables checked with zod
  db/                 SQLite connection and SQL migrations
  conversations/      conversations and messages repository, handoff status
  agent/              AI assistant: model, instructions, knowledge block, tools, one agent turn
  channels/web/       site chat: API handler, visitor cookie, chat widget
  manager/            Basic Auth for the manager page
  domain/             domain model: Money, Product, ProductVariant, Category
  catalog/            catalog access: repository interface, JSON repository, Catalog service
  components/         storefront components
  app/                Next.js routes (App Router)
    page.tsx                           home: hero and the iPhone, Mac and Accessories sections
    product/[slug]/page.tsx            product page on direct visit and reload
    @modal/(.)product/[slug]/page.tsx  the same product card in a modal over the storefront
    not-found.tsx                      404 page
    api/chat/route.ts                  site chat API: history (GET) and messages (POST, streaming)
    manager/page.tsx                   conversations handed off to a human
  proxy.ts            Basic Auth in front of /manager
scripts/              npm run knowledge:tokens and npm run eval
```

The product card opens in a modal when you navigate from the storefront (an intercepting route plus the `@modal`
parallel slot). If you open `/product/<slug>` directly or reload the page, you get the full product page.

## Domain model

| Class            | What it does                                                                                                                                                   |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Money`          | An amount in cents plus a currency. `format()` renders the price for the Russian UI: `$1 099`.                                                                 |
| `ProductVariant` | A product variant: `sku`, a label ("256 ГБ" or a Mac configuration), a `Money` price, `inStock`.                                                               |
| `Product`        | A product: `id`, `slug`, category, name, tagline, description, specs, colors and variants. Methods: `startingPrice()`, `isAvailable()`, `colorImage(colorId)`. |
| `Category`       | The category type (`iphone`, `mac`, `accessories`) and UI names in `CATEGORY_NAMES`.                                                                           |

Catalog layer:

- `CatalogRepository` is the interface for the product source (`findAll()`). Today it is a file; a database can replace it later.
- `JsonCatalogRepository` reads `data/catalog.json`, validates it with a zod schema and turns it into domain objects.
  A broken file or a duplicate `id`, `slug` or `sku` stops the app with a clear error.
- `Catalog` is the service every read goes through: `all()`, `byCategory()`, `bySlug()`. Search and picking a product
  by number will be added by the AI integration when the agent needs them.
  The instance is created in `src/catalog/index.ts` and imported as `catalog`.

Components never read the JSON directly: server components get products from `catalog` (`ProductDetailLoader` finds
the card by its URL), and the client `ProductConfigurator` receives ready-made price strings and only keeps
the selected color and variant.

## Data

`data/catalog.json` is Apple's current US lineup as of December 5, 2026: every iPhone and MacBook sold
on apple.com, plus 9 accessories. Prices are the official apple.com/shop prices in US dollars, carrier-unlocked,
stored in cents (`priceCents`). Three items are marked `"inStock": false` to show the "out of stock" state.

Identifiers:

- A product `id` is a permanent kebab-case key (`iphone-18-pro`). The `slug` is the page URL part and currently equals the `id`.
- A variant `sku` is the product `id` plus the variant parameter: `iphone-18-pro-256gb`, `macbook-air-13-m5-16gb-512gb`.
  For single-variant products the `sku` equals the `id`.
- A color has its own `id` inside the product (`glacier`) and is not part of the `sku`. A purchasable item is an `sku` + color `id` pair.
  Stock is set per variant.

Data caveats:

- iPhone 17 and iPhone 16 are listed at the price without carrier activation ($929 and $829). With carrier activation Apple shows $899 and $799.
- MacBooks are listed in the standard configurations from the buy pages. Build-to-order configurations (more memory, nano-texture) are not included.
- Apple gives the MacBook Pro PROLED XDR weight in pounds (3.0 and 4.0 lb); the catalog converts it to kilograms approximately.
- The color dot shades (`hex`) were picked by eye from the photos and are not official values.
- Specs are trimmed to the essentials: display, chip, camera, battery, weight.

`data/delivery.md` and `data/discounts.md` are demo delivery and promotion terms. The AI sales assistant will read them
to answer questions about delivery and discounts.
