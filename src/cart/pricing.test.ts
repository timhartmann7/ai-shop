import { describe, expect, it } from "vitest";
import { catalog } from "@/catalog";
import type { Category } from "@/domain/category";
import { Money } from "@/domain/money";
import { Product } from "@/domain/product";
import { ProductVariant } from "@/domain/product-variant";
import {
  isExpressAvailable,
  priceCart,
  type CartItemInput,
  type DeliveryMethod,
  type PricingInput,
} from "./pricing";

/** Искусственный товар с одной ценой — чтобы проверять пограничные суммы, которых нет в каталоге. */
function product(
  id: string,
  category: Category,
  priceCents: number,
  inStock = true,
) {
  return new Product({
    id,
    slug: id,
    category,
    name: `Товар ${id}`,
    tagline: "",
    description: "",
    specs: [],
    colors: [{ id: "white", name: "Белый", original: "White", hex: "#fff" }],
    variants: [
      new ProductVariant(id, "Стандарт", new Money(priceCents, "USD"), inStock),
    ],
  });
}

const item = (sku: string, quantity = 1, colorId = "white"): CartItemInput => ({
  sku,
  colorId,
  quantity,
});

function price(
  products: readonly Product[],
  items: CartItemInput[],
  options: Partial<PricingInput> = {},
) {
  return priceCart({
    items,
    products,
    delivery: null,
    promoCode: null,
    hasPaidOrder: false,
    ...options,
  });
}

describe("priceCart: позиции", () => {
  it("берёт цену, название, цвет и фото из каталога", async () => {
    const products = await catalog.all();
    const result = price(products, [item("iphone-18-pro-256gb", 1, "black")]);
    expect(result.lines).toEqual([
      expect.objectContaining({
        sku: "iphone-18-pro-256gb",
        colorId: "black",
        productId: "iphone-18-pro",
        productName: "iPhone 18 Pro",
        variantLabel: "256 ГБ",
        colorName: "Чёрный",
        imageUrl: "/products/iphone-18-pro/black.webp",
        quantity: 1,
        unitPriceCents: 119900,
        discountCents: 0,
        totalCents: 119900,
      }),
    ]);
    expect(result.subtotalCents).toBe(119900);
    expect(result.totalCents).toBe(119900);
    expect(result.itemCount).toBe(1);
  });

  it("умножает цену на количество и считает единицы для счётчика", () => {
    const result = price([product("a", "mac", 10000)], [item("a", 3)]);
    expect(result.lines[0]!.totalCents).toBe(30000);
    expect(result.itemCount).toBe(3);
  });

  it("пустая корзина — итог 0", () => {
    const result = price([], []);
    expect(result).toMatchObject({
      lines: [],
      itemCount: 0,
      subtotalCents: 0,
      totalCents: 0,
      delivery: null,
      promo: null,
    });
  });

  it("неизвестный sku, неизвестный цвет и «нет в наличии» не входят в итог", async () => {
    const products = await catalog.all();
    const result = price(products, [
      item("iphone-0-pro", 1, "black"),
      item("iphone-18-pro-256gb", 1, "pink"),
      item("iphone-duo-2tb", 1, "night-sky"),
      item("iphone-17-256gb", 1, "sage"),
    ]);
    expect(result.lines.map((line) => line.sku)).toEqual(["iphone-17-256gb"]);
    expect(result.unavailable).toEqual([
      expect.objectContaining({
        sku: "iphone-0-pro",
        reason: "товара больше нет в каталоге",
      }),
      expect.objectContaining({
        sku: "iphone-18-pro-256gb",
        reason: "такого цвета у товара нет",
      }),
      expect.objectContaining({
        sku: "iphone-duo-2tb",
        reason: "нет в наличии",
      }),
    ]);
    expect(result.totalCents).toBe(92900);
  });
});

