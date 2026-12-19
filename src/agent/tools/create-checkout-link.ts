import { tool } from "ai";
import { z } from "zod";
import type {
  CheckoutLinkResult,
  CheckoutService,
} from "@/checkout/checkout-service";

/**
 * Создаёт Stripe Checkout по корзине. Ссылка уходит клиенту кнопкой «Оплатить» (её рисует канал), а модель
 * ссылку не видит вовсе: ей нечего переписывать в ответ.
 */
export function createCheckoutLinkTool(
  checkout: Pick<CheckoutService, "createLink">,
  conversationId: string,
) {
  return tool({
    description:
      "Создать ссылку на оплату заказа в Stripe по текущей корзине. Нужен выбранный способ доставки. Клиент увидит кнопку «Оплатить» под твоим ответом.",
    inputSchema: z.object({}),
    execute: async (): Promise<CheckoutLinkResult> =>
      checkout.createLink(conversationId),
    toModelOutput: ({ output }) => ({
      type: "json",
      value: output.ok
        ? {
            ok: true,
            orderNumber: output.orderNumber,
            total: output.total,
            note: "Кнопка «Оплатить» со ссылкой уже показана клиенту под твоим ответом. Ссылку не пиши.",
          }
        : { ok: false, error: output.error },
    }),
  });
}
