import { describe, expect, it } from "vitest";
import { FakeStripe, testShop } from "@/checkout/testing/fake-stripe";
import { shopContext } from "./shop-context";

describe("shopContext", () => {
  it("без корзины и заказов", async () => {
    const shop = testShop();
    const { id } = shop.conversations.findOrCreate("web", "v");
    expect(shopContext(await shop.cart.view(id), [], "America/New_York")).toBe(
      "Корзина клиента сейчас пуста. Заказов у клиента пока нет.",
    );
  });

  it("новый оплаченный заказ — главный, старая неоплаченная ссылка помечена как заменённая", async () => {
    const stripe = new FakeStripe();
    const shop = testShop({ stripe });
    const { id } = shop.conversations.findOrCreate("web", "v");
    await shop.cart.add(id, {
      sku: "iphone-17-256gb",
      colorId: "sage",
      quantity: 1,
    });
    await shop.cart.setDelivery(id, "courier");
    await shop.checkout.createLink(id);
    await shop.cart.setDelivery(id, "pickup");
    await shop.checkout.createLink(id);
    const paid = shop.orders.latest(id)!;
    stripe.pay(paid.stripeSessionId!);

    // сначала заказы: подтверждённая оплата очищает корзину
    const orders = await shop.checkout.ordersForAgent(id);
    const text = shopContext(
      await shop.cart.view(id),
      orders,
      "America/New_York",
    );
    expect(text).toBe(
      "Корзина клиента сейчас пуста. Заказы клиента по данным магазина (это факт, он важнее истории разговора), новые первыми: " +
        "ORC-000002 — ОПЛАЧЕН 16 декабря в 10:00 по времени магазина, $929: iPhone 17, 256 ГБ, Шалфей × 1; " +
        "ORC-000001 — не оплачен и больше не нужен: его ссылку заменил более новый заказ.",
    );
  });
});