describe("priceCart: аксессуар −15% при iPhone в заказе", () => {
  it("iPhone 18 Pro + силиконовый чехол: $49 → скидка $7,35", async () => {
    const products = await catalog.all();
    const result = price(products, [
      item("iphone-18-pro-256gb", 1, "black"),
      item("iphone-18-pro-silicone-case-pro", 1, "black"),
    ]);
    const caseLine = result.lines[1]!;
    expect(caseLine.discountCents).toBe(735);
    expect(caseLine.totalCents).toBe(4165);
    expect(result.itemDiscountCents).toBe(735);
    expect(result.goodsCents).toBe(119900 + 4165);
    expect(result.totalCents).toBe(124065);
  });

  it("без iPhone в заказе скидки нет", async () => {
    const products = await catalog.all();
    const result = price(products, [
      item("macbook-air-13-m5-16gb-512gb", 1, "sky-blue"),
      item("iphone-18-pro-silicone-case-pro", 1, "black"),
    ]);
    expect(result.itemDiscountCents).toBe(0);
    expect(result.lines.every((line) => line.discountCents === 0)).toBe(true);
  });

  it("скидка на одну единицу самого дорогого аксессуара", () => {
    const products = [
      product("phone", "iphone", 80000),
      product("cable", "accessories", 1900),
      product("charger", "accessories", 4900),
    ];
    const result = price(products, [
      item("phone"),
      item("cable", 2),
      item("charger", 3),
    ]);
    const charger = result.lines.find((line) => line.sku === "charger")!;
    const cable = result.lines.find((line) => line.sku === "cable")!;
    expect(charger.discountCents).toBe(735);
    expect(charger.totalCents).toBe(4900 * 3 - 735);
    expect(cable.discountCents).toBe(0);
    expect(result.itemDiscountCents).toBe(735);
  });

  it("при равной цене скидку получает аксессуар, добавленный раньше", () => {
    const products = [
      product("phone", "iphone", 80000),
      product("case-a", "accessories", 4900),
      product("case-b", "accessories", 4900),
    ];
    const result = price(products, [
      item("phone"),
      item("case-b"),
      item("case-a"),
    ]);
    expect(
      result.lines.find((line) => line.sku === "case-b")!.discountCents,
    ).toBe(735);
    expect(
      result.lines.find((line) => line.sku === "case-a")!.discountCents,
    ).toBe(0);
  });

  it("скидка округляется до цента вверх, в пользу клиента", () => {
    const products = [
      product("phone", "iphone", 80000),
      product("odd", "accessories", 1999),
    ];
    // 15% от $19,99 = $2,9985 → $3,00
    const result = price(products, [item("phone"), item("odd")]);
    expect(result.lines[1]!.discountCents).toBe(300);
  });

  it("аксессуар «нет в наличии» в акции не участвует", async () => {
    const products = await catalog.all();
    const result = price(products, [
      item("iphone-17-256gb", 1, "sage"),
      item("usb-c-power-adapter-140w"),
      item("usb-c-20w-power-adapter"),
    ]);
    expect(result.unavailable.map((line) => line.sku)).toEqual([
      "usb-c-power-adapter-140w",
    ]);
    expect(
      result.lines.find((line) => line.sku === "usb-c-20w-power-adapter")!
        .discountCents,
    ).toBe(285);
  });
});

describe("priceCart: доставка", () => {
  const cheap = (cents: number, delivery: DeliveryMethod) =>
    price([product("x", "accessories", cents)], [item("x")], { delivery });

  it("доставка не выбрана — итог без доставки", () => {
    const result = price([product("x", "mac", 5000)], [item("x")]);
    expect(result.delivery).toBeNull();
    expect(result.totalCents).toBe(5000);
  });

  it("курьер: $9 при товарах меньше $99", () => {
    const result = cheap(9899, "courier");
    expect(result.delivery).toMatchObject({
      method: "courier",
      priceCents: 900,
      freeByThreshold: false,
      needsAddress: true,
    });
    expect(result.totalCents).toBe(9899 + 900);
  });

  it("курьер: бесплатно ровно от $99", () => {
    const result = cheap(9900, "courier");
    expect(result.delivery).toMatchObject({
      priceCents: 0,
      freeByThreshold: true,
    });
    expect(result.totalCents).toBe(9900);
  });

  it("в другой город: $15 при товарах меньше $299, бесплатно ровно от $299", () => {
    expect(cheap(29899, "intercity").delivery?.priceCents).toBe(1500);
    expect(cheap(29899, "intercity").totalCents).toBe(29899 + 1500);
    expect(cheap(29900, "intercity").delivery?.priceCents).toBe(0);
  });

  it("экспресс всегда $19, самовывоз всегда $0 и без адреса", () => {
    expect(cheap(500000, "express").delivery?.priceCents).toBe(1900);
    expect(cheap(100, "pickup").delivery).toMatchObject({
      priceCents: 0,
      freeByThreshold: false,
      needsAddress: false,
    });
  });

  it("порог сравнивается с суммой товаров после скидки по акции", () => {
    // $90 + аксессуар $10 → со скидкой $8,50: товары $98,50 < $99 → курьер платный
    const products = [
      product("phone", "iphone", 9000),
      product("acc", "accessories", 1000),
    ];
    const result = price(products, [item("phone"), item("acc")], {
      delivery: "courier",
    });
    expect(result.subtotalCents).toBe(10000);
    expect(result.goodsCents).toBe(9850);
    expect(result.delivery?.priceCents).toBe(900);
    expect(result.totalCents).toBe(9850 + 900);
  });
});

