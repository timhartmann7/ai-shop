import { tool } from "ai";
import { z } from "zod";
import type { CartService } from "@/cart/cart-service";
import { DELIVERY_METHODS } from "@/cart/pricing";
import { cartToolOutput, type CartToolOutput } from "./cart-output";

/** Выбирает способ доставки; стоимость и доступность экспресса считает код. */
export function setDeliveryTool(cart: CartService, conversationId: string) {
  return tool({
    description:
      "Выбрать способ доставки заказа, который назвал клиент. Возвращает корзину с итогом уже с доставкой.",
    inputSchema: z.object({
      method: z
        .enum(DELIVERY_METHODS)
        .describe(
          "courier — курьер по городу, express — экспресс за 3 часа, intercity — в другой город, pickup — самовывоз",
        ),
    }),
    execute: async ({ method }): Promise<CartToolOutput> =>
      cartToolOutput(await cart.setDelivery(conversationId, method)),
  });
}
