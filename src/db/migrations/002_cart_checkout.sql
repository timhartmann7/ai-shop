-- Корзина, заказы и обработанные события Stripe (слайс 3).

-- Настройки корзины разговора: способ доставки и введённый промокод.
CREATE TABLE carts (
  conversation_id TEXT PRIMARY KEY REFERENCES conversations (id) ON DELETE CASCADE,
  delivery_method TEXT CHECK (delivery_method IN ('courier', 'express', 'intercity', 'pickup')),
  promo_code TEXT,
  updated_at TEXT NOT NULL
);

-- Позиции корзины: только sku, цвет и количество. Цены всегда берутся из каталога при расчёте.
CREATE TABLE cart_items (
  -- порядок добавления: от него зависит, какой аксессуар получит скидку при равной цене
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  color_id TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  UNIQUE (conversation_id, sku, color_id)
);

-- Заказ — снимок расчёта корзины в момент создания ссылки на оплату.
CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  stripe_session_id TEXT UNIQUE,
  checkout_url TEXT,
  -- расчёт корзины (CartPricing) в JSON
  snapshot TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
  created_at TEXT NOT NULL,
  paid_at TEXT
);

CREATE INDEX orders_conversation ON orders (conversation_id, id);

-- События вебхука Stripe, которые уже обработаны: повтор того же события пропускается.
CREATE TABLE stripe_events (
  event_id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  processed_at TEXT NOT NULL
);
