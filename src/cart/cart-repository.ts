import type { Db } from "@/db";
import type { CartItemInput, DeliveryMethod } from "./pricing";

export type StoredCart = {
  items: CartItemInput[];
  delivery: DeliveryMethod | null;
  promoCode: string | null;
};

/** Корзина разговора в SQLite: позиции (`cart_items`) и настройки (`carts`). Цен здесь нет. */
export class CartRepository {
  constructor(
    private readonly db: Db,
    private readonly now: () => Date = () => new Date(),
  ) {}

  get(conversationId: string): StoredCart {
    const items = this.db
      .prepare<[string], { sku: string; color_id: string; quantity: number }>(
        "SELECT sku, color_id, quantity FROM cart_items WHERE conversation_id = ? ORDER BY seq",
      )
      .all(conversationId)
      .map((row) => ({
        sku: row.sku,
        colorId: row.color_id,
        quantity: row.quantity,
      }));
    const settings = this.db
      .prepare<
        [string],
        { delivery_method: DeliveryMethod | null; promo_code: string | null }
      >(
        "SELECT delivery_method, promo_code FROM carts WHERE conversation_id = ?",
      )
      .get(conversationId);
    return {
      items,
      delivery: settings?.delivery_method ?? null,
      promoCode: settings?.promo_code ?? null,
    };
  }

  /** Кладёт позицию; если такая уже есть — увеличивает количество. Возвращает новое количество. */
  add(conversationId: string, item: CartItemInput): number {
    return this.db
      .prepare<[string, string, string, number], { quantity: number }>(
        `INSERT INTO cart_items (conversation_id, sku, color_id, quantity) VALUES (?, ?, ?, ?)
         ON CONFLICT (conversation_id, sku, color_id) DO UPDATE SET quantity = quantity + excluded.quantity
         RETURNING quantity`,
      )
      .get(conversationId, item.sku, item.colorId, item.quantity)!.quantity;
  }

  /** Ставит количество позиции; 0 — убирает её. */
  setQuantity(conversationId: string, item: CartItemInput): void {
    if (item.quantity <= 0) {
      this.db
        .prepare(
          "DELETE FROM cart_items WHERE conversation_id = ? AND sku = ? AND color_id = ?",
        )
        .run(conversationId, item.sku, item.colorId);
      return;
    }
    this.db
      .prepare(
        "UPDATE cart_items SET quantity = ? WHERE conversation_id = ? AND sku = ? AND color_id = ?",
      )
      .run(item.quantity, conversationId, item.sku, item.colorId);
  }

  setDelivery(conversationId: string, method: DeliveryMethod | null): void {
    this.upsertSettings(conversationId, "delivery_method", method);
  }

  setPromoCode(conversationId: string, code: string | null): void {
    this.upsertSettings(conversationId, "promo_code", code);
  }

  /** Пустая корзина после оплаты: позиции, доставка и промокод сбрасываются. */
  clear(conversationId: string): void {
    this.db.transaction(() => {
      this.db
        .prepare("DELETE FROM cart_items WHERE conversation_id = ?")
        .run(conversationId);
      this.db
        .prepare("DELETE FROM carts WHERE conversation_id = ?")
        .run(conversationId);
    })();
  }

  private upsertSettings(
    conversationId: string,
    column: "delivery_method" | "promo_code",
    value: string | null,
  ): void {
    const at = this.now().toISOString();
    this.db
      .prepare(
        `INSERT INTO carts (conversation_id, ${column}, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (conversation_id) DO UPDATE SET ${column} = excluded.${column}, updated_at = excluded.updated_at`,
      )
      .run(conversationId, value, at);
  }
}
