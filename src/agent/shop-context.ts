import { formatCents } from "@/cart/cart-service";
import type { CartPricing } from "@/cart/pricing";
import type { Order } from "@/checkout/order-repository";

function orderItems(order: Order): string {
  return order.snapshot.lines
    .map(
      (line) =>
        `${line.productName}, ${line.variantLabel}, ${line.colorName} × ${line.quantity}`,
    )
    .join("; ");
}

function orderLine(order: Order, newest: boolean, timezone: string): string {
  const sum = formatCents(order.amountCents, order.currency);
  if (order.status === "paid") {
    const paidAt = new Intl.DateTimeFormat("ru-RU", {
      timeZone: timezone,
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(order.paidAt ?? order.createdAt));
    return `${order.number} — ОПЛАЧЕН ${paidAt} по времени магазина, ${sum}: ${orderItems(order)}`;
  }
  return newest
    ? `${order.number} — НЕ оплачен: ссылка на оплату выдана, оплата пока не поступила, ${sum}`
    : `${order.number} — не оплачен и больше не нужен: его ссылку заменил более новый заказ`;
}

/**
 * Состояние корзины и последних заказов для динамического системного сообщения. Агент отвечает на «оплатился?»
 * по факту из базы, а не по истории разговора: в истории могут быть старые ссылки на оплату.
 */
export function shopContext(
  cart: CartPricing,
  orders: readonly Order[],
  timezone: string,
): string {
  const cartLine =
    cart.lines.length === 0
      ? "Корзина клиента сейчас пуста."
      : `Корзина клиента сейчас: ${cart.itemCount} шт., итог ${formatCents(cart.totalCents, cart.currency)}${
          cart.delivery
            ? ` с доставкой (${cart.delivery.name.toLowerCase()})`
            : ", способ доставки не выбран"
        }. Подробности — view_cart.`;
  const ordersLine =
    orders.length === 0
      ? "Заказов у клиента пока нет."
      : `Заказы клиента по данным магазина (это факт, он важнее истории разговора), новые первыми: ${orders
          .map((order, index) => orderLine(order, index === 0, timezone))
          .join("; ")}.`;
  return `${cartLine} ${ordersLine}`;
}
