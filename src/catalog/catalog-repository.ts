import type { Product } from "@/domain/product";

/** Источник товаров. Сейчас это JSON-файл, позже можно подставить базу данных. */
export interface CatalogRepository {
  findAll(): Promise<readonly Product[]>;
}
