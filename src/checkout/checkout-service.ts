import type Stripe from "stripe";
import type { CartRepository } from "@/cart/cart-repository";
import { formatCents, type CartService } from "@/cart/cart-service";
import {
  DELIVERY_RULES,
  isExpressAvailable,
  PROMO,
  type CartPricing,
} from "@/cart/pricing";
import type { Order, OrderRepository } from "./order-repository";
import {
  CheckoutNotConfiguredError,
  type CheckoutSession,
  type StripeCheckoutClient,
} from "./stripe-client";

/** Купон Stripe для ORCHARD10: один на магазин, применяется к сессии, если промокод прошёл расчёт. */
const PROMO_COUPON = {
  id: `orchard10-${PROMO.amountCents}`,
  name: `Промокод ${PROMO.code}`,
  amountOffCents: PROMO.amountCents,
};

/** Ссылку Stripe можно отдать повторно, пока сессия жива (Stripe держит её 24 часа). */
const REUSE_LINK_MS = 23 * 60 * 60 * 1000;

export type CheckoutLinkResult =
  | {
      ok: true;
      url: string;
      orderNumber: string;
      total: string;
      totalCents: number;
    }
  | { ok: false; code: CheckoutErrorCode; error: string };

export type CheckoutErrorCode =
  | "empty"
  | "unavailable"
  | "no-delivery"
  | "express-unavailable"
  | "not-configured"
  | "stripe-error";

/** Та же причина отказа словами для клиента — для панели корзины на сайте (агенту уходит `error`). */
export const CHECKOUT_ERRORS_FOR_CUSTOMER: Record<CheckoutErrorCode, string> = {
  empty: "Корзина пуста.",
  unavailable: "В корзине есть товары, которых нет в наличии: уберите их.",
  "no-delivery": "Выберите способ доставки.",
  "express-unavailable":
    "Экспресс сейчас недоступен: только по будням при заказе до 15:00. Выберите другой способ доставки.",
  "not-configured": "Оплата пока не настроена. Напишите продавцу в чат.",
  "stripe-error":
    "Платёжная система сейчас не ответила. Попробуйте ещё раз через минуту.",
};

export type FulfillResult =
  | { status: "paid"; order: Order; justPaid: boolean }
  | { status: "unpaid"; order: Order }
  | { status: "mismatch"; order: Order }
  | { status: "not-found" };

export type CheckoutServiceDeps = {
  cart: CartService;
  carts: CartRepository;
  orders: OrderRepository;
  stripe: StripeCheckoutClient;
  baseUrl: string;
  timezone: string;
  now?: () => Date;
  /**
   * Заказ только что стал оплаченным (ровно один раз на заказ, из любого пути: вебхук, страница успеха, чат).
   * Канал Instagram шлёт по нему подтверждение в директ. Ошибка внутри не ломает подтверждение оплаты.
   */
  onPaid?: (order: Order) => void | Promise<void>;
};

/**
 * Параметры Checkout Session из снимка расчёта. Суммы — только из `pricing`: скидка по акции — отдельная
 * позиция (одна штука по сниженной цене), промокод — купон Stripe, доставка — отдельная позиция.
 * Итог сессии обязан совпасть с `pricing.totalCents` (проверяет `sessionTotalCents` и тест).
 */
export function buildSessionParams(
  order: Pick<Order, "id">,
  pricing: CartPricing,
  baseUrl: string,
  couponId: string | null,
): Stripe.Checkout.SessionCreateParams {
  const currency = pricing.currency.toLowerCase();
  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [];
  for (const line of pricing.lines) {
    const name = `${line.productName}, ${line.variantLabel}, ${line.colorName}`;
    const image = `${baseUrl}${line.imageUrl}`;
    const item = (
      title: string,
      unitAmount: number,
      quantity: number,
    ): Stripe.Checkout.SessionCreateParams.LineItem => ({
      quantity,
      price_data: {
        currency,
        unit_amount: unitAmount,
        product_data: {
          name: title,
          // Stripe скачивает картинки сам: localhost ему недоступен, поэтому только с публичного адреса.
          ...(baseUrl.startsWith("https://") ? { images: [image] } : {}),
          metadata: { sku: line.sku, color_id: line.colorId },
        },
      },
    });
    if (line.discountCents > 0) {
      lineItems.push(
        item(
          `${name} — скидка 15% при покупке iPhone`,
          line.unitPriceCents - line.discountCents,
          1,
        ),
      );
      if (line.quantity > 1) {
        lineItems.push(item(name, line.unitPriceCents, line.quantity - 1));
      }
    } else {
      lineItems.push(item(name, line.unitPriceCents, line.quantity));
    }
  }
  if (pricing.delivery && pricing.delivery.priceCents > 0) {
    lineItems.push({
      quantity: 1,
      price_data: {
        currency,
        unit_amount: pricing.delivery.priceCents,
        product_data: { name: `Доставка: ${pricing.delivery.name}` },
      },
    });
  }

  const deliveryText = pricing.delivery
    ? `Доставка: ${pricing.delivery.name.toLowerCase()}${
        pricing.delivery.priceCents === 0 ? ", бесплатно" : ""
      }.`
    : "";

  return {
    mode: "payment",
    locale: "ru",
    line_items: lineItems,
    ...(couponId ? { discounts: [{ coupon: couponId }] } : {}),
    ...(pricing.delivery?.needsAddress
      ? { shipping_address_collection: { allowed_countries: ["US"] } }
      : {}),
    client_reference_id: String(order.id),
    metadata: { order_id: String(order.id) },
    custom_text: deliveryText
      ? { submit: { message: deliveryText } }
      : undefined,
    success_url: `${baseUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${baseUrl}/checkout/cancel`,
  };
}

