import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { buildSessionParams, sessionTotalCents } from "./checkout-service";
import { FakeStripe, testShop } from "./testing/fake-stripe";
import { handleStripeWebhook } from "./webhook-handler";

const WEBHOOK_SECRET = "whsec_test_secret";

function setup(now = () => new Date("2026-12-16T15:00:00Z")) {
  const stripe = new FakeStripe();
  const shop = testShop({ stripe, now });
  const conversation = shop.conversations.findOrCreate("web", "visitor-1");
  return { ...shop, stripe, conversationId: conversation.id };
}

/** iPhone 18 Pro 256 чёрный + силиконовый чехол, доставка курьером. */
async function fillCart(
  shop: ReturnType<typeof setup>,
  delivery: "courier" | "pickup" | null = "courier",
) {
  await shop.cart.add(shop.conversationId, {
    sku: "iphone-18-pro-256gb",
    colorId: "black",
    quantity: 1,
  });
  await shop.cart.add(shop.conversationId, {
    sku: "iphone-18-pro-silicone-case-pro",
    colorId: "black",
    quantity: 1,
  });
  if (delivery) {
    await shop.cart.setDelivery(shop.conversationId, delivery);
  }
}

async function payLatest(shop: ReturnType<typeof setup>) {
  const order = shop.orders.latest(shop.conversationId)!;
  shop.stripe.pay(order.stripeSessionId!);
  return order;
}

function signedEvent(
  sessionId: string,
  id = "evt_test_1",
  type = "checkout.session.completed",
) {
  const payload = JSON.stringify({
    id,
    object: "event",
    type,
    data: { object: { id: sessionId, object: "checkout.session" } },
  });
  const signature = Stripe.webhooks.generateTestHeaderString({
    payload,
    secret: WEBHOOK_SECRET,
  });
  return { payload, signature };
}