describe("priceCart: промокод ORCHARD10", () => {
  const order = (cents: number, options: Partial<PricingInput> = {}) =>
    price([product("x", "mac", cents)], [item("x")], {
      promoCode: "ORCHARD10",
      ...options,
    });

  it("−$10 при заказе ровно от $100", () => {
    const result = order(10000);
    expect(result.promo).toEqual({
      code: "ORCHARD10",
      applied: true,
      discountCents: 1000,
    });
    expect(result.totalCents).toBe(9000);
  });

  it("не применяется к заказу меньше $100", () => {
    const result = order(9999);
    expect(result.promo).toMatchObject({ applied: false });
    expect(
      result.promo && !result.promo.applied && result.promo.reason,
    ).toMatch(/от \$100/);
    expect(result.totalCents).toBe(9999);
  });

  it("порог — товары после скидки по акции", () => {
    // $95 + аксессуар $6 → $5,10: товары $100,10 — промокод проходит; аксессуар $5 → $4,25: $99,25 — нет
    const ok = price(
      [product("phone", "iphone", 9500), product("acc", "accessories", 600)],
      [item("phone"), item("acc")],
      { promoCode: "ORCHARD10" },
    );
    expect(ok.goodsCents).toBe(10010);
    expect(ok.promo?.applied).toBe(true);
    const no = price(
      [product("phone", "iphone", 9500), product("acc", "accessories", 500)],
      [item("phone"), item("acc")],
      { promoCode: "ORCHARD10" },
    );
    expect(no.goodsCents).toBe(9925);
    expect(no.promo?.applied).toBe(false);
  });

  it("не применяется, если у покупателя уже есть оплаченный заказ", () => {
    const result = order(50000, { hasPaidOrder: true });
    expect(result.promo).toMatchObject({ applied: false });
    expect(result.totalCents).toBe(50000);
  });

  it("регистр и пробелы не важны; чужой код не применяется", () => {
    expect(order(50000, { promoCode: "  orchard10 " }).promo?.applied).toBe(
      true,
    );
    const fake = order(50000, { promoCode: "FREE100" });
    expect(fake.promo).toMatchObject({ code: "FREE100", applied: false });
    expect(fake.totalCents).toBe(50000);
  });

  it("промокод не делает доставку платной: порог доставки — до промокода", () => {
    // товары $105, −$10 промокод: по порогу $99 доставка всё равно бесплатна
    const result = order(10500, { delivery: "courier" });
    expect(result.delivery?.priceCents).toBe(0);
    expect(result.totalCents).toBe(9500);
  });

  it("итог: товары − скидки − промокод + доставка", async () => {
    const products = await catalog.all();
    const result = price(
      products,
      [
        item("iphone-17e-256gb", 1, "white"),
        item("iphone-18-pro-clear-case-pro", 2, "clear"),
      ],
      { delivery: "express", promoCode: "ORCHARD10" },
    );
    // 699 + 2×49 − 7,35 − 10 + 19
    expect(result.totalCents).toBe(69900 + 9800 - 735 - 1000 + 1900);
  });
});

describe("isExpressAvailable", () => {
  const tz = "America/New_York";

  it("по будням до 15:00 по времени магазина", () => {
    // среда 16 декабря 2026, 14:59 в Нью-Йорке = 19:59 UTC
    expect(isExpressAvailable(new Date("2026-12-16T19:59:00Z"), tz)).toBe(true);
    expect(isExpressAvailable(new Date("2026-12-16T20:00:00Z"), tz)).toBe(
      false,
    );
  });

  it("в выходные недоступен", () => {
    // суббота 19 декабря 2026, 10:00 в Нью-Йорке
    expect(isExpressAvailable(new Date("2026-12-19T15:00:00Z"), tz)).toBe(
      false,
    );
    expect(isExpressAvailable(new Date("2026-12-20T15:00:00Z"), tz)).toBe(
      false,
    );
  });

  it("считает по часовому поясу магазина, а не сервера", () => {
    // 02:00 UTC четверга — в Нью-Йорке ещё среда 21:00
    expect(isExpressAvailable(new Date("2026-12-17T02:00:00Z"), tz)).toBe(
      false,
    );
    expect(
      isExpressAvailable(new Date("2026-12-17T02:00:00Z"), "Asia/Tokyo"),
    ).toBe(true);
  });
});
