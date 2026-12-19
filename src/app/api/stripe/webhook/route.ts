import { shopServices } from "@/checkout/deps";
import { handleStripeWebhook } from "@/checkout/webhook-handler";
import { env } from "@/config/env";

/** Вебхук Stripe: `checkout.session.completed` переводит заказ в `paid`. Подпись — по сырому телу. */
export async function POST(request: Request) {
  const { checkout, orders } = shopServices();
  return handleStripeWebhook(
    await request.text(),
    request.headers.get("stripe-signature"),
    { checkout, orders, webhookSecret: env().STRIPE_WEBHOOK_SECRET },
  );
}