describe("сумма Checkout Session", () => {
  it("итог в Stripe равен расчёту корзины: скидка, промокод, платная доставка", async () => {
    const shop = setup();
    await shop.cart.add(shop.conversationId, {
      sku: "iphone-17e-256gb",
      colorId: "white",
      quantity: 1,
    });
    await shop.cart.add(shop.conversationId, {
      sku: "iphone-18-pro-clear-case-pro",
      colorId: "clear",
      quantity: 3,
    });
    await shop.cart.setDelivery(shop.conversationId, "express");
    await shop.cart.applyPromo(shop.conversationId, "ORCHARD10");
    const pricing = await shop.cart.view(shop.conversationId);

    const params = buildSessionParams(
      { id: 7 },
      pricing,
      "http://localhost:3000",
      "orchard10-1000",
    );
    expect(sessionTotalCents(params, 1000)).toBe(pricing.totalCents);
    expect(params.line_items).toEqual([
      expect.objectContaining({
        quantity: 1,
        price_data: expect.objectContaining({ unit_amount: 69900 }),
      }),
      expect.objectContaining({
        quantity: 1,
        price_data: expect.objectContaining({ unit_amount: 4900 - 735 }),
      }),
      expect.objectContaining({
        quantity: 2,
        price_data: expect.objectContaining({ unit_amount: 4900 }),
      }),
      expect.objectContaining({
        quantity: 1,
        price_data: expect.objectContaining({
          unit_amount: 1900,
          product_data: { name: "Доставка: Экспресс за 3 часа" },
        }),
      }),
    ]);
    expect(params).toMatchObject({
      mode: "payment",
      client_reference_id: "7",
      discounts: [{ coupon: "orchard10-1000" }],
      shipping_address_collection: { allowed_countries: ["US"] },
      success_url:
        "http://localhost:3000/checkout/success?session_id={CHECKOUT_SESSION_ID}",
    });
  });

  it("самовывоз — без адреса и без позиции доставки; бесплатная доставка — без позиции", async () => {
    const shop = setup();
    await fillCart(shop, "pickup");
    const pickup = buildSessionParams(
      { id: 1 },
      await shop.cart.view(shop.conversationId),
      "http://localhost:3000",
      null,
    );
    expect(pickup.shipping_address_collection).toBeUndefined();
    expect(pickup.line_items).toHaveLength(2);
    expect(pickup.discounts).toBeUndefined();

    await shop.cart.setDelivery(shop.conversationId, "courier");
    const courier = buildSessionParams(
      { id: 1 },
      await shop.cart.view(shop.conversationId),
      "http://localhost:3000",
      null,
    );
    expect(courier.line_items).toHaveLength(2);
    expect(courier.shipping_address_collection).toBeDefined();
  });

  it("createLink: заказ pending со снимком, сессия на ту же сумму, ссылка Stripe", async () => {
    const shop = setup();
    await fillCart(shop);
    const link = await shop.checkout.createLink(shop.conversationId);
    expect(link).toEqual({
      ok: true,
      url: expect.stringMatching(/^https:\/\/checkout\.stripe\.com\//),
      orderNumber: "ORC-000001",
      total: "$1 240,65",
      totalCents: 124065,
    });
    const order = shop.orders.latest(shop.conversationId)!;
    expect(order).toMatchObject({
      status: "pending",
      amountCents: 124065,
      currency: "USD",
    });
    const session = shop.stripe.sessions.get(order.stripeSessionId!)!;
    expect(session.amountTotal).toBe(order.amountCents);
    expect(session.clientReferenceId).toBe(String(order.id));
    expect(order.snapshot.lines).toHaveLength(2);
  });

  it("без выбранной доставки ссылку не создать", async () => {
    const shop = setup();
    await fillCart(shop, null);
    const link = await shop.checkout.createLink(shop.conversationId);
    expect(link).toMatchObject({ ok: false, code: "no-delivery" });
    expect(shop.stripe.sessions.size).toBe(0);
    expect(shop.orders.latest(shop.conversationId)).toBeUndefined();
  });

  it("пустая корзина — ошибка, сессии нет", async () => {
    const shop = setup();
    expect(await shop.checkout.createLink(shop.conversationId)).toMatchObject({
      ok: false,
      code: "empty",
    });
  });

  it("экспресс, выбранный днём, к вечеру ссылку уже не даёт", async () => {
    let now = new Date("2026-12-16T15:00:00Z");
    const shop = setup(() => now);
    await fillCart(shop, null);
    await shop.cart.setDelivery(shop.conversationId, "express");
    now = new Date("2026-12-16T21:00:00Z");
    expect(await shop.checkout.createLink(shop.conversationId)).toMatchObject({
      ok: false,
      code: "express-unavailable",
    });
  });

  it("та же корзина — та же ссылка; корзина изменилась — новый заказ", async () => {
    const shop = setup();
    await fillCart(shop);
    const first = await shop.checkout.createLink(shop.conversationId);
    const again = await shop.checkout.createLink(shop.conversationId);
    expect(again).toEqual(first);
    expect(shop.stripe.sessions.size).toBe(1);

    await shop.cart.remove(shop.conversationId, {
      sku: "iphone-18-pro-silicone-case-pro",
      colorId: "black",
    });
    const changed = await shop.checkout.createLink(shop.conversationId);
    // прежняя ссылка закрыта: старый состав заказа оплатить нельзя
    expect(shop.stripe.sessions.get("cs_test_fake_1")!.status).toBe("expired");
    expect(changed).toMatchObject({
      ok: true,
      orderNumber: "ORC-000002",
      totalCents: 119900,
    });
    expect(shop.stripe.sessions.size).toBe(2);
  });

  it("если сумма в Stripe не совпала с расчётом — ссылки нет, сессия закрыта, заказ удалён", async () => {
    const shop = setup();
    shop.stripe.totalSkewCents = 1;
    await fillCart(shop);
    const link = await shop.checkout.createLink(shop.conversationId);
    expect(link).toMatchObject({ ok: false, code: "stripe-error" });
    expect([...shop.stripe.sessions.values()][0]!.status).toBe("expired");
    expect(shop.orders.latest(shop.conversationId)).toBeUndefined();
  });

  it("без ключа Stripe — понятная ошибка, сайт не падает", async () => {
    const { stripeCheckoutClient } = await import("./stripe-client");
    const shop = testShop({ stripe: stripeCheckoutClient(undefined) });
    const { id } = shop.conversations.findOrCreate("web", "v");
    await shop.cart.add(id, {
      sku: "iphone-17-256gb",
      colorId: "sage",
      quantity: 1,
    });
    await shop.cart.setDelivery(id, "pickup");
    expect(await shop.checkout.createLink(id)).toMatchObject({
      ok: false,
      code: "not-configured",
    });
  });
});

describe("fulfillCheckout", () => {
  it("неоплаченная сессия — заказ остаётся pending, корзина на месте", async () => {
    const shop = setup();
    await fillCart(shop);
    await shop.checkout.createLink(shop.conversationId);
    const order = shop.orders.latest(shop.conversationId)!;
    const result = await shop.checkout.fulfillCheckout(order.stripeSessionId!);
    expect(result.status).toBe("unpaid");
    expect(shop.orders.byId(order.id)!.status).toBe("pending");
    expect(shop.carts.get(shop.conversationId).items).toHaveLength(2);
  });

  it("оплата: заказ paid, корзина пустеет вместе с доставкой и промокодом", async () => {
    const shop = setup();
    await fillCart(shop);
    await shop.checkout.createLink(shop.conversationId);
    const order = await payLatest(shop);
    const result = await shop.checkout.fulfillCheckout(order.stripeSessionId!);
    expect(result).toMatchObject({ status: "paid", justPaid: true });
    expect(shop.orders.byId(order.id)).toMatchObject({
      status: "paid",
      paidAt: "2026-12-16T15:00:00.000Z",
    });
    expect(shop.carts.get(shop.conversationId)).toEqual({
      items: [],
      delivery: null,
      promoCode: null,
    });
  });

  it("повторный вызов ничего не меняет и не трогает новую корзину", async () => {
    let now = new Date("2026-12-16T15:00:00Z");
    const shop = setup(() => now);
    await fillCart(shop);
    await shop.checkout.createLink(shop.conversationId);
    const order = await payLatest(shop);
    await shop.checkout.fulfillCheckout(order.stripeSessionId!);
    now = new Date("2026-12-16T16:00:00Z");
    await shop.cart.add(shop.conversationId, {
      sku: "magsafe-charger-1m",
      colorId: "white",
      quantity: 1,
    });
    const again = await shop.checkout.fulfillCheckout(order.stripeSessionId!);
    expect(again).toMatchObject({ status: "paid", justPaid: false });
    expect(shop.orders.byId(order.id)!.paidAt).toBe("2026-12-16T15:00:00.000Z");
    expect(shop.carts.get(shop.conversationId).items).toHaveLength(1);
  });

  it("одновременные вызовы: оплачен ровно один раз", async () => {
    const shop = setup();
    await fillCart(shop);
    await shop.checkout.createLink(shop.conversationId);
    const order = await payLatest(shop);
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        shop.checkout.fulfillCheckout(order.stripeSessionId!),
      ),
    );
    expect(
      results.filter((result) => result.status === "paid" && result.justPaid),
    ).toHaveLength(1);
    expect(results.every((result) => result.status === "paid")).toBe(true);
  });

  it("сумма оплаты не совпала с заказом — заказ не подтверждается", async () => {
    const shop = setup();
    await fillCart(shop);
    await shop.checkout.createLink(shop.conversationId);
    const order = await payLatest(shop);
    shop.stripe.sessions.get(order.stripeSessionId!)!.amountTotal = 100;
    const result = await shop.checkout.fulfillCheckout(order.stripeSessionId!);
    expect(result.status).toBe("mismatch");
    expect(shop.orders.byId(order.id)!.status).toBe("pending");
  });

  it("неизвестная сессия — not-found", async () => {
    const shop = setup();
    await shop.stripe.createSession({ client_reference_id: "999" });
    expect(await shop.checkout.fulfillCheckout("cs_test_fake_1")).toEqual({
      status: "not-found",
    });
  });

  it("ORCHARD10 не применяется повторно тем же покупателем после оплаченного заказа", async () => {
    const shop = setup();
    await fillCart(shop);
    expect(
      (await shop.cart.applyPromo(shop.conversationId, "ORCHARD10")).ok,
    ).toBe(true);
    const link = await shop.checkout.createLink(shop.conversationId);
    expect(link).toMatchObject({ ok: true, totalCents: 124065 - 1000 });
    const order = await payLatest(shop);
    await shop.checkout.fulfillCheckout(order.stripeSessionId!);

    await fillCart(shop);
    const second = await shop.cart.applyPromo(shop.conversationId, "ORCHARD10");
    expect(second).toMatchObject({ ok: false });
    expect(!second.ok && second.error).toMatch(/первый заказ/);
    expect((await shop.cart.view(shop.conversationId)).totalCents).toBe(124065);
  });

  it("refreshLatest узнаёт об оплате без вебхука", async () => {
    const shop = setup();
    await fillCart(shop);
    await shop.checkout.createLink(shop.conversationId);
    expect(
      (await shop.checkout.refreshLatest(shop.conversationId))?.status,
    ).toBe("pending");
    await payLatest(shop);
    expect(
      (await shop.checkout.refreshLatest(shop.conversationId))?.status,
    ).toBe("paid");
    // оплаченный заказ больше не перепроверяется у Stripe
    const calls = shop.stripe.retrieveCalls;
    await shop.checkout.refreshLatest(shop.conversationId);
    expect(shop.stripe.retrieveCalls).toBe(calls);
  });
});

