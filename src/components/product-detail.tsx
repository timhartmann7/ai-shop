import { CATEGORY_NAMES, type Category } from "@/domain/category";
import type { Product } from "@/domain/product";
import { ProductConfigurator } from "./product-configurator";
import styles from "./product-detail.module.css";

const VARIANT_LEGENDS: Record<Category, string> = {
  iphone: "Объём памяти",
  mac: "Конфигурация",
  accessories: "Вариант",
};

type ProductDetailProps = {
  product: Product;
  titleId?: string;
};

export function ProductDetail({ product, titleId }: ProductDetailProps) {
  return (
    <article className={styles.detail}>
      <header className={styles.header}>
        <p className={styles.category}>{CATEGORY_NAMES[product.category]}</p>
        <h1 id={titleId} className={styles.name}>
          {product.name}
        </h1>
        <p className={styles.tagline}>{product.tagline}</p>
      </header>
      <ProductConfigurator
        productName={product.name}
        variantLegend={VARIANT_LEGENDS[product.category]}
        colors={product.colors.map((color) => ({
          id: color.id,
          name: color.name,
          original: color.original,
          hex: color.hex,
          image: product.colorImage(color.id),
        }))}
        variants={product.variants.map((variant) => ({
          sku: variant.sku,
          label: variant.label,
          price: variant.price.format(),
          inStock: variant.inStock,
        }))}
      />
      <section className={styles.info} aria-labelledby={`${product.id}-specs`}>
        <p className={styles.description}>{product.description}</p>
        <h2 id={`${product.id}-specs`} className={styles.specsTitle}>
          Характеристики
        </h2>
        <dl className={styles.specs}>
          {product.specs.map((spec) => (
            <div key={spec.label} className={styles.spec}>
              <dt>{spec.label}</dt>
              <dd>{spec.value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </article>
  );
}
