import type { UIMessage } from "ai";
import { cleanReplyText } from "@/agent/clean-reply";
import type { ShowProductPhotoOutput } from "@/agent/tools/show-product-photo";
import type { HandoffToManagerOutput } from "@/agent/tools/handoff-to-manager";
import { CART_TOOL_NAMES } from "@/agent/tools/cart-output";
import { presentCart } from "@/cart/present";
import type { CartPricing } from "@/cart/pricing";
import type { CheckoutLinkResult } from "@/checkout/checkout-service";
import type { OutgoingMessage } from "./send-api";
import { stripMarkdown, truncateUtf8 } from "./text";

/**
 * Публичный адрес фото товара для Meta. Фото каталога — WebP, а директ принимает картинки PNG, JPEG и GIF,
 * поэтому отдаём их через `/api/instagram/photo/<slug>/<color>`, который перекодирует в JPEG.
 */
export function publicPhotoUrl(baseUrl: string, imagePath: string): string {
  const match = imagePath.match(/^\/products\/([\w-]+)\/([\w-]+)\.webp$/);
  if (!match) {
    return `${baseUrl}${imagePath}`;
  }
  return `${baseUrl}/api/instagram/photo/${match[1]}/${match[2]}`;
}

/** Текст ответа для директа: без «рассуждений вслух», без markdown, не длиннее 1000 байт. */
function instagramText(text: string): string {
  return truncateUtf8(stripMarkdown(cleanReplyText(text)));
}

/** Корзина текстом: позиции, скидки, доставка и итог — всё посчитано кодом. */
export function cartText(pricing: CartPricing): string {
  const view = presentCart(pricing);
  const lines = view.lines.map(
    (line, index) =>
      `${index + 1}. ${line.name}, ${line.variant}, ${line.color} × ${line.quantity} — ${line.total}`,
  );
  const extra: string[] = [];
  if (view.itemDiscount) {
    extra.push(`Скидка по акции: ${view.itemDiscount}`);
  }
  if (view.promo?.applied) {
    extra.push(`Промокод ${view.promo.code}: ${view.promo.discount}`);
  }
  extra.push(
    view.delivery
      ? `Доставка: ${view.delivery.name}, ${view.delivery.free ? "бесплатно" : view.delivery.price}`
      : "Доставка: не выбрана",
  );
  const total = view.delivery
    ? `Итого: ${view.total}`
    : `Итого без доставки: ${view.total}`;
  return truncateUtf8(["Корзина:", ...lines, ...extra, total].join("\n"));
}

type ToolPart = {
  type: string;
  state?: string;
  output?: unknown;
};

function toolOutputs<T>(parts: UIMessage["parts"], toolName: string): T[] {
  return (parts as ToolPart[])
    .filter(
      (part) =>
        part.type === `tool-${toolName}` && part.state === "output-available",
    )
    .map((part) => part.output as T);
}

export type TurnSummary = {
  /** Текст ответа агента клиенту (уже подготовленный для директа), пусто — если ответа текстом нет. */
  text: string;
  /** Фото товаров, которые агент показал в этом ходе. */
  photos: string[];
  /** Агент менял или смотрел корзину: клиенту уходит корзина текстом. */
  cartTouched: boolean;
  /** Ссылка на оплату, созданная в этом ходе. */
  checkout: Extract<CheckoutLinkResult, { ok: true }> | undefined;
  handedOff: boolean;
};

/** Что агент сделал за ход: по частям ответа (текст и результаты инструментов). */
export function summarizeTurn(
  parts: UIMessage["parts"],
  baseUrl: string,
): TurnSummary {
  const rawText = parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");
  const handoffs = toolOutputs<HandoffToManagerOutput>(
    parts,
    "handoff_to_manager",
  );
  let text = instagramText(rawText);
  if (!text && handoffs[0]) {
    text = handoffs[0].replyToCustomer;
  }
  const photos = toolOutputs<ShowProductPhotoOutput>(
    parts,
    "show_product_photo",
  ).flatMap((output) =>
    output.ok ? [publicPhotoUrl(baseUrl, output.imageUrl)] : [],
  );
  const cartTouched = CART_TOOL_NAMES.some(
    (name) =>
      name !== "create_checkout_link" &&
      toolOutputs<{ ok: boolean }>(parts, name).some((output) => output.ok),
  );
  const checkout = toolOutputs<CheckoutLinkResult>(
    parts,
    "create_checkout_link",
  )
    .filter((output) => output.ok)
    .at(-1);
  return {
    text,
    photos: [...new Set(photos)],
    cartTouched,
    checkout,
    handedOff: handoffs.length > 0,
  };
}

/**
 * Сообщения в директ за один ход, по порядку: ответ текстом, фото, корзина текстом, карточка «Оплатить».
 * `pricing` — корзина после хода (её считает код, а не модель); нужна, если корзину трогали или выдана ссылка.
 */
export function outgoingMessages(
  summary: TurnSummary,
  pricing: CartPricing | undefined,
  baseUrl: string,
): OutgoingMessage[] {
  const messages: OutgoingMessage[] = [];
  if (summary.text) {
    messages.push({ type: "text", text: summary.text });
  }
  for (const url of summary.photos) {
    messages.push({ type: "image", url });
  }
  const showCart =
    pricing &&
    pricing.lines.length > 0 &&
    (summary.cartTouched || summary.checkout);
  if (showCart) {
    messages.push({ type: "text", text: cartText(pricing) });
  }
  if (summary.checkout) {
    const firstLine = pricing?.lines[0];
    messages.push({
      type: "payment",
      title: `Заказ ${summary.checkout.orderNumber}`,
      subtitle: `К оплате ${summary.checkout.total}`,
      imageUrl: firstLine && publicPhotoUrl(baseUrl, firstLine.imageUrl),
      url: summary.checkout.url,
      buttonTitle: "Оплатить",
    });
  }
  return messages;
}
