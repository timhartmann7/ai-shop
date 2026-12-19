import { formatCents } from "./cart-service";
import type { CartPricing, DeliveryMethod } from "./pricing";

/** Корзина для панели на сайте: суммы уже в формате витрины («$1 199», «−$7,35»). */
export type CartView = {
  itemCount: number;
  lines: {
    sku: string;
    colorId: string;
    name: string;
    variant: string;
    color: string;
    imageUrl: string;
    quantity: number;
    unitPrice: string;
    /** Скидка по акции на одну единицу, «−$7,35»; null — без скидки. */
    discount: string | null;
    total: string;
  }[];
  unavailable: { sku: string; colorId: string; reason: string }[];
  subtotal: string;
  itemDiscount: string | null;
  promo:
    | { code: string; applied: true; discount: string }
    | { code: string; applied: false; reason: string }
    | null;
  delivery: {
    method: DeliveryMethod;
    name: string;
    price: string;
    free: boolean;
  } | null;
  total: string;
  totalCents: number;
};

const minus = (cents: number, currency: string) =>
  `−${formatCents(cents, currency)}`;

export function presentCart(pricing: CartPricing): CartView {
  const { currency } = pricing;
  const promo = pricing.promo;
  return {
    itemCount: pricing.itemCount,
    lines: pricing.lines.map((line) => ({
      sku: line.sku,
      colorId: line.colorId,
      name: line.productName,
      variant: line.variantLabel,
      color: line.colorName,
      imageUrl: line.imageUrl,
      quantity: line.quantity,
      unitPrice: formatCents(line.unitPriceCents, currency),
      discount: line.discountCents ? minus(line.discountCents, currency) : null,
      total: formatCents(line.totalCents, currency),
    })),
    unavailable: pricing.unavailable,
    subtotal: formatCents(pricing.subtotalCents, currency),
    itemDiscount: pricing.itemDiscountCents
      ? minus(pricing.itemDiscountCents, currency)
      : null,
    promo: !promo
      ? null
      : promo.applied
        ? {
            code: promo.code,
            applied: true,
            discount: minus(promo.discountCents, currency),
          }
        : { code: promo.code, applied: false, reason: promo.reason },
    delivery: pricing.delivery && {
      method: pricing.delivery.method,
      name: pricing.delivery.name,
      price: formatCents(pricing.delivery.priceCents, currency),
      free: pricing.delivery.priceCents === 0,
    },
    total: formatCents(pricing.totalCents, currency),
    totalCents: pricing.totalCents,
  };
}

/**
 * Корзина для модели: только то, что агент может повторить клиенту. Итог — готовой строкой, считать модели
 * ничего не нужно.
 */
export function cartForAgent(pricing: CartPricing) {
  const view = presentCart(pricing);
  return {
    items: view.lines.map((line) => ({
      sku: line.sku,
      colorId: line.colorId,
      title: `${line.name}, ${line.variant}, ${line.color}`,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      ...(line.discount
        ? {
            discount: `${line.discount} на 1 шт. по акции «аксессуар −15% при iPhone»`,
          }
        : {}),
      lineTotal: line.total,
    })),
    ...(view.unavailable.length
      ? {
          unavailable: view.unavailable.map(
            (line) => `${line.sku} (${line.colorId}): ${line.reason}`,
          ),
        }
      : {}),
    subtotal: view.subtotal,
    ...(view.promo ? { promo: view.promo } : {}),
    delivery: view.delivery
      ? `${view.delivery.name}: ${view.delivery.free ? "бесплатно" : view.delivery.price}`
      : "не выбрана — спросите клиента, как доставить",
    total: view.total,
    totalNote: view.delivery
      ? "Итог к оплате, уже со скидками и доставкой."
      : "Итог без доставки: способ доставки не выбран.",
  };
}
