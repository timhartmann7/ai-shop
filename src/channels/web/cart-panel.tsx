"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatCents } from "@/cart/cart-service";
import {
  DELIVERY_METHODS,
  DELIVERY_RULES,
  type DeliveryMethod,
} from "@/cart/pricing";
import type { CartView } from "@/cart/present";
import { onCartChanged, onCartOpenRequest } from "./cart-events";
import styles from "./cart-panel.module.css";

const API = "/api/cart";

function deliveryHint(method: DeliveryMethod): string {
  const rule = DELIVERY_RULES[method];
  if (rule.priceCents === 0) return "бесплатно";
  const price = formatCents(rule.priceCents);
  return rule.freeFromCents === null
    ? price
    : `${price}, бесплатно от ${formatCents(rule.freeFromCents)}`;
}

async function fetchCart(): Promise<CartView> {
  const response = await fetch(API, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`GET ${API}: ${response.status}`);
  }
  return ((await response.json()) as { cart: CartView }).cart;
}

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string") return body.error;
  } catch {
    // не JSON
  }
  return "Не получилось. Попробуйте ещё раз.";
}

/**
 * Кнопка корзины со счётчиком в шапке и выезжающая панель: позиции с фото, скидки, доставка, итог и «Оплатить».
 * Корзину собирает агент в чате; панель перечитывает её после каждого инструмента корзины.
 */
export function CartButton() {
  const onManagerPage = usePathname().startsWith("/manager");
  const [open, setOpen] = useState(false);
  const [cart, setCart] = useState<CartView | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const panelId = useId();
  const titleId = useId();

  const load = useCallback(async () => {
    try {
      setCart(await fetchCart());
    } catch {
      // сеть пропала — перечитаем при следующем изменении
    }
  }, []);

  const show = useCallback(() => {
    setOpen(true);
    void load();
  }, [load]);

  useEffect(() => {
    let active = true;
    fetchCart().then(
      (loaded) => active && setCart(loaded),
      () => {},
    );
    const offChanged = onCartChanged(() => void load());
    // Страница отмены оплаты просит открыть корзину: товары на месте.
    const offOpen = onCartOpenRequest(show);
    return () => {
      active = false;
      offChanged();
      offOpen();
    };
  }, [load, show]);

  useEffect(() => {
    if (open) {
      panelRef.current?.focus();
    }
  }, [open]);

  const close = useCallback(() => {
    setOpen(false);
    setNotice(null);
    toggleRef.current?.focus();
  }, []);

  // Escape закрывает панель, где бы ни был фокус.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  async function act(body: object): Promise<Response | undefined> {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(API, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        setNotice(await readError(response));
        await load();
        return undefined;
      }
      return response;
    } catch {
      setNotice("Нет связи с магазином. Проверьте интернет.");
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function change(body: object) {
    const response = await act(body);
    if (response) {
      setCart(((await response.json()) as { cart: CartView }).cart);
    }
  }

  async function pay() {
    const response = await act({ action: "checkout" });
    if (response) {
      const { url } = (await response.json()) as { url: string };
      setBusy(true);
      window.location.assign(url);
    }
  }

  if (onManagerPage) return null;
  const count = cart?.itemCount ?? 0;

  return (
    <>
      <button
        ref={toggleRef}
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={`Корзина: ${count} шт.`}
        onClick={() => (open ? close() : show())}
      >
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path
            d="M6 7h12l-1 12.5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 19.5zM9 7V6a3 3 0 0 1 6 0v1"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
        <span className={styles.toggleLabel}>Корзина</span>
        {count > 0 && (
          <span className={styles.count} data-testid="cart-count">
            {count}
          </span>
        )}
      </button>

      {/* Панель — в body: у шапки backdrop-filter, и fixed внутри неё прижимался бы к шапке. */}
      {open &&
        createPortal(
          <>
            <div
              className={styles.backdrop}
              onClick={close}
              aria-hidden="true"
            />
            <aside
              id={panelId}
              ref={panelRef}
              role="dialog"
              aria-labelledby={titleId}
              tabIndex={-1}
              className={styles.panel}
            >
              <header className={styles.header}>
                <h2 id={titleId} className={styles.title}>
                  Корзина
                </h2>
                <button
                  type="button"
                  className={styles.close}
                  onClick={close}
                  aria-label="Закрыть корзину"
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="16"
                    height="16"
                    aria-hidden="true"
                  >
                    <path
                      d="M6 6l12 12M18 6L6 18"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </header>

              {!cart || cart.lines.length === 0 ? (
                <div className={styles.body}>
                  <p className={styles.empty}>
                    Корзина пуста. Напишите продавцу в чат, что хотите купить, —
                    он соберёт заказ.
                  </p>
                  {cart?.unavailable.map((line) => (
                    <p
                      key={`${line.sku}-${line.colorId}`}
                      className={styles.warning}
                    >
                      {line.sku}: {line.reason}
                    </p>
                  ))}
                </div>
              ) : (
                <CartContents
                  cart={cart}
                  busy={busy}
                  onRemove={(sku, colorId) =>
                    void change({ action: "remove", sku, colorId })
                  }
                  onDelivery={(method) =>
                    void change({ action: "delivery", method })
                  }
                />
              )}

              {notice && (
                <p className={styles.notice} role="alert">
                  {notice}
                </p>
              )}

              {cart && cart.lines.length > 0 && (
                <footer className={styles.footer}>
                  <div className={styles.totalRow}>
                    <span>
                      {cart.delivery ? "Итого" : "Итого без доставки"}
                    </span>
                    <span className={styles.total} data-testid="cart-total">
                      {cart.total}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={styles.pay}
                    disabled={
                      busy || !cart.delivery || cart.unavailable.length > 0
                    }
                    onClick={() => void pay()}
                  >
                    Оплатить {cart.total}
                  </button>
                  {!cart.delivery && (
                    <p className={styles.hint}>
                      Выберите способ доставки выше.
                    </p>
                  )}
                </footer>
              )}
            </aside>
          </>,
          document.body,
        )}
    </>
  );
}

