import type { Category } from "@/domain/category";
import { Money } from "@/domain/money";
import type { Product } from "@/domain/product";

/**
 * Расчёт корзины — ЧИСТАЯ функция: позиции из каталога, акции и доставка по docs/knowledge.md
 * («Правила, которые считает код»). Всё в центах. Модель сюда не допускается: суммы считает только код.
 */

export const DELIVERY_METHODS = [
  "courier",
  "express",
  "intercity",
  "pickup",
] as const;

export type DeliveryMethod = (typeof DELIVERY_METHODS)[number];

type DeliveryRule = {
  name: string;
  priceCents: number;
  /** Бесплатно, если товары после скидок стоят не меньше; null — порога нет. */
  freeFromCents: number | null;
  /** Нужен ли адрес: у самовывоза адреса нет. */
  needsAddress: boolean;
};

/** Условия из data/delivery.md. Меняются условия — меняется эта таблица и тесты. */
export const DELIVERY_RULES: Record<DeliveryMethod, DeliveryRule> = {
  courier: {
    name: "Курьер по городу",
    priceCents: 900,
    freeFromCents: 9900,
    needsAddress: true,
  },
  express: {
    name: "Экспресс за 3 часа",
    priceCents: 1900,
    freeFromCents: null,
    needsAddress: true,
  },
  intercity: {
    name: "Доставка в другой город",
    priceCents: 1500,
    freeFromCents: 29900,
    needsAddress: true,
  },
  pickup: {
    name: "Самовывоз",
    priceCents: 0,
    freeFromCents: null,
    needsAddress: false,
  },
};

/** Акция 1: аксессуар −15%, если в заказе есть iPhone. */
const ACCESSORY_DISCOUNT_PERCENT = 15;

/** Акция 3: промокод на заказ. */
export const PROMO = {
  code: "ORCHARD10",
  amountCents: 1000,
  minGoodsCents: 10000,
} as const;

/** Позиция корзины, как она лежит в базе: только идентификаторы и количество. */
export type CartItemInput = { sku: string; colorId: string; quantity: number };

export type PricingInput = {
  items: readonly CartItemInput[];
  products: readonly Product[];
  delivery: DeliveryMethod | null;
  /** Промокод, который покупатель ввёл (в базе хранится, даже если сейчас не применяется). */
  promoCode: string | null;
  /** Есть ли у покупателя оплаченный заказ — тогда ORCHARD10 уже использован. */
  hasPaidOrder: boolean;
  currency?: string;
};

type PricedLine = {
  sku: string;
  colorId: string;
  productId: string;
  productName: string;
  category: Category;
  variantLabel: string;
  colorName: string;
  imageUrl: string;
  quantity: number;
  unitPriceCents: number;
  /** Скидка по акции 1 на одну единицу этой позиции; 0 — без скидки. */
  discountCents: number;
  /** Сколько стоит позиция целиком после скидки. */
  totalCents: number;
};

/** Позиция, которую нельзя купить: товар убрали из каталога или вариант закончился. В итог не входит. */
type UnavailableLine = CartItemInput & { reason: string };

type PromoState =
  | { code: string; applied: true; discountCents: number }
  | { code: string; applied: false; reason: string };

type DeliveryState = {
  method: DeliveryMethod;
  name: string;
  priceCents: number;
  /** Доставка бесплатна по порогу (а не потому, что бесплатна всегда, как самовывоз). */
  freeByThreshold: boolean;
  needsAddress: boolean;
};

export type CartPricing = {
  currency: string;
  lines: PricedLine[];
  unavailable: UnavailableLine[];
  /** Сколько единиц товара в корзине — для счётчика в шапке. */
  itemCount: number;
  /** Товары по ценам каталога, без скидок. */
  subtotalCents: number;
  /** Скидки на позиции (акция 1). */
  itemDiscountCents: number;
  /** Товары после скидок на позиции — с этой суммой сравниваются пороги доставки и промокода. */
  goodsCents: number;
  promo: PromoState | null;
  delivery: DeliveryState | null;
  /** К оплате: товары после скидок − промокод + доставка (если выбрана). */
  totalCents: number;
};

/** Скидка в процентах с округлением до цента в пользу клиента (вверх). Целочисленно, без float. */
function percentOfCeil(cents: number, percent: number): number {
  return Math.floor((cents * percent + 99) / 100);
}

export function normalizePromoCode(code: string): string {
  return code.trim().toUpperCase();
}