describe("вебхук Stripe", () => {
  async function paidSession() {
    const shop = setup();
    await fillCart(shop);
    await shop.checkout.createLink(shop.conversationId);
    const order = await payLatest(shop);
    const deps = {
      checkout: shop.checkout,
      orders: shop.orders,
      webhookSecret: WEBHOOK_SECRET,
    };
    return { shop, order, deps };
  }

  it("верная подпись: checkout.session.completed переводит заказ в paid", async () => {
    const { shop, order, deps } = await paidSession();
    const { payload, signature } = signedEvent(order.stripeSessionId!);
    const response = await handleStripeWebhook(payload, signature, deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, status: "paid" });
    expect(shop.orders.byId(order.id)!.status).toBe("paid");
    expect(shop.orders.isEventProcessed("evt_test_1")).toBe(true);
  });

  it("неверная подпись → 400, заказ не меняется", async () => {
    const { shop, order, deps } = await paidSession();
    const { payload } = signedEvent(order.stripeSessionId!);
    const forged = Stripe.webhooks.generateTestHeaderString({
      payload,
      secret: "whsec_wrong",
    });
    const response = await handleStripeWebhook(payload, forged, deps);
    expect(response.status).toBe(400);
    expect(shop.orders.byId(order.id)!.status).toBe("pending");
    expect(shop.stripe.retrieveCalls).toBe(0);
  });

  it("подменённое тело с подписью от другого тела → 400", async () => {
    const { order, deps } = await paidSession();
    const { signature } = signedEvent(order.stripeSessionId!);
    const tampered = signedEvent("cs_other").payload;
    expect((await handleStripeWebhook(tampered, signature, deps)).status).toBe(
      400,
    );
  });

  it("без заголовка подписи → 400", async () => {
    const { order, deps } = await paidSession();
    const { payload } = signedEvent(order.stripeSessionId!);
    expect((await handleStripeWebhook(payload, null, deps)).status).toBe(400);
  });

  it("повтор того же события пропускается и не меняет оплаченный заказ", async () => {
    let now = new Date("2026-12-16T15:00:00Z");
    const shop = setup(() => now);
    await fillCart(shop);
    await shop.checkout.createLink(shop.conversationId);
    const order = await payLatest(shop);
    const deps = {
      checkout: shop.checkout,
      orders: shop.orders,
      webhookSecret: WEBHOOK_SECRET,
    };
    const { payload, signature } = signedEvent(order.stripeSessionId!);
    await handleStripeWebhook(payload, signature, deps);
    now = new Date("2026-12-16T18:00:00Z");
    const retrieveCalls = shop.stripe.retrieveCalls;
    const second = await handleStripeWebhook(payload, signature, deps);
    expect(await second.json()).toEqual({ received: true, duplicate: true });
    expect(shop.stripe.retrieveCalls).toBe(retrieveCalls);
    expect(shop.orders.byId(order.id)!.paidAt).toBe("2026-12-16T15:00:00.000Z");
  });

  it("одновременная доставка одного события: заказ оплачен один раз", async () => {
    const { shop, order, deps } = await paidSession();
    const { payload, signature } = signedEvent(order.stripeSessionId!);
    const responses = await Promise.all([
      handleStripeWebhook(payload, signature, deps),
      handleStripeWebhook(payload, signature, deps),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(shop.orders.byId(order.id)!.status).toBe("paid");
    expect(shop.orders.hasPaidOrder(shop.conversationId)).toBe(true);
  });

  it("страница успеха раньше вебхука: вебхук потом ничего не меняет", async () => {
    let now = new Date("2026-12-16T15:00:00Z");
    const shop = setup(() => now);
    await fillCart(shop);
    await shop.checkout.createLink(shop.conversationId);
    const order = await payLatest(shop);
    // страница успеха
    expect(
      await shop.checkout.fulfillCheckout(order.stripeSessionId!),
    ).toMatchObject({
      status: "paid",
      justPaid: true,
    });
    // клиент уже собирает новую корзину, а вебхук приходит позже
    now = new Date("2026-12-16T15:05:00Z");
    await shop.cart.add(shop.conversationId, {
      sku: "magsafe-charger-1m",
      colorId: "white",
      quantity: 1,
    });
    const { payload, signature } = signedEvent(order.stripeSessionId!);
    const response = await handleStripeWebhook(payload, signature, {
      checkout: shop.checkout,
      orders: shop.orders,
      webhookSecret: WEBHOOK_SECRET,
    });
    expect(response.status).toBe(200);
    expect(shop.orders.byId(order.id)!.paidAt).toBe("2026-12-16T15:00:00.000Z");
    expect(shop.carts.get(shop.conversationId).items).toHaveLength(1);
  });

  it("другие события принимаются и не трогают заказы", async () => {
    const { shop, order, deps } = await paidSession();
    const { payload, signature } = signedEvent(
      order.stripeSessionId!,
      "evt_x",
      "checkout.session.expired",
    );
    const response = await handleStripeWebhook(payload, signature, deps);
    expect(await response.json()).toEqual({
      received: true,
      ignored: "checkout.session.expired",
    });
    expect(shop.orders.byId(order.id)!.status).toBe("pending");
  });

  it("сбой обработки → 500 (Stripe повторит), событие не отмечено", async () => {
    const { shop, order } = await paidSession();
    const { payload, signature } = signedEvent(order.stripeSessionId!);
    const response = await handleStripeWebhook(payload, signature, {
      checkout: {
        fulfillCheckout: async () => {
          throw new Error("Stripe недоступен");
        },
      },
      orders: shop.orders,
      webhookSecret: WEBHOOK_SECRET,
    });
    expect(response.status).toBe(500);
    expect(shop.orders.isEventProcessed("evt_test_1")).toBe(false);
  });

  it("без STRIPE_WEBHOOK_SECRET → 500", async () => {
    const { shop, order } = await paidSession();
    const { payload, signature } = signedEvent(order.stripeSessionId!);
    const response = await handleStripeWebhook(payload, signature, {
      checkout: shop.checkout,
      orders: shop.orders,
      webhookSecret: undefined,
    });
    expect(response.status).toBe(500);
  });
});
