import { describe, expect, it } from "vitest";
import { testShop } from "./testing/fake-stripe";

describe("OrderRepository", () => {
  it("markPaid переводит pending → paid один раз: второй вызов ничего не делает", async () => {
    const shop = testShop();
    const { id } = shop.conversations.findOrCreate("web", "v");
    const order = shop.orders.createPending(id, await shop.cart.view(id));
    let cleared = 0;
    expect(shop.orders.markPaid(order.id, () => (cleared += 1))).toBe(true);
    expect(shop.orders.markPaid(order.id, () => (cleared += 1))).toBe(false);
    expect(cleared).toBe(1);
    expect(shop.orders.byId(order.id)).toMatchObject({
      number: "ORC-000001",
      status: "paid",
    });
  });

  it("сбой в очистке корзины откатывает оплату заказа целиком", async () => {
    const shop = testShop();
    const { id } = shop.conversations.findOrCreate("web", "v");
    const order = shop.orders.createPending(id, await shop.cart.view(id));
    expect(() =>
      shop.orders.markPaid(order.id, () => {
        throw new Error("сбой");
      }),
    ).toThrow("сбой");
    expect(shop.orders.byId(order.id)!.status).toBe("pending");
  });

  it("событие Stripe отмечается один раз", () => {
    const shop = testShop();
    expect(shop.orders.recordEvent("evt_1", "checkout.session.completed")).toBe(
      true,
    );
    expect(shop.orders.recordEvent("evt_1", "checkout.session.completed")).toBe(
      false,
    );
    expect(shop.orders.isEventProcessed("evt_1")).toBe(true);
  });
});
