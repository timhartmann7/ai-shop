import { STORE } from "@/config/store";
import styles from "./site-footer.module.css";

export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <p className={styles.text}>
        <strong>{STORE.name}</strong> · {STORE.subtitle}
      </p>
      <p className={styles.text}>{STORE.disclaimer}</p>
    </footer>
  );
}
