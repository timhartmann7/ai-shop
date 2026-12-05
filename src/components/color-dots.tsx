import type { ProductColor } from "@/domain/product";
import styles from "./color-dots.module.css";

export function ColorDots({ colors }: { colors: readonly ProductColor[] }) {
  return (
    <ul className={styles.dots} aria-label="Цвета">
      {colors.map((color) => (
        <li
          key={color.id}
          className={styles.dot}
          style={{ background: color.hex }}
          title={color.name}
        >
          <span className="visually-hidden">{color.name}</span>
        </li>
      ))}
    </ul>
  );
}
