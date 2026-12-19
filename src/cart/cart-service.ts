import type { Catalog } from "@/catalog/catalog";
import { Money } from "@/domain/money";
import type { Product } from "@/domain/product";
import type { CartRepository } from "./cart-repository";
import {
  DELIVERY_RULES,
  isExpressAvailable,
  normalizePromoCode,
  priceCart,
  type CartItemInput,
  type CartPricing,
  type DeliveryMethod,
} from "./pricing";

/** Больше 10 штук одной позиции в демо-магазине не продаём: защита от опечаток и шуток. */
export const MAX_QUANTITY_PER_LINE = 10;

export type CartResult =
  { ok: true; pricing: CartPricing } | { ok: false; error: string };

export type CartServiceDeps = {
  catalog: Catalog;
  carts: CartRepository;
  /** Есть ли у покупателя оплаченный заказ (для ORCHARD10). */
  hasPaidOrder: (conversationId: string) => boolean;
  timezone: string;
  now?: () => Date;
};

function variantList(product: Product, onlyInStock: boolean): string {
  return product.variants
    .filter((variant) => !onlyInStock || variant.inStock)
    .map(
      (variant) =>
        `${variant.sku} (${variant.label}) — ${variant.price.format()}`,
    )
    .join("; ");
}

/**
 * Корзина разговора: проверяет sku, цвет и наличие по каталогу, пишет в базу и возвращает расчёт `priceCart`.
 * Ошибки — понятным текстом: агент объясняет их клиенту, панель на сайте показывает как есть.
 */
export class CartService {
  private readonly now: () => Date;

  constructor(private readonly deps: CartServiceDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  async view(conversationId: string): Promise<CartPricing> {
    const stored = this.deps.carts.get(conversationId);
    return priceCart({
      items: stored.items,
      products: await this.deps.catalog.all(),
      delivery: stored.delivery,
      promoCode: stored.promoCode,
      hasPaidOrder: this.deps.hasPaidOrder(conversationId),
    });
  }

  async add(conversationId: string, item: CartItemInput): Promise<CartResult> {
    const products = await this.deps.catalog.all();
    const product = products.find((candidate) =>
      candidate.variants.some((variant) => variant.sku === item.sku),
    );
    if (!product) {
      const byId = products.find((candidate) => candidate.id === item.sku);
      return {
        ok: false,
        error: byId
          ? `«${item.sku}» — это id товара, а нужен sku варианта. Варианты ${byId.name}: ${variantList(byId, false)}.`
          : `В каталоге нет варианта с sku «${item.sku}».`,
      };
    }
    const variant = product.variants.find((v) => v.sku === item.sku)!;
    if (!product.colors.some((color) => color.id === item.colorId)) {
      return {
        ok: false,
        error: `У товара «${product.name}» нет цвета «${item.colorId}». Цвета: ${product.colors
          .map((color) => `${color.name} (${color.id})`)
          .join(", ")}.`,
      };
    }
    if (!variant.inStock) {
      const available = variantList(product, true);
      return {
        ok: false,
        error: `«${product.name}, ${variant.label}» нет в наличии, в корзину его положить нельзя.${
          available
            ? ` В наличии: ${available}.`
            : " Других вариантов этого товара в наличии тоже нет."
        }`,
      };
    }
    const current =
      this.deps.carts
        .get(conversationId)
        .items.find(
          (line) => line.sku === item.sku && line.colorId === item.colorId,
        )?.quantity ?? 0;
    if (current + item.quantity > MAX_QUANTITY_PER_LINE) {
      return {
        ok: false,
        error: `Одной позиции можно заказать не больше ${MAX_QUANTITY_PER_LINE} штук; в корзине уже ${current}.`,
      };
    }
    this.deps.carts.add(conversationId, item);
    return { ok: true, pricing: await this.view(conversationId) };
  }

  /** Убирает позицию целиком или уменьшает её количество на `quantity`. */
  async remove(
    conversationId: string,
    item: { sku: string; colorId: string; quantity?: number },
  ): Promise<CartResult> {
    const line = this.deps.carts
      .get(conversationId)
      .items.find(
        (candidate) =>
          candidate.sku === item.sku && candidate.colorId === item.colorId,
      );
    if (!line) {
      return {
        ok: false,
        error: `В корзине нет позиции ${item.sku} в цвете ${item.colorId}. Посмотрите корзину (view_cart).`,
      };
    }
    const left =
      item.quantity === undefined
        ? 0
        : Math.max(line.quantity - item.quantity, 0);
    this.deps.carts.setQuantity(conversationId, { ...line, quantity: left });
    return { ok: true, pricing: await this.view(conversationId) };
  }

  async setDelivery(
    conversationId: string,
    method: DeliveryMethod,
  ): Promise<CartResult> {
    if (
      method === "express" &&
      !isExpressAvailable(this.now(), this.deps.timezone)
    ) {
      return {
        ok: false,
        error: `${DELIVERY_RULES.express.name} сейчас недоступен: только по будням при заказе до 15:00. Можно выбрать курьера, доставку в другой город или самовывоз.`,
      };
    }
    this.deps.carts.setDelivery(conversationId, method);
    return { ok: true, pricing: await this.view(conversationId) };
  }

  /** Запоминает промокод, только если он применяется к корзине сейчас. */
  async applyPromo(conversationId: string, code: string): Promise<CartResult> {
    const normalized = normalizePromoCode(code);
    const stored = this.deps.carts.get(conversationId);
    const trial = priceCart({
      items: stored.items,
      products: await this.deps.catalog.all(),
      delivery: stored.delivery,
      promoCode: normalized,
      hasPaidOrder: this.deps.hasPaidOrder(conversationId),
    });
    if (trial.promo && !trial.promo.applied) {
      return { ok: false, error: trial.promo.reason };
    }
    this.deps.carts.setPromoCode(conversationId, normalized);
    return { ok: true, pricing: trial };
  }
}

export function formatCents(cents: number, currency = "USD"): string {
  return new Money(cents, currency).format();
}
