import { tool } from "ai";
import { z } from "zod";
import type { CartService } from "@/cart/cart-service";
import { cartToolOutput, type CartToolOutput } from "./cart-output";

/** Применяет промокод, если код магазина его принимает. */
export function applyPromoCodeTool(cart: CartService, conversationId: string) {
  return tool({
    description:
      "Применить промокод, который назвал клиент. Код сам проверяет условия; при отказе возвращает причину.",
    inputSchema: z.object({
      code: z
        .string()
        .trim()
        .min(1)
        .max(40)
        .describe("промокод, как его написал клиент"),
    }),
    execute: async ({ code }): Promise<CartToolOutput> =>
      cartToolOutput(await cart.applyPromo(conversationId, code)),
  });
}
