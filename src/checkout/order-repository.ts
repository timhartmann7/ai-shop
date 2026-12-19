import type { CartPricing } from "@/cart/pricing";
import type { Db } from "@/db";

type OrderStatus = "pending" | "paid";

export type Order = {
  id: number;
  /** Номер для клиента: «ORC-000012». */
  number: string;
  conversationId: string;
  stripeSessionId: string | null;
  checkoutUrl: string | null;
  snapshot: CartPricing;
  amountCents: number;
  currency: string;
  status: OrderStatus;
  createdAt: string;
  paidAt: string | null;
};

type OrderRow = {
  id: number;
  conversation_id: string;
  stripe_session_id: string | null;
  checkout_url: string | null;
  snapshot: string;
  amount_cents: number;
  currency: string;
  status: OrderStatus;
  created_at: string;
  paid_at: string | null;
};

function orderNumber(id: number): string {
  return `ORC-${String(id).padStart(6, "0")}`;
}

function toOrder(row: OrderRow): Order {
  return {
    id: row.id,
    number: orderNumber(row.id),
    conversationId: row.conversation_id,
    stripeSessionId: row.stripe_session_id,
    checkoutUrl: row.checkout_url,
    snapshot: JSON.parse(row.snapshot) as CartPricing,
    amountCents: row.amount_cents,
    currency: row.currency,
    status: row.status,
    createdAt: row.created_at,
    paidAt: row.paid_at,
  };
}

/** Заказы и обработанные события Stripe в SQLite. */
export class OrderRepository {
  constructor(
    private readonly db: Db,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Заказ `pending` со снимком расчёта; ссылка Stripe добавляется следом (`attachSession`). */
  createPending(conversationId: string, pricing: CartPricing): Order {
    const row = this.db
      .prepare<[string, string, number, string, string], OrderRow>(
        `INSERT INTO orders (conversation_id, snapshot, amount_cents, currency, status, created_at)
         VALUES (?, ?, ?, ?, 'pending', ?) RETURNING *`,
      )
      .get(
        conversationId,
        JSON.stringify(pricing),
        pricing.totalCents,
        pricing.currency,
        this.now().toISOString(),
      )!;
    return toOrder(row);
  }

  attachSession(orderId: number, sessionId: string, url: string): void {
    this.db
      .prepare(
        "UPDATE orders SET stripe_session_id = ?, checkout_url = ? WHERE id = ?",
      )
      .run(sessionId, url, orderId);
  }

  /** Заказ без сессии Stripe (создать её не получилось) — убираем, чтобы не висел. */
  deleteUnattached(orderId: number): void {
    this.db
      .prepare(
        "DELETE FROM orders WHERE id = ? AND stripe_session_id IS NULL AND status = 'pending'",
      )
      .run(orderId);
  }

  byId(id: number): Order | undefined {
    const row = this.db
      .prepare<[number], OrderRow>("SELECT * FROM orders WHERE id = ?")
      .get(id);
    return row && toOrder(row);
  }

  bySessionId(sessionId: string): Order | undefined {
    const row = this.db
      .prepare<[string], OrderRow>(
        "SELECT * FROM orders WHERE stripe_session_id = ?",
      )
      .get(sessionId);
    return row && toOrder(row);
  }

  /** Последний заказ разговора — для статуса в динамическом сообщении агента. */
  latest(conversationId: string): Order | undefined {
    const row = this.db
      .prepare<[string], OrderRow>(
        "SELECT * FROM orders WHERE conversation_id = ? AND stripe_session_id IS NOT NULL ORDER BY id DESC LIMIT 1",
      )
      .get(conversationId);
    return row && toOrder(row);
  }

  /** Последние заказы разговора со ссылкой на оплату, новые первыми. */
  recent(conversationId: string, limit: number): Order[] {
    return this.db
      .prepare<[string, number], OrderRow>(
        "SELECT * FROM orders WHERE conversation_id = ? AND stripe_session_id IS NOT NULL ORDER BY id DESC LIMIT ?",
      )
      .all(conversationId, limit)
      .map(toOrder);
  }

  hasPaidOrder(conversationId: string): boolean {
    return (
      this.db
        .prepare<[string], { one: number }>(
          "SELECT 1 AS one FROM orders WHERE conversation_id = ? AND status = 'paid' LIMIT 1",
        )
        .get(conversationId) !== undefined
    );
  }

  /**
   * Переводит заказ в `paid`, только если он ещё `pending`, и в той же транзакции выполняет `andThen`
   * (очистку корзины). Возвращает true, если заказ оплачен именно этим вызовом.
   */
  markPaid(orderId: number, andThen: () => void): boolean {
    return this.db.transaction(() => {
      const changed = this.db
        .prepare(
          "UPDATE orders SET status = 'paid', paid_at = ? WHERE id = ? AND status = 'pending'",
        )
        .run(this.now().toISOString(), orderId).changes;
      if (changed === 1) {
        andThen();
      }
      return changed === 1;
    })();
  }

  isEventProcessed(eventId: string): boolean {
    return (
      this.db
        .prepare<[string], { one: number }>(
          "SELECT 1 AS one FROM stripe_events WHERE event_id = ?",
        )
        .get(eventId) !== undefined
    );
  }

  /** Отмечает событие обработанным. false — его уже отметил другой обработчик. */
  recordEvent(eventId: string, type: string): boolean {
    return (
      this.db
        .prepare(
          "INSERT INTO stripe_events (event_id, type, processed_at) VALUES (?, ?, ?) ON CONFLICT (event_id) DO NOTHING",
        )
        .run(eventId, type, this.now().toISOString()).changes === 1
    );
  }
}
