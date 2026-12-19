import type { ReactNode } from "react";
import { STORE } from "@/config/store";
import styles from "./legal-page.module.css";

/** Страница правовой информации (политика, условия, удаление данных): заголовок, дата и разделы. */
export function LegalPage({
  title,
  children,
  english,
}: {
  title: string;
  children: ReactNode;
  /** Краткая версия на английском — для проверки приложения в Meta. */
  english: ReactNode;
}) {
  return (
    <article className={styles.page}>
      <header>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.updated}>Действует с {STORE.legalUpdated}</p>
      </header>
      {children}
      <section className={`${styles.section} ${styles.english}`} lang="en">
        {english}
      </section>
    </article>
  );
}

export function LegalSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className={styles.section}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}
