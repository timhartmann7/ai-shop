import type { InferToolInput, InferToolOutput, Tool } from "ai";
import { describe, expect, it } from "vitest";
import { catalog } from "@/catalog";
import { testShop } from "@/checkout/testing/fake-stripe";
import { createAgentTools } from ".";

function setup() {
  const shop = testShop();
  const { conversations, cart, checkout } = shop;
  const conversation = conversations.findOrCreate("web", "visitor");
  const tools = createAgentTools({
    catalog,
    conversations,
    cart,
    checkout,
    conversationId: conversation.id,
  });
  return { tools, conversations, conversationId: conversation.id, shop };
}

const options = { toolCallId: "call-1", messages: [], context: {} };

/** Выполнить инструмент и получить его результат с точным типом. */
async function run<T extends Tool>(
  definition: T,
  input: InferToolInput<T>,
): Promise<InferToolOutput<T>> {
  return (await definition.execute!(input, options)) as InferToolOutput<T>;
}

describe("show_product_photo", () => {
  it("возвращает фото, название, цвет и цену из каталога", async () => {
    const { tools } = setup();
    const result = await tools.show_product_photo.execute!(
      { productId: "macbook-air-13", colorId: "sky-blue" },
      options,
    );
    const product = (await catalog.all()).find(
      (p) => p.id === "macbook-air-13",
    )!;
    expect(result).toEqual({
      ok: true,
      productId: "macbook-air-13",
      name: product.name,
      colorId: "sky-blue",
      colorName: "Небесно-голубой",
      imageUrl: "/products/macbook-air-13/sky-blue.webp",
      href: "/product/macbook-air-13",
      price: product.startingPrice().format(),
      priceFrom: true,
      inStock: true,
    });
  });

  it("у товара с одной ценой не пишет «от»", async () => {
    const { tools } = setup();
    const result = await tools.show_product_photo.execute!(
      { productId: "usb-c-20w-power-adapter", colorId: "white" },
      options,
    );
    expect(result).toMatchObject({ ok: true, priceFrom: false });
  });

  it("на неизвестный товар отвечает ошибкой", async () => {
    const { tools } = setup();
    const result = await tools.show_product_photo.execute!(
      { productId: "iphone-99", colorId: "black" },
      options,
    );
    expect(result).toEqual({
      ok: false,
      error: "В каталоге нет товара с id «iphone-99».",
    });
  });

  it("на неизвестный цвет отвечает ошибкой и списком цветов", async () => {
    const { tools } = setup();
    const result = await tools.show_product_photo.execute!(
      { productId: "iphone-duo", colorId: "gold" },
      options,
    );
    expect(result).toMatchObject({
      ok: false,
      availableColors: [
        { id: "night-sky", name: "Ночное небо" },
        { id: "star-white", name: "Звёздный белый" },
      ],
    });
  });

  it("схема не принимает вход без colorId", async () => {
    const { tools } = setup();
    const schema = tools.show_product_photo.inputSchema as unknown as {
      safeParse(value: unknown): { success: boolean };
    };
    expect(schema.safeParse({ productId: "iphone-17" }).success).toBe(false);
  });
});

describe("handoff_to_manager", () => {
  it("переводит разговор в handoff с причиной и описанием", async () => {
    const { tools, conversations, conversationId } = setup();
    const result = await tools.handoff_to_manager.execute!(
      { reason: "return", summary: "Хочет вернуть телефон" },
      options,
    );
    expect(result).toEqual({
      ok: true,
      replyToCustomer: "Передаю разговор менеджеру, он ответит здесь же.",
    });
    expect(conversations.byId(conversationId)).toMatchObject({
      status: "handoff",
      handoffReason: "return",
      handoffSummary: "Хочет вернуть телефон",
    });
  });

  it("схема принимает только известные причины", () => {
    const { tools } = setup();
    const schema = tools.handoff_to_manager.inputSchema as unknown as {
      safeParse(value: unknown): { success: boolean };
    };
    expect(schema.safeParse({ reason: "refund", summary: "x" }).success).toBe(
      false,
    );
    expect(schema.safeParse({ reason: "human", summary: "" }).success).toBe(
      false,
    );
    expect(
      schema.safeParse({ reason: "human", summary: "Просит человека" }).success,
    ).toBe(true);
  });
});

