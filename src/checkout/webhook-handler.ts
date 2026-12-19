import Stripe from "stripe";
import type { CheckoutService } from "./checkout-service";
import type { OrderRepository } from "./order-repository";

/** События, после которых сессия может стать оплаченной. */
const FULFILL_EVENTS = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
]);

export type StripeWebhookDeps = {
  checkout: Pick<CheckoutService, "fulfillCheckout">;
  orders: Pick<OrderRepository, "isEventProcessed" | "recordEvent">;
  webhookSecret: string | undefined;
};

const text = (body: string, status: number) =>
  new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });

/**
 * Вебхук Stripe. Подпись проверяется по СЫРОМУ телу запроса (`await request.text()`), неверная → 400 и заказ
 * не трогаем. Обработанное событие записывается в `stripe_events` — повтор пропускается. Ошибка обработки → 500,
 * чтобы Stripe прислал событие ещё раз.
 */
export async function handleStripeWebhook(
  rawBody: string,
  signature: string | null,
  deps: StripeWebhookDeps,
): Promise<Response> {
  if (!deps.webhookSecret) {
    console.error("[stripe] STRIPE_WEBHOOK_SECRET не задан");
    return text("Webhook secret is not configured", 500);
  }
  if (!signature) {
    return text("Missing Stripe-Signature header", 400);
  }
  let event: Stripe.Event;
  try {
    event = Stripe.webhooks.constructEvent(
      rawBody,
      signature,
      deps.webhookSecret,
    );
  } catch {
    return text("Invalid signature", 400);
  }

  if (!FULFILL_EVENTS.has(event.type)) {
    return Response.json({ received: true, ignored: event.type });
  }
  if (deps.orders.isEventProcessed(event.id)) {
    return Response.json({ received: true, duplicate: true });
  }
  const session = event.data.object as Stripe.Checkout.Session;
  try {
    const result = await deps.checkout.fulfillCheckout(session.id);
    deps.orders.recordEvent(event.id, event.type);
    console.info(
      `[stripe] ${event.type} ${event.id}: ${result.status}${
        result.status === "paid"
          ? ` ${result.order.number}${result.justPaid ? " (оплачен сейчас)" : ""}`
          : ""
      }`,
    );
    return Response.json({ received: true, status: result.status });
  } catch (error) {
    console.error(`[stripe] не удалось обработать ${event.id}`, error);
    return text("Processing failed", 500);
  }
}
