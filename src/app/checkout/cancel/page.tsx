import type { Metadata } from "next";
import Link from "next/link";
import styles from "../checkout.module.css";
import { OpenCart } from "./open-cart";

export const metadata: Metadata = {
  title: "Оплата отменена",
  robots: { index: false, follow: false },
};

/** Клиент вернулся со страницы Stripe без оплаты: корзина не тронута. */
export default function CheckoutCancelPage() {
  return (
    <div className={styles.page}>
      <section className={styles.card} aria-labelledby="cancel-title">
        <p className={styles.eyebrowMuted}>Оплата не завершена</p>
        <h1 id="cancel-title" className={styles.title}>
          Корзина на месте
        </h1>
        <p className={styles.text}>
          Деньги не списаны. Все товары остались в корзине: её можно открыть в
          шапке сайта, а продавец в чате поможет изменить заказ.
        </p>
        <div className={styles.actions}>
          <OpenCart />
          <Link href="/" className={styles.secondary}>
            В магазин
          </Link>
        </div>
      </section>
    </div>
  );
}
