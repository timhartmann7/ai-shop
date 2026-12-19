import { tool } from "ai";
import { z } from "zod";
import { MAX_QUANTITY_PER_LINE, type CartService } from "@/cart/cart-service";
import { cartToolOutput, type CartToolOutput } from "./cart-output";

/** Кладёт позицию (sku варианта + цвет) в корзину. Цену и наличие проверяет код по каталогу. */
export function addToCartTool(cart: CartService, conversationId: string) {
  return tool({
    description:
      "Положить товар в корзину клиента. Передавай sku варианта и id цвета из каталога и количество. Возвращает корзину с ценами и итогом, посчитанными кодом, или ошибку (нет в наличии, нет такого цвета).",
    inputSchema: z.object({
      sku: z
        .string()
        .describe("sku варианта из каталога, например iphone-18-pro-256gb"),
      colorId: z.string().describe("id цвета этого товара, например black"),
      quantity: z
        .number()
        .int()
        .min(1)
        .max(MAX_QUANTITY_PER_LINE)
        .default(1)
        .describe("сколько штук добавить, обычно 1"),
    }),
    execute: async ({ sku, colorId, quantity }): Promise<CartToolOutput> =>
      cartToolOutput(
        await cart.add(conversationId, { sku, colorId, quantity }),
      ),
  });
}
