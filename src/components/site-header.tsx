import Link from "next/link";
import { CartButton } from "@/channels/web/cart-panel";
import { STORE } from "@/config/store";
import { CATEGORIES, CATEGORY_NAMES } from "@/domain/category";
import styles from "./site-header.module.css";

export function SiteHeader() {
  return (
    <header className={styles.header}>
      <div className={styles.bar}>
        <Link href="/" className={styles.brand}>
          <span className={styles.name}>{STORE.name}</span>
          <span className={styles.subtitle}>{STORE.subtitle}</span>
        </Link>
        <nav aria-label="Категории">
          <ul className={styles.links}>
            {CATEGORIES.map((category) => (
              <li key={category}>
                <Link href={`/#${category}`} className={styles.link}>
                  {CATEGORY_NAMES[category]}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <CartButton />
      </div>
    </header>
  );
}
