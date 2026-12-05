import Image from "next/image";
import Link from "next/link";
import { STORE } from "@/config/store";
import type { Product } from "@/domain/product";
import styles from "./hero.module.css";

export function Hero({ featured }: { featured: Product }) {
  const [color] = featured.colors;

  return (
    <section className={styles.hero} aria-labelledby="hero-title">
      <div className={styles.text}>
        <h1 id="hero-title" className={styles.title}>
          {STORE.name}.{" "}
          <span className={styles.lead}>
            iPhone, Mac и аксессуары с&nbsp;понятными ценами.
          </span>
        </h1>
        <p className={styles.note}>
          Цена и наличие указаны для каждой конфигурации. Выберите модель, чтобы
          увидеть детали.
        </p>
        <Link
          href={`/product/${featured.slug}`}
          scroll={false}
          className={styles.cta}
        >
          {featured.name} от {featured.startingPrice().format()}
        </Link>
      </div>
      <div className={styles.media}>
        <Image
          src={featured.colorImage(color.id)}
          alt={`${featured.name}, цвет ${color.name}`}
          fill
          sizes="(max-width: 800px) 90vw, 480px"
          loading="eager"
          fetchPriority="high"
          className={styles.image}
        />
      </div>
    </section>
  );
}
