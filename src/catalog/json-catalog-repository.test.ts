import { describe, expect, it } from "vitest";
import catalogJson from "../../data/catalog.json";
import { JsonCatalogRepository } from "./json-catalog-repository";

/** Свежая копия настоящего каталога, которую тест может портить. */
function catalogCopy(): typeof catalogJson {
  return structuredClone(catalogJson);
}

describe("JsonCatalogRepository", () => {
  it("принимает настоящий data/catalog.json", async () => {
    const products = await new JsonCatalogRepository(catalogJson).findAll();
    expect(products).toHaveLength(23);
    expect(products[0]?.variants[0]?.price.currency).toBe("USD");
  });

  it("падает с понятной ошибкой на битом каталоге", () => {
    const broken = catalogCopy();
    (broken.products[0] as { variants: unknown[] }).variants = [
      { sku: "Not Kebab", label: "", priceCents: -5, inStock: "yes" },
    ];
    expect(() => new JsonCatalogRepository(broken)).toThrow(
      /data\/catalog\.json не прошёл проверку/,
    );
  });

  it("падает, если вместо каталога пришло не то", () => {
    expect(() => new JsonCatalogRepository("not a catalog")).toThrow(
      /не прошёл проверку/,
    );
    expect(() => new JsonCatalogRepository(null)).toThrow(/не прошёл проверку/);
  });

  it("падает на повторе sku и называет его", () => {
    const broken = catalogCopy();
    const [first, second] = broken.products;
    second!.variants[0]!.sku = first!.variants[0]!.sku;
    expect(() => new JsonCatalogRepository(broken)).toThrow(
      `повторяется sku варианта «${first!.variants[0]!.sku}»`,
    );
  });
});
