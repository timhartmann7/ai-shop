import type { Money } from "./money";

/** Вариант товара: объём памяти у iPhone, конфигурация у Mac. Цена и наличие живут здесь. */
export class ProductVariant {
  constructor(
    readonly sku: string,
    readonly label: string,
    readonly price: Money,
    readonly inStock: boolean,
  ) {}
}
