import { CATEGORY_NAMES, type Category } from "@/domain/category";
import type { Product } from "@/domain/product";
import { ProductCard } from "./product-card";
import styles from "./product-section.module.css";

type ProductSectionProps = {
  category: Category;
  products: readonly Product[];
};

export function ProductSection({ category, products }: ProductSectionProps) {
  const titleId = `${category}-title`;

  return (
    <section id={category} className={styles.section} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.title}>
        {CATEGORY_NAMES[category]}
      </h2>
      <ul className={styles.grid}>
        {products.map((product) => (
          <li key={product.id}>
            <ProductCard product={product} />
          </li>
        ))}
      </ul>
    </section>
  );
}
