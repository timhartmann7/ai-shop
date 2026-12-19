import { tool } from "ai";
import { z } from "zod";
import type { CartService } from "@/cart/cart-service";
import type { CartToolOutput } from "./cart-output";
import { cartToolOutput } from "./cart-output";

/** Корзина клиента с ценами, скидками, доставкой и итогом, посчитанными кодом. */
export function viewCartTool(cart: CartService, conversationId: string) {
  return tool({
    description:
      "Показать корзину клиента: позиции, цены, скидки, доставку и итог. Итог клиенту называй только отсюда или из create_checkout_link.",
    inputSchema: z.object({}),
    execute: async (): Promise<CartToolOutput> =>
      cartToolOutput({ ok: true, pricing: await cart.view(conversationId) }),
  });
}
