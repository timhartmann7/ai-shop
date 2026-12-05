import type { Category } from "./category";
import type { Money } from "./money";
import type { ProductVariant } from "./product-variant";

export type ProductColor = {
  id: string;
  /** Название по-русски, как в интерфейсе. */
  name: string;
  /** Название, как его пишет Apple. */
  original: string;
  /** Цвет кружка в выборе цвета. */
  hex: string;
};

type ProductSpec = {
  label: string;
  value: string;
};

type ProductProps = {
  id: string;
  slug: string;
  category: Category;
  name: string;
  tagline: string;
  description: string;
  specs: readonly ProductSpec[];
  colors: readonly ProductColor[];
  variants: readonly ProductVariant[];
};

export class Product {
  readonly id: string;
  readonly slug: string;
  readonly category: Category;
  readonly name: string;
  readonly tagline: string;
  readonly description: string;
  readonly specs: readonly ProductSpec[];
  readonly colors: readonly ProductColor[];
  readonly variants: readonly ProductVariant[];

  constructor(props: ProductProps) {
    if (props.colors.length === 0 || props.variants.length === 0) {
      throw new Error(
        `Product ${props.id}: нужен хотя бы один цвет и один вариант`,
      );
    }
    this.id = props.id;
    this.slug = props.slug;
    this.category = props.category;
    this.name = props.name;
    this.tagline = props.tagline;
    this.description = props.description;
    this.specs = props.specs;
    this.colors = props.colors;
    this.variants = props.variants;
  }

  /** Самая низкая цена среди вариантов, для подписи «от $X». */
  startingPrice(): Money {
    return this.variants
      .map((variant) => variant.price)
      .reduce((lowest, price) => (price.isLessThan(lowest) ? price : lowest));
  }

  /** Есть ли в наличии хотя бы один вариант. */
  isAvailable(): boolean {
    return this.variants.some((variant) => variant.inStock);
  }

  variant(sku: string): ProductVariant | undefined {
    return this.variants.find((variant) => variant.sku === sku);
  }

  colorImage(colorId: string): string {
    if (!this.colors.some((color) => color.id === colorId)) {
      throw new Error(`Product ${this.id}: нет цвета ${colorId}`);
    }
    return `/products/${this.slug}/${colorId}.webp`;
  }
}
