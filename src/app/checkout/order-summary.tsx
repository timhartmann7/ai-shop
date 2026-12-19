import { formatCents } from "@/cart/cart-service";
import type { Order } from "@/checkout/order-repository";
import styles from "./checkout.module.css";

/** Состав и суммы заказа из снимка расчёта — то, за что клиент заплатил. */
export function OrderSummary({ order }: { order: Order }) {
  const { snapshot } = order;
  const money = (cents: number) => formatCents(cents, snapshot.currency);
  return (
    <>
      <ul className={styles.lines}>
        {snapshot.lines.map((line) => (
          <li key={`${line.sku}-${line.colorId}`} className={styles.line}>
            <span className={styles.lineName}>
              <span>{line.productName}</span>
              <span className={styles.lineMeta}>
                {line.variantLabel}, {line.colorName} · {line.quantity} шт.
              </span>
              {line.discountCents > 0 && (
                <span className={styles.discount}>
                  −{money(line.discountCents)} по акции на аксессуар
                </span>
              )}
            </span>
            <span>{money(line.totalCents)}</span>
          </li>
        ))}
      </ul>
      <div className={styles.totals}>
        {snapshot.promo?.applied && (
          <div className={styles.line}>
            <span>Промокод {snapshot.promo.code}</span>
            <span className={styles.discount}>
              −{money(snapshot.promo.discountCents)}
            </span>
          </div>
        )}
        {snapshot.delivery && (
          <div className={styles.line}>
            <span>{snapshot.delivery.name}</span>
            <span>
              {snapshot.delivery.priceCents === 0
                ? "бесплатно"
                : money(snapshot.delivery.priceCents)}
            </span>
          </div>
        )}
        <div className={`${styles.line} ${styles.total}`}>
          <span>Итого</span>
          <span>{money(order.amountCents)}</span>
        </div>
      </div>
    </>
  );
}
