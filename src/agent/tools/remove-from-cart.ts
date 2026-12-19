import { tool } from "ai";
import { z } from "zod";
import { MAX_QUANTITY_PER_LINE, type CartService } from "@/cart/cart-service";
import { cartToolOutput, type CartToolOutput } from "./cart-output";

/** Убирает позицию из корзины или уменьшает её количество. */
export function removeFromCartTool(cart: CartService, conversationId: string) {
  return tool({
    description:
      "Убрать позицию из корзины клиента или уменьшить её количество. Без quantity позиция убирается целиком.",
    inputSchema: z.object({
      sku: z.string().describe("sku варианта, как в корзине"),
      colorId: z.string().describe("id цвета, как в корзине"),
      quantity: z
        .number()
        .int()
        .min(1)
        .max(MAX_QUANTITY_PER_LINE)
        .optional()
        .describe(
          "на сколько штук уменьшить; не указывай, чтобы убрать позицию целиком",
        ),
    }),
    execute: async ({ sku, colorId, quantity }): Promise<CartToolOutput> =>
      cartToolOutput(
        await cart.remove(conversationId, { sku, colorId, quantity }),
      ),
  });
}
