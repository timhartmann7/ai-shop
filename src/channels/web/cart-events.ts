/** Событие «корзина изменилась»: чат шлёт его после инструментов корзины, панель перечитывает корзину. */
const CART_CHANGED = "orchard:cart-changed";

export function notifyCartChanged(): void {
  window.dispatchEvent(new Event(CART_CHANGED));
}

export function onCartChanged(listener: () => void): () => void {
  window.addEventListener(CART_CHANGED, listener);
  return () => window.removeEventListener(CART_CHANGED, listener);
}

/** Просьба открыть панель корзины — например, со страницы отмены оплаты. */
const CART_OPEN = "orchard:cart-open";

export function requestCartOpen(): void {
  window.dispatchEvent(new Event(CART_OPEN));
}

export function onCartOpenRequest(listener: () => void): () => void {
  window.addEventListener(CART_OPEN, listener);
  return () => window.removeEventListener(CART_OPEN, listener);
}