/** Почему промокод не применяется сейчас; null — применяется. */
function promoRejection(
  code: string,
  goodsCents: number,
  hasPaidOrder: boolean,
): string | null {
  if (code !== PROMO.code) {
    return `Промокода «${code}» нет. Действует только ${PROMO.code}.`;
  }
  if (hasPaidOrder) {
    return `${PROMO.code} действует только на первый заказ, а у покупателя уже есть оплаченный заказ.`;
  }
  if (goodsCents < PROMO.minGoodsCents) {
    return `${PROMO.code} действует на заказ от ${new Money(PROMO.minGoodsCents, "USD").format()} (товары после скидок).`;
  }
  return null;
}

export function priceCart(input: PricingInput): CartPricing {
  const currency = input.currency ?? "USD";
  const lines: PricedLine[] = [];
  const unavailable: UnavailableLine[] = [];

  for (const item of input.items) {
    const product = input.products.find((candidate) =>
      candidate.variants.some((variant) => variant.sku === item.sku),
    );
    const variant = product?.variants.find((v) => v.sku === item.sku);
    const color = product?.colors.find((c) => c.id === item.colorId);
    if (!product || !variant) {
      unavailable.push({ ...item, reason: "товара больше нет в каталоге" });
      continue;
    }
    if (!color) {
      unavailable.push({ ...item, reason: "такого цвета у товара нет" });
      continue;
    }
    if (!variant.inStock) {
      unavailable.push({ ...item, reason: "нет в наличии" });
      continue;
    }
    lines.push({
      sku: variant.sku,
      colorId: color.id,
      productId: product.id,
      productName: product.name,
      category: product.category,
      variantLabel: variant.label,
      colorName: color.name,
      imageUrl: product.colorImage(color.id),
      quantity: item.quantity,
      unitPriceCents: variant.price.cents,
      discountCents: 0,
      totalCents: variant.price.cents * item.quantity,
    });
  }

  // Акция 1: при iPhone в заказе одна единица самого дорогого аксессуара на 15% дешевле.
  // При равной цене — позиция, добавленная раньше.
  if (lines.some((line) => line.category === "iphone")) {
    const accessory = lines
      .filter((line) => line.category === "accessories")
      .reduce<PricedLine | undefined>(
        (best, line) =>
          !best || line.unitPriceCents > best.unitPriceCents ? line : best,
        undefined,
      );
    if (accessory) {
      accessory.discountCents = percentOfCeil(
        accessory.unitPriceCents,
        ACCESSORY_DISCOUNT_PERCENT,
      );
      accessory.totalCents -= accessory.discountCents;
    }
  }

  const subtotalCents = lines.reduce(
    (sum, line) => sum + line.unitPriceCents * line.quantity,
    0,
  );
  const itemDiscountCents = lines.reduce(
    (sum, line) => sum + line.discountCents,
    0,
  );
  const goodsCents = subtotalCents - itemDiscountCents;

  let promo: PromoState | null = null;
  if (input.promoCode) {
    const code = normalizePromoCode(input.promoCode);
    const reason = promoRejection(code, goodsCents, input.hasPaidOrder);
    promo = reason
      ? { code, applied: false, reason }
      : { code, applied: true, discountCents: PROMO.amountCents };
  }
  const promoCents = promo?.applied ? promo.discountCents : 0;

  // Порог бесплатной доставки — по товарам после скидок на позиции, до промокода: иначе промокод
  // мог бы сделать доставку платной и заказ стал бы дороже (решение слайса 3, docs/knowledge.md).
  let delivery: DeliveryState | null = null;
  if (input.delivery) {
    const rule = DELIVERY_RULES[input.delivery];
    const free =
      rule.freeFromCents !== null && goodsCents >= rule.freeFromCents;
    delivery = {
      method: input.delivery,
      name: rule.name,
      priceCents: free ? 0 : rule.priceCents,
      freeByThreshold: free,
      needsAddress: rule.needsAddress,
    };
  }

  return {
    currency,
    lines,
    unavailable,
    itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
    subtotalCents,
    itemDiscountCents,
    goodsCents,
    promo,
    delivery,
    totalCents: goodsCents - promoCents + (delivery?.priceCents ?? 0),
  };
}

/**
 * Экспресс за 3 часа — только по будням при заказе до 15:00 по времени магазина. Проверяет код, а не модель.
 */
export function isExpressAvailable(now: Date, timezone: string): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const weekday = parts.find((part) => part.type === "weekday")?.value;
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  return weekday !== "Sat" && weekday !== "Sun" && hour < 15;
}
