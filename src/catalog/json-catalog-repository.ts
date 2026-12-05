import { z } from "zod";
import { CATEGORIES } from "@/domain/category";
import { Money } from "@/domain/money";
import { Product } from "@/domain/product";
import { ProductVariant } from "@/domain/product-variant";
import type { CatalogRepository } from "./catalog-repository";

const id = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "ожидается id в kebab-case");
const text = z.string().trim().min(1);

const catalogSchema = z.object({
  currency: z.string().length(3),
  products: z
    .array(
      z.object({
        id,
        slug: id,
        category: z.enum(CATEGORIES),
        name: text,
        tagline: text,
        description: text,
        specs: z.array(z.object({ label: text, value: text })).min(1),
        colors: z
          .array(
            z.object({
              id,
              name: text,
              original: text,
              hex: z
                .string()
                .regex(/^#[0-9a-f]{6}$/i, "ожидается цвет #rrggbb"),
            }),
          )
          .min(1),
        variants: z
          .array(
            z.object({
              sku: id,
              label: text,
              priceCents: z.number().int().positive(),
              inStock: z.boolean(),
            }),
          )
          .min(1),
      }),
    )
    .min(1),
});

/** Читает каталог из data/catalog.json и проверяет его. Битые данные роняют приложение сразу, а не в середине страницы. */
export class JsonCatalogRepository implements CatalogRepository {
  private readonly products: readonly Product[];

  constructor(json: unknown) {
    const result = catalogSchema.safeParse(json);
    if (!result.success) {
      throw new Error(
        `data/catalog.json не прошёл проверку:\n${z.prettifyError(result.error)}`,
      );
    }
    const { currency, products } = result.data;
    assertUnique(
      products.map((product) => product.id),
      "id товара",
    );
    assertUnique(
      products.map((product) => product.slug),
      "slug товара",
    );
    assertUnique(
      products.flatMap((product) =>
        product.variants.map((variant) => variant.sku),
      ),
      "sku варианта",
    );

    this.products = products.map(
      (product) =>
        new Product({
          ...product,
          variants: product.variants.map(
            (variant) =>
              new ProductVariant(
                variant.sku,
                variant.label,
                new Money(variant.priceCents, currency),
                variant.inStock,
              ),
          ),
        }),
    );
  }

  async findAll(): Promise<readonly Product[]> {
    return this.products;
  }
}

function assertUnique(values: readonly string[], what: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      throw new Error(`data/catalog.json: повторяется ${what} «${value}»`);
    }
    seen.add(value);
  }
}
