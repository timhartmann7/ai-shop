import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { shopServices } from "@/checkout/deps";
import type { FulfillResult } from "@/checkout/checkout-service";
import { OrderSummary } from "../order-summary";
import styles from "../checkout.module.css";

export const metadata: Metadata = {
  title: "Оплата заказа",
  robots: { index: false, follow: false },
};

type SearchParams = Promise<{ session_id?: string | string[] }>;

/**
 * Страница сама проверяет оплату через `fulfillCheckout`: переход сюда ещё не значит, что заказ оплачен,
 * а вебхук может прийти позже (или не прийти, если не запущен `stripe listen`).
 */
async function OrderStatus({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const { session_id: sessionId } = await searchParams;
  let result: FulfillResult = { status: "not-found" };
  if (typeof sessionId === "string" && /^cs_[\w]+$/.test(sessionId)) {
    try {
      result = await shopServices().checkout.fulfillCheckout(sessionId);
    } catch (error) {
      console.error("[checkout] страница успеха не проверила оплату", error);
    }
  }

  if (result.status === "paid") {
    return (
      <section className={styles.card} aria-labelledby="order-title">
        <p className={styles.eyebrow}>Заказ оплачен</p>
        <h1 id="order-title" className={styles.title}>
          Спасибо! Заказ {result.order.number}
        </h1>
        <p className={styles.text}>
          {result.order.snapshot.delivery?.method === "pickup"
            ? "Заказ будет готов к выдаче через 2 часа. Назовите номер заказа в пункте выдачи."
            : "Мы свяжемся с вами по доставке. Номер заказа пригодится, если будут вопросы."}
        </p>
        <OrderSummary order={result.order} />
        <div className={styles.actions}>
          <Link href="/" className={styles.primary}>
            Вернуться в магазин
          </Link>
        </div>
      </section>
    );
  }

  if (result.status === "unpaid" || result.status === "mismatch") {
    return (
      <section className={styles.card} aria-labelledby="order-title">
        <p className={styles.eyebrowMuted}>Заказ {result.order.number}</p>
        <h1 id="order-title" className={styles.title}>
          {result.status === "unpaid"
            ? "Оплата ещё не подтверждена"
            : "Оплату нужно проверить"}
        </h1>
        <p className={styles.text}>
          {result.status === "unpaid"
            ? "Stripe ещё не сообщил об оплате. Обновите страницу через несколько секунд."
            : "Сумма оплаты не совпала с заказом. Напишите в чат — менеджер проверит."}
        </p>
        <div className={styles.actions}>
          <Link
            href={`/checkout/success?session_id=${sessionId}`}
            className={styles.primary}
          >
            Обновить
          </Link>
          <Link href="/" className={styles.secondary}>
            В магазин
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className={styles.card} aria-labelledby="order-title">
      <h1 id="order-title" className={styles.title}>
        Заказ не найден
      </h1>
      <p className={styles.text}>
        Ссылка неполная или устарела. Если вы оплатили заказ, напишите продавцу
        в чат.
      </p>
      <div className={styles.actions}>
        <Link href="/" className={styles.primary}>
          Вернуться в магазин
        </Link>
      </div>
    </section>
  );
}

export default function CheckoutSuccessPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <div className={styles.page}>
      <Suspense
        fallback={
          <section className={styles.card}>
            <p className={styles.text}>Проверяем оплату…</p>
          </section>
        }
      >
        <OrderStatus searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
