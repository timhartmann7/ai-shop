import Image from "next/image";
import Link from "next/link";
import type { Product } from "@/domain/product";
import { ColorDots } from "./color-dots";
import styles from "./product-card.module.css";

export function ProductCard({ product }: { product: Product }) {
  const [color] = product.colors;

  return (
    <Link
      href={`/product/${product.slug}`}
      scroll={false}
      className={styles.card}
    >
      <div className={styles.media}>
        <Image
          src={product.colorImage(color.id)}
          alt={`${product.name}, цвет ${color.name}`}
          fill
          sizes="(max-width: 640px) 90vw, (max-width: 1100px) 45vw, 360px"
          className={styles.image}
        />
        {!product.isAvailable() && (
          <span className={styles.badge}>Нет в наличии</span>
        )}
      </div>
      <div className={styles.body}>
        <h3 className={styles.name}>{product.name}</h3>
        <p className={styles.tagline}>{product.tagline}</p>
        <div className={styles.footer}>
          <p className={styles.price}>от {product.startingPrice().format()}</p>
          <ColorDots colors={product.colors} />
        </div>
      </div>
    </Link>
  );
}
