import type Stripe from "stripe";
import { CartRepository } from "@/cart/cart-repository";
import { CartService } from "@/cart/cart-service";
import { catalog } from "@/catalog";
import { ConversationRepository } from "@/conversations/conversation-repository";
import { openDatabase, type Db } from "@/db/database";
import { CheckoutService, sessionTotalCents } from "../checkout-service";
import { OrderRepository } from "../order-repository";
import type { CheckoutSession, StripeCheckoutClient } from "../stripe-client";

type FakeSession = CheckoutSession & {
  params: Stripe.Checkout.SessionCreateParams;
};

/**
 * Stripe в памяти: сессии создаются с итогом, как его посчитал бы Stripe (позиции минус купон), оплата —
 * `pay(sessionId)`. Без сети: на нём держатся тесты и eval.
 */
export class FakeStripe implements StripeCheckoutClient {
  readonly sessions = new Map<string, FakeSession>();
  readonly coupons = new Map<string, number>();
  retrieveCalls = 0;
  private counter = 0;
  /** Сдвиг итога для проверки защиты от расхождения сумм. */
  totalSkewCents = 0;

  async createSession(params: Stripe.Checkout.SessionCreateParams) {
    this.counter += 1;
    const id = `cs_test_fake_${this.counter}`;
    const coupon = params.discounts?.[0]?.coupon;
    const session: FakeSession = {
      id,
      url: `https://checkout.stripe.com/c/pay/${id}`,
      status: "open",
      paymentStatus: "unpaid",
      amountTotal:
        sessionTotalCents(
          params,
          coupon ? (this.coupons.get(coupon) ?? 0) : 0,
        ) + this.totalSkewCents,
      clientReferenceId: params.client_reference_id ?? null,
      params,
    };
    this.sessions.set(id, session);
    return { ...session };
  }

  async retrieveSession(id: string) {
    this.retrieveCalls += 1;
    const session = this.sessions.get(id);
    if (!session) {
      throw new Error(`No such checkout.session: ${id}`);
    }
    return { ...session };
  }

  async expireSession(id: string) {
    const session = this.sessions.get(id);
    if (session) session.status = "expired";
  }

  async ensureCoupon(coupon: { id: string; amountOffCents: number }) {
    this.coupons.set(coupon.id, coupon.amountOffCents);
    return coupon.id;
  }

  /** Клиент оплатил сессию на странице Stripe. */
  pay(id: string) {
    const session = this.sessions.get(id)!;
    session.status = "complete";
    session.paymentStatus = "paid";
  }
}

/** Корзина, заказы и оплата на базе в памяти и FakeStripe — как в приложении, но без сети. */
export function testShop(
  options: {
    db?: Db;
    now?: () => Date;
    timezone?: string;
    stripe?: StripeCheckoutClient;
  } = {},
) {
  const db = options.db ?? openDatabase(":memory:");
  const now = options.now ?? (() => new Date("2026-12-16T15:00:00Z"));
  const timezone = options.timezone ?? "America/New_York";
  const stripe = options.stripe ?? new FakeStripe();
  const conversations = new ConversationRepository(db, now);
  const carts = new CartRepository(db, now);
  const orders = new OrderRepository(db, now);
  const cart = new CartService({
    catalog,
    carts,
    hasPaidOrder: (id) => orders.hasPaidOrder(id),
    timezone,
    now,
  });
  const checkout = new CheckoutService({
    cart,
    carts,
    orders,
    stripe,
    baseUrl: "http://localhost:3000",
    timezone,
    now,
  });
  return { db, conversations, carts, orders, cart, checkout, stripe, timezone };
}