/** Итог сессии, как его посчитает Stripe: позиции минус купон. */
export function sessionTotalCents(
  params: Stripe.Checkout.SessionCreateParams,
  couponAmountCents: number,
): number {
  const items = (params.line_items ?? []).reduce(
    (sum, item) =>
      sum + (item.price_data?.unit_amount ?? 0) * (item.quantity ?? 0),
    0,
  );
  return items - (params.discounts?.length ? couponAmountCents : 0);
}

/** Создание ссылки на оплату и подтверждение оплаты. Суммы — только из расчёта корзины. */
export class CheckoutService {
  private readonly now: () => Date;

  constructor(private readonly deps: CheckoutServiceDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  async createLink(conversationId: string): Promise<CheckoutLinkResult> {
    const pricing = await this.deps.cart.view(conversationId);
    if (pricing.lines.length === 0) {
      return {
        ok: false,
        code: "empty",
        error: "Корзина пуста: сначала добавьте товары.",
      };
    }
    if (pricing.unavailable.length > 0) {
      return {
        ok: false,
        code: "unavailable",
        error: `В корзине есть позиции, которые нельзя купить: ${pricing.unavailable
          .map((line) => `${line.sku} — ${line.reason}`)
          .join("; ")}. Уберите их (remove_from_cart) и создайте ссылку снова.`,
      };
    }
    if (!pricing.delivery) {
      return {
        ok: false,
        code: "no-delivery",
        error:
          "Способ доставки не выбран. Спросите клиента: курьер по городу, экспресс за 3 часа, доставка в другой город или самовывоз — и вызовите set_delivery.",
      };
    }
    if (
      pricing.delivery.method === "express" &&
      !isExpressAvailable(this.now(), this.deps.timezone)
    ) {
      return {
        ok: false,
        code: "express-unavailable",
        error: `${DELIVERY_RULES.express.name} уже недоступен: только по будням при заказе до 15:00. Выберите другой способ доставки.`,
      };
    }

    const reusable = this.reusableOrder(conversationId, pricing);
    if (reusable) {
      return this.linkResult(reusable, reusable.checkoutUrl!);
    }

    await this.expireStaleLink(conversationId);
    const order = this.deps.orders.createPending(conversationId, pricing);
    let session: CheckoutSession;
    try {
      const couponId = pricing.promo?.applied
        ? await this.deps.stripe.ensureCoupon({
            ...PROMO_COUPON,
            currency: pricing.currency,
          })
        : null;
      const params = buildSessionParams(
        order,
        pricing,
        this.deps.baseUrl,
        couponId,
      );
      session = await this.deps.stripe.createSession(params);
    } catch (error) {
      this.deps.orders.deleteUnattached(order.id);
      if (error instanceof CheckoutNotConfiguredError) {
        return {
          ok: false,
          code: "not-configured",
          error:
            "Оплата в магазине пока не настроена. Извинитесь и предложите передать заказ менеджеру.",
        };
      }
      console.error("[checkout] Stripe не создал сессию", error);
      return {
        ok: false,
        code: "stripe-error",
        error:
          "Платёжная система сейчас не ответила. Предложите клиенту попробовать ещё раз через минуту.",
      };
    }

    // Защита от расхождения: клиент не должен увидеть в Stripe сумму, отличную от расчёта.
    if (session.amountTotal !== pricing.totalCents || !session.url) {
      console.error(
        `[checkout] сумма Stripe ${session.amountTotal} не равна расчёту ${pricing.totalCents}, заказ ${order.id}`,
      );
      await this.deps.stripe.expireSession(session.id).catch(() => {});
      this.deps.orders.deleteUnattached(order.id);
      return {
        ok: false,
        code: "stripe-error",
        error:
          "Не получилось создать ссылку на оплату. Предложите передать заказ менеджеру.",
      };
    }
    this.deps.orders.attachSession(order.id, session.id, session.url);
    return this.linkResult(order, session.url);
  }

  /**
   * Подтверждение оплаты — одна идемпотентная функция для вебхука и страницы успеха. Спрашивает Stripe, оплачена
   * ли сессия, и переводит заказ `pending` → `paid` вместе с очисткой корзины в одной транзакции. Повторный и
   * одновременный вызов ничего не меняет.
   */
  async fulfillCheckout(sessionId: string): Promise<FulfillResult> {
    const session = await this.deps.stripe.retrieveSession(sessionId);
    const order =
      this.deps.orders.bySessionId(session.id) ??
      (session.clientReferenceId
        ? this.matchingOrder(Number(session.clientReferenceId), session.id)
        : undefined);
    if (!order) {
      return { status: "not-found" };
    }
    if (order.status === "paid") {
      return { status: "paid", order, justPaid: false };
    }
    if (session.paymentStatus !== "paid") {
      return { status: "unpaid", order };
    }
    if (session.amountTotal !== order.amountCents) {
      console.error(
        `[checkout] оплачено ${session.amountTotal}, а заказ ${order.id} на ${order.amountCents}: заказ не подтверждён`,
      );
      return { status: "mismatch", order };
    }
    const justPaid = this.deps.orders.markPaid(order.id, () =>
      this.deps.carts.clear(order.conversationId),
    );
    const paid = this.deps.orders.byId(order.id)!;
    if (justPaid && this.deps.onPaid) {
      try {
        await this.deps.onPaid(paid);
      } catch (error) {
        console.error(
          `[checkout] уведомление об оплате ${paid.number} не ушло`,
          error,
        );
      }
    }
    return { status: "paid", order: paid, justPaid };
  }

  /**
   * Перепроверяет последний неоплаченный заказ разговора: так агент узнает об оплате, даже если вебхук
   * не дошёл (не запущен `stripe listen`), а клиент не открыл страницу успеха.
   */
  async refreshLatest(conversationId: string): Promise<Order | undefined> {
    const latest = this.deps.orders.latest(conversationId);
    if (!latest || latest.status === "paid" || !latest.stripeSessionId) {
      return latest;
    }
    const age = this.now().getTime() - new Date(latest.createdAt).getTime();
    if (age > 24 * 60 * 60 * 1000) {
      return latest;
    }
    try {
      const result = await this.fulfillCheckout(latest.stripeSessionId);
      return result.status === "not-found" ? latest : result.order;
    } catch (error) {
      console.warn("[checkout] не удалось проверить оплату", error);
      return latest;
    }
  }

  /** Заказы для служебного сообщения агента: последний перепроверен у Stripe, всего не больше трёх. */
  async ordersForAgent(conversationId: string): Promise<Order[]> {
    await this.refreshLatest(conversationId);
    return this.deps.orders.recent(conversationId, 3);
  }

  /**
   * Корзина изменилась — прежняя неоплаченная ссылка больше не нужна. Закрываем её сессию в Stripe, чтобы клиент
   * не оплатил старый состав заказа по кнопке, оставшейся в истории чата.
   */
  private async expireStaleLink(conversationId: string): Promise<void> {
    const latest = this.deps.orders.latest(conversationId);
    if (latest?.status !== "pending" || !latest.stripeSessionId) {
      return;
    }
    try {
      await this.deps.stripe.expireSession(latest.stripeSessionId);
    } catch (error) {
      // Сессию уже оплатили, она истекла сама или Stripe недоступен: новая ссылка важнее.
      console.warn(
        `[checkout] не удалось закрыть прежнюю сессию заказа ${latest.number}`,
        error,
      );
    }
  }

  private matchingOrder(id: number, sessionId: string): Order | undefined {
    const order = Number.isSafeInteger(id)
      ? this.deps.orders.byId(id)
      : undefined;
    return order &&
      (!order.stripeSessionId || order.stripeSessionId === sessionId)
      ? order
      : undefined;
  }

  /** Та же корзина и живая ссылка — отдаём её же, а не плодим заказы при повторной просьбе. */
  private reusableOrder(
    conversationId: string,
    pricing: CartPricing,
  ): Order | undefined {
    const latest = this.deps.orders.latest(conversationId);
    if (
      !latest ||
      latest.status !== "pending" ||
      !latest.checkoutUrl ||
      this.now().getTime() - new Date(latest.createdAt).getTime() >
        REUSE_LINK_MS
    ) {
      return undefined;
    }
    return JSON.stringify(latest.snapshot) === JSON.stringify(pricing)
      ? latest
      : undefined;
  }

  private linkResult(order: Order, url: string): CheckoutLinkResult {
    return {
      ok: true,
      url,
      orderNumber: order.number,
      total: formatCents(order.amountCents, order.currency),
      totalCents: order.amountCents,
    };
  }
}
