import type { CartResult } from "@/cart/cart-service";
import { cartForAgent } from "@/cart/present";

/** Результат инструмента корзины: корзина, посчитанная кодом, или ошибка текстом для агента. */
export type CartToolOutput =
  | { ok: true; cart: ReturnType<typeof cartForAgent> }
  | { ok: false; error: string };

export function cartToolOutput(result: CartResult): CartToolOutput {
  return result.ok
    ? { ok: true, cart: cartForAgent(result.pricing) }
    : { ok: false, error: result.error };
}

/** Инструменты, после которых панель корзины на сайте перечитывает корзину. */
export const CART_TOOL_NAMES = [
  "add_to_cart",
  "remove_from_cart",
  "view_cart",
  "set_delivery",
  "apply_promo_code",
  "create_checkout_link",
] as const;