function CartContents({
  cart,
  busy,
  onRemove,
  onDelivery,
}: {
  cart: CartView;
  busy: boolean;
  onRemove: (sku: string, colorId: string) => void;
  onDelivery: (method: DeliveryMethod) => void;
}) {
  const deliveryName = useId();
  return (
    <div className={styles.body}>
      <ul className={styles.lines}>
        {cart.lines.map((line) => (
          <li key={`${line.sku}-${line.colorId}`} className={styles.line}>
            <span className={styles.media}>
              <Image
                src={line.imageUrl}
                alt=""
                fill
                sizes="64px"
                className={styles.image}
              />
            </span>
            <span className={styles.lineBody}>
              <span className={styles.lineName}>{line.name}</span>
              <span className={styles.meta}>
                {line.variant}, {line.color}
              </span>
              <span className={styles.meta}>
                {line.quantity} × {line.unitPrice}
              </span>
              {line.discount && (
                <span className={styles.discount}>
                  {line.discount} — акция «аксессуар −15% при iPhone»
                </span>
              )}
            </span>
            <span className={styles.lineEnd}>
              <span className={styles.lineTotal}>{line.total}</span>
              <button
                type="button"
                className={styles.remove}
                disabled={busy}
                onClick={() => onRemove(line.sku, line.colorId)}
                aria-label={`Убрать ${line.name}, ${line.variant}, ${line.color}`}
              >
                Убрать
              </button>
            </span>
          </li>
        ))}
      </ul>

      {cart.unavailable.map((line) => (
        <p key={`${line.sku}-${line.colorId}`} className={styles.warning}>
          {line.sku}: {line.reason} — уберите позицию в чате.
        </p>
      ))}

      <fieldset className={styles.delivery} disabled={busy}>
        <legend className={styles.legend}>Доставка</legend>
        {DELIVERY_METHODS.map((method) => (
          <label key={method} className={styles.option}>
            <input
              type="radio"
              name={deliveryName}
              value={method}
              checked={cart.delivery?.method === method}
              onChange={() => onDelivery(method)}
            />
            <span>
              {DELIVERY_RULES[method].name}
              <span className={styles.meta}> · {deliveryHint(method)}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <dl className={styles.summary}>
        <div className={styles.summaryRow}>
          <dt>Товары</dt>
          <dd>{cart.subtotal}</dd>
        </div>
        {cart.itemDiscount && (
          <div className={styles.summaryRow}>
            <dt>Скидка по акции</dt>
            <dd className={styles.discount}>{cart.itemDiscount}</dd>
          </div>
        )}
        {cart.promo && (
          <div className={styles.summaryRow}>
            <dt>Промокод {cart.promo.code}</dt>
            <dd className={cart.promo.applied ? styles.discount : styles.meta}>
              {cart.promo.applied ? cart.promo.discount : "не применён"}
            </dd>
          </div>
        )}
        <div className={styles.summaryRow}>
          <dt>Доставка</dt>
          <dd>
            {cart.delivery
              ? cart.delivery.free
                ? "бесплатно"
                : cart.delivery.price
              : "не выбрана"}
          </dd>
        </div>
      </dl>
      {cart.promo && !cart.promo.applied && (
        <p className={styles.hint}>{cart.promo.reason}</p>
      )}
    </div>
  );
}