describe("инструменты корзины", () => {
  it("в схемах инструментов нет полей цены и суммы: модель передаёт только идентификаторы", () => {
    const { tools } = setup();
    const allowed: Record<string, string[]> = {
      show_product_photo: ["productId", "colorId"],
      handoff_to_manager: ["reason", "summary"],
      add_to_cart: ["sku", "colorId", "quantity"],
      remove_from_cart: ["sku", "colorId", "quantity"],
      view_cart: [],
      set_delivery: ["method"],
      apply_promo_code: ["code"],
      create_checkout_link: [],
    };
    for (const [name, definition] of Object.entries(tools)) {
      const schema = definition.inputSchema as unknown as {
        shape: Record<string, unknown>;
      };
      const fields = Object.keys(schema.shape);
      expect(fields, name).toEqual(allowed[name]);
      for (const field of fields) {
        expect(field, `${name}.${field}`).not.toMatch(
          /price|amount|total|^sum$|cents?$|cost|discount/i,
        );
      }
    }
  });

  it("add_to_cart кладёт позицию и возвращает корзину, посчитанную кодом", async () => {
    const { tools, shop, conversationId } = setup();
    const result = await run(tools.add_to_cart, {
      sku: "iphone-18-pro-256gb",
      colorId: "black",
      quantity: 1,
    });
    expect(result).toEqual({
      ok: true,
      cart: {
        items: [
          {
            sku: "iphone-18-pro-256gb",
            colorId: "black",
            title: "iPhone 18 Pro, 256 ГБ, Чёрный",
            quantity: 1,
            unitPrice: "$1 199",
            lineTotal: "$1 199",
          },
        ],
        subtotal: "$1 199",
        delivery: "не выбрана — спросите клиента, как доставить",
        total: "$1 199",
        totalNote: "Итог без доставки: способ доставки не выбран.",
      },
    });
    expect(shop.carts.get(conversationId).items).toEqual([
      { sku: "iphone-18-pro-256gb", colorId: "black", quantity: 1 },
    ]);
  });

  it("чехол к iPhone получает скидку по акции, итог — со скидкой", async () => {
    const { tools } = setup();
    await run(tools.add_to_cart, {
      sku: "iphone-18-pro-256gb",
      colorId: "black",
      quantity: 1,
    });
    const result = await run(tools.add_to_cart, {
      sku: "iphone-18-pro-silicone-case-pro",
      colorId: "black",
      quantity: 1,
    });
    expect(result.ok && result.cart.items[1]).toMatchObject({
      discount: "−$7,35 на 1 шт. по акции «аксессуар −15% при iPhone»",
      lineTotal: "$41,65",
    });
    expect(result.ok && result.cart.total).toBe("$1 240,65");
  });

  it("«нет в наличии» не кладётся: ошибка с вариантами в наличии", async () => {
    const { tools, shop, conversationId } = setup();
    const result = await run(tools.add_to_cart, {
      sku: "iphone-duo-2tb",
      colorId: "night-sky",
      quantity: 1,
    });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(/нет в наличии/);
    expect(!result.ok && result.error).toMatch(
      /iphone-duo-1tb \(1 ТБ\) — \$2 599/,
    );
    expect(shop.carts.get(conversationId).items).toEqual([]);
  });

  it("неверный sku, id товара вместо sku и чужой цвет — ошибки текстом", async () => {
    const { tools } = setup();
    const unknown = await run(tools.add_to_cart, {
      sku: "iphone-99",
      colorId: "black",
      quantity: 1,
    });
    expect(unknown).toEqual({
      ok: false,
      error: "В каталоге нет варианта с sku «iphone-99».",
    });
    const productId = await run(tools.add_to_cart, {
      sku: "iphone-17",
      colorId: "sage",
      quantity: 1,
    });
    expect(!productId.ok && productId.error).toMatch(
      /нужен sku варианта.*iphone-17-256gb/,
    );
    const color = await run(tools.add_to_cart, {
      sku: "iphone-17-256gb",
      colorId: "gold",
      quantity: 1,
    });
    expect(!color.ok && color.error).toMatch(
      /нет цвета «gold».*Шалфей \(sage\)/,
    );
  });

  it("количество одной позиции — не больше 10", async () => {
    const { tools } = setup();
    await run(tools.add_to_cart, {
      sku: "usb-c-20w-power-adapter",
      colorId: "white",
      quantity: 9,
    });
    const result = await run(tools.add_to_cart, {
      sku: "usb-c-20w-power-adapter",
      colorId: "white",
      quantity: 2,
    });
    expect(!result.ok && result.error).toMatch(/не больше 10.*уже 9/);
  });

  it("remove_from_cart уменьшает количество или убирает позицию целиком", async () => {
    const { tools, shop, conversationId } = setup();
    await run(tools.add_to_cart, {
      sku: "magsafe-charger-1m",
      colorId: "white",
      quantity: 3,
    });
    await run(tools.remove_from_cart, {
      sku: "magsafe-charger-1m",
      colorId: "white",
      quantity: 1,
    });
    expect(shop.carts.get(conversationId).items[0]!.quantity).toBe(2);
    const removed = await run(tools.remove_from_cart, {
      sku: "magsafe-charger-1m",
      colorId: "white",
    });
    expect(removed.ok && removed.cart.items).toEqual([]);
    const missing = await run(tools.remove_from_cart, {
      sku: "magsafe-charger-1m",
      colorId: "white",
    });
    expect(missing.ok).toBe(false);
  });

  it("set_delivery: курьер бесплатно от $99; экспресс в выходной — ошибка", async () => {
    const { tools } = setup();
    await run(tools.add_to_cart, {
      sku: "usb-c-20w-power-adapter",
      colorId: "white",
      quantity: 1,
    });
    const courier = await run(tools.set_delivery, { method: "courier" });
    expect(courier.ok && courier.cart).toMatchObject({
      delivery: "Курьер по городу: $9",
      total: "$28",
    });

    const weekend = testShop({ now: () => new Date("2026-12-19T15:00:00Z") });
    const { id } = weekend.conversations.findOrCreate("web", "w");
    const weekendTools = createAgentTools({
      catalog,
      conversations: weekend.conversations,
      cart: weekend.cart,
      checkout: weekend.checkout,
      conversationId: id,
    });
    const express = await run(weekendTools.set_delivery, { method: "express" });
    expect(!express.ok && express.error).toMatch(/недоступен.*по будням/);
  });

  it("apply_promo_code: ORCHARD10 от $100 — −$10; меньше — причина отказа", async () => {
    const { tools } = setup();
    await run(tools.add_to_cart, {
      sku: "usb-c-20w-power-adapter",
      colorId: "white",
      quantity: 1,
    });
    const small = await run(tools.apply_promo_code, { code: "orchard10" });
    expect(small).toEqual({
      ok: false,
      error: "ORCHARD10 действует на заказ от $100 (товары после скидок).",
    });
    await run(tools.add_to_cart, {
      sku: "iphone-17-256gb",
      colorId: "sage",
      quantity: 1,
    });
    const applied = await run(tools.apply_promo_code, { code: "orchard10" });
    expect(applied.ok && applied.cart.promo).toEqual({
      code: "ORCHARD10",
      applied: true,
      discount: "−$10",
    });
  });

  it("create_checkout_link: без доставки — ошибка; модель не видит ссылку", async () => {
    const { tools } = setup();
    await run(tools.add_to_cart, {
      sku: "iphone-17-256gb",
      colorId: "sage",
      quantity: 1,
    });
    const noDelivery = await run(tools.create_checkout_link, {});
    expect(noDelivery).toMatchObject({ ok: false, code: "no-delivery" });

    await run(tools.set_delivery, { method: "pickup" });
    const link = await run(tools.create_checkout_link, {});
    expect(link).toMatchObject({ ok: true, total: "$929" });
    const forModel = await tools.create_checkout_link.toModelOutput!({
      toolCallId: "call-1",
      input: {},
      output: link,
    });
    expect(JSON.stringify(forModel)).not.toMatch(/https?:|stripe\.com/);
    expect(forModel).toMatchObject({
      type: "json",
      value: { ok: true, orderNumber: "ORC-000001", total: "$929" },
    });
  });
});
