import { CATEGORY_NAMES, type Category } from "@/domain/category";
import type { Product } from "@/domain/product";
import type { CatalogRepository } from "./catalog-repository";

/** Единая точка чтения товаров, цен и наличия. Страницы и будущий ИИ-продавец ходят сюда, а не в JSON. */
export class Catalog {
  constructor(private readonly repository: CatalogRepository) {}

  all(): Promise<readonly Product[]> {
    return this.repository.findAll();
  }

  async byCategory(category: Category): Promise<Product[]> {
    const products = await this.all();
    return products.filter((product) => product.category === category);
  }

  async bySlug(slug: string): Promise<Product | undefined> {
    const products = await this.all();
    return products.find((product) => product.slug === slug);
  }

  async byId(id: string): Promise<Product | undefined> {
    const products = await this.all();
    return products.find((product) => product.id === id);
  }

  /** Простой поиск: каждое слово запроса должно встретиться в названии, слогане, категории или цвете. */
  async search(query: string): Promise<Product[]> {
    const words = normalize(query).split(" ").filter(Boolean);
    const products = await this.all();
    if (words.length === 0) {
      return [...products];
    }
    return products.filter((product) => {
      const haystack = normalize(
        [
          product.name,
          product.tagline,
          CATEGORY_NAMES[product.category],
          ...product.colors.flatMap((color) => [color.name, color.original]),
        ].join(" "),
      );
      return words.every((word) => haystack.includes(word));
    });
  }
}

function normalize(value: string): string {
  return value
    .toLocaleLowerCase("ru-RU")
    .replaceAll("ё", "е")
    .replace(/\s+/g, " ")
    .trim();
}
