import Link from "next/link";
import styles from "./not-found.module.css";

export default function NotFound() {
  return (
    <section className={styles.notFound} aria-labelledby="not-found-title">
      <p className={styles.code}>404</p>
      <h1 id="not-found-title" className={styles.title}>
        Такой страницы нет
      </h1>
      <p className={styles.text}>
        Возможно, товар сняли с продажи или в адресе опечатка.
      </p>
      <Link href="/" className={styles.link}>
        Вернуться в магазин
      </Link>
    </section>
  );
}
