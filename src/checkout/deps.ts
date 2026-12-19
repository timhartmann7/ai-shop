import { catalog } from "@/catalog";
import { CartRepository } from "@/cart/cart-repository";
import { CartService } from "@/cart/cart-service";
import { env } from "@/config/env";
import { getDb } from "@/db";
import { instagramNotifyDeps } from "@/channels/instagram/deps";
import { notifyOrderPaid } from "@/channels/instagram/notify";
import { CheckoutService } from "./checkout-service";
import { OrderRepository } from "./order-repository";
import {
  stripeCheckoutClient,
  type StripeCheckoutClient,
} from "./stripe-client";

/** Один клиент Stripe на процесс: он помнит, что купон промокода уже создан. */
const holder = globalThis as typeof globalThis & {
  orchardStripe?: StripeCheckoutClient;
};

/** Настоящие корзина, заказы и Stripe: база из DATABASE_PATH, ключи из .env. */
export function shopServices() {
  const db = getDb();
  const { STORE_TIMEZONE, PUBLIC_BASE_URL, STRIPE_SECRET_KEY } = env();
  holder.orchardStripe ??= stripeCheckoutClient(STRIPE_SECRET_KEY);
  const carts = new CartRepository(db);
  const orders = new OrderRepository(db);
  const cart = new CartService({
    catalog,
    carts,
    hasPaidOrder: (conversationId) => orders.hasPaidOrder(conversationId),
    timezone: STORE_TIMEZONE,
  });
  const checkout = new CheckoutService({
    cart,
    carts,
    orders,
    stripe: holder.orchardStripe,
    baseUrl: PUBLIC_BASE_URL,
    timezone: STORE_TIMEZONE,
    // Заказ из директа оплачен — подтверждение уходит клиенту в Instagram (для сайта ничего не делает).
    onPaid: async (order) => {
      await notifyOrderPaid(order, instagramNotifyDeps());
    },
  });
  return { carts, orders, cart, checkout };
}
