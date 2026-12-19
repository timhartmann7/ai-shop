import { describe, expect, it } from "vitest";
import { testShop } from "@/checkout/testing/fake-stripe";
import { handleCartGet, handleCartPost } from "./cart-handler";

const VISITOR = "0b9c8a7e-6d5f-4e3a-9b2c-1d0e9f8a7b6c";

async function setup() {
  const shop = testShop();
  const { id } = shop.conversations.findOrCreate("web", VISITOR);
  await shop.cart.add(id, {
    sku: "iphone-18-pro-256gb",
    colorId: "black",
    quantity: 1,
  });
  await shop.cart.add(id, {
    sku: "iphone-18-pro-silicone-case-pro",
    colorId: "black",
    quantity: 1,
  });
  return { shop, conversationId: id, deps: shop };
}

describe("GET /api/cart", () => {
  it("без cookie и без разговора — пустая корзина, разговор не создаётся", async () => {
    const shop = testShop();
    expect((await handleCartGet(undefined, shop)).itemCount).toBe(0);
    expect((await handleCartGet(VISITOR, shop)).lines).toEqual([]);
    expect(shop.conversations.find("web", VISITOR)).toBeUndefined();
  });

  it("позиции с фото, скидкой и итогом в формате витрины", async () => {
    const { deps } = await setup();
    const cart = await handleCartGet(VISITOR, deps);
    expect(cart).toMatchObject({
      itemCount: 2,
      subtotal: "$1 248",
      itemDiscount: "−$7,35",
      delivery: null,
      total: "$1 240,65",
      totalCents: 124065,
    });
    expect(cart.lines[0]).toMatchObject({
      name: "iPhone 18 Pro",
      color: "Чёрный",
      imageUrl: "/products/iphone-18-pro/black.webp",
      discount: null,
    });
    expect(cart.lines[1]).toMatchObject({
      discount: "−$7,35",
      total: "$41,65",
    });
  });
});

describe("POST /api/cart", () => {
  it("убирает позицию; без iPhone скидка на чехол пропадает", async () => {
    const { deps } = await setup();
    const response = await handleCartPost(
      VISITOR,
      { action: "remove", sku: "iphone-18-pro-256gb", colorId: "black" },
      deps,
    );
    const { cart } = (await response.json()) as {
      cart: Awaited<ReturnType<typeof handleCartGet>>;
    };
    expect(cart.itemCount).toBe(1);
    expect(cart.lines[0]!.discount).toBeNull();
    expect(cart.total).toBe("$49");
  });

  it("выбирает доставку и отдаёт ссылку на оплату", async () => {
    const { deps } = await setup();
    const delivery = await handleCartPost(
      VISITOR,
      { action: "delivery", method: "courier" },
      deps,
    );
    expect(
      ((await delivery.json()) as { cart: { delivery: unknown } }).cart
        .delivery,
    ).toEqual({
      method: "courier",
      name: "Курьер по городу",
      price: "$0",
      free: true,
    });
    const checkout = await handleCartPost(
      VISITOR,
      { action: "checkout" },
      deps,
    );
    expect(checkout.status).toBe(200);
    expect(await checkout.json()).toEqual({
      url: expect.stringContaining("checkout.stripe.com"),
    });
  });

  it("оплата без доставки — 409 с текстом для клиента", async () => {
    const { deps } = await setup();
    const response = await handleCartPost(
      VISITOR,
      { action: "checkout" },
      deps,
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Выберите способ доставки.",
    });
  });

  it("битый запрос — 400", async () => {
    const { deps } = await setup();
    const response = await handleCartPost(
      VISITOR,
      { action: "delivery", method: "teleport" },
      deps,
    );
    expect(response.status).toBe(400);
  });
});
