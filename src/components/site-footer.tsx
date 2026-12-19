import Link from "next/link";
import { STORE } from "@/config/store";
import styles from "./site-footer.module.css";

export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <p className={styles.text}>
        <strong>{STORE.name}</strong> · {STORE.subtitle}
      </p>
      <p className={styles.text}>{STORE.disclaimer}</p>
      <p className={styles.text}>
        <Link href="/privacy">Политика конфиденциальности</Link> ·{" "}
        <Link href="/terms">Условия использования</Link> ·{" "}
        <Link href="/data-deletion">Удаление данных</Link>
      </p>
    </footer>
  );
}
