"use client";

import { useEffect } from "react";
import { requestCartOpen } from "@/channels/web/cart-events";
import styles from "../checkout.module.css";

/** Открывает панель корзины сразу после возврата со Stripe и по кнопке. */
export function OpenCart() {
  useEffect(() => {
    requestCartOpen();
  }, []);
  return (
    <button type="button" className={styles.primary} onClick={requestCartOpen}>
      Открыть корзину
    </button>
  );
}
