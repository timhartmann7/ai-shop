import { describe, expect, it } from "vitest";
import { Money } from "./money";
import { Product } from "./product";
import { ProductVariant } from "./product-variant";

function makeProduct(variants: ProductVariant[]): Product {
  return new Product({
    id: "iphone-test",
    slug: "iphone-test-slug",
    category: "iphone",
    name: "iPhone Test",
    tagline: "Тестовый телефон.",
    description: "Телефон для тестов.",
    specs: [{ label: "Чип", value: "A20" }],
    colors: [
      { id: "black", name: "Чёрный", original: "Black", hex: "#000000" },
      { id: "white", name: "Белый", original: "White", hex: "#ffffff" },
    ],
    variants,
  });
}

const variant = (sku: string, cents: number, inStock: boolean) =>
  new ProductVariant(sku, sku, new Money(cents, "USD"), inStock);

describe("Product", () => {
  it("startingPrice() возвращает самую низкую цену среди вариантов", () => {
    const product = makeProduct([
      variant("iphone-test-512gb", 139900, true),
      variant("iphone-test-256gb", 119900, true),
      variant("iphone-test-1tb", 179900, false),
    ]);
    expect(product.startingPrice().cents).toBe(119900);
  });

  it("startingPrice() учитывает и варианты не в наличии", () => {
    const product = makeProduct([
      variant("iphone-test-256gb", 119900, false),
      variant("iphone-test-512gb", 139900, true),
    ]);
    expect(product.startingPrice().cents).toBe(119900);
  });

  it("isAvailable() истинно, если в наличии хотя бы один вариант", () => {
    const product = makeProduct([
      variant("iphone-test-256gb", 119900, false),
      variant("iphone-test-512gb", 139900, true),
    ]);
    expect(product.isAvailable()).toBe(true);
  });

  it("isAvailable() ложно, если нет в наличии ни одного варианта", () => {
    const product = makeProduct([variant("iphone-test-256gb", 119900, false)]);
    expect(product.isAvailable()).toBe(false);
  });

  it("colorImage() строит путь по slug и id цвета", () => {
    const product = makeProduct([variant("iphone-test-256gb", 119900, true)]);
    expect(product.colorImage("white")).toBe(
      "/products/iphone-test-slug/white.webp",
    );
  });

  it("colorImage() падает на неизвестном цвете", () => {
    const product = makeProduct([variant("iphone-test-256gb", 119900, true)]);
    expect(() => product.colorImage("gold")).toThrow(/нет цвета gold/);
  });

  it("не создаётся без вариантов", () => {
    expect(() => makeProduct([])).toThrow(/хотя бы один цвет и один вариант/);
  });
});
