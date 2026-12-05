import type { Category } from "@/domain/category";
import type { Product } from "@/domain/product";
import type { CatalogRepository } from "./catalog-repository";

/** Единая точка чтения товаров, цен и наличия. Страницы и будущий ИИ-продавец читают товары только отсюда. */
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
}
