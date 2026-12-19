import { z } from "zod";
import type { CartService } from "@/cart/cart-service";
import { DELIVERY_METHODS } from "@/cart/pricing";
import { presentCart, type CartView } from "@/cart/present";
import {
  CHECKOUT_ERRORS_FOR_CUSTOMER,
  type CheckoutService,
} from "@/checkout/checkout-service";
import type { ConversationRepository } from "@/conversations/conversation-repository";

export type WebCartDeps = {
  conversations: ConversationRepository;
  cart: CartService;
  checkout: Pick<CheckoutService, "createLink">;
};

const EMPTY_CART: CartView = {
  itemCount: 0,
  lines: [],
  unavailable: [],
  subtotal: "$0",
  itemDiscount: null,
  promo: null,
  delivery: null,
  total: "$0",
  totalCents: 0,
};

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("remove"),
    sku: z.string().min(1).max(100),
    colorId: z.string().min(1).max(100),
  }),
  z.object({
    action: z.literal("delivery"),
    method: z.enum(DELIVERY_METHODS),
  }),
  z.object({ action: z.literal("checkout") }),
]);

/** Корзина посетителя для панели. Нет разговора — пустая корзина, разговор не создаётся. */
export async function handleCartGet(
  visitorId: string | undefined,
  deps: WebCartDeps,
): Promise<CartView> {
  const conversation = visitorId
    ? deps.conversations.find("web", visitorId)
    : undefined;
  return conversation
    ? presentCart(await deps.cart.view(conversation.id))
    : EMPTY_CART;
}

/**
 * Действие из панели корзины: убрать позицию, выбрать доставку или получить ссылку на оплату (тот же
 * `createLink`, что у агента). Ответ — корзина или `{ url }` для перехода в Stripe.
 */
export async function handleCartPost(
  visitorId: string,
  body: unknown,
  deps: WebCartDeps,
): Promise<Response> {
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Не удалось прочитать запрос." },
      { status: 400 },
    );
  }
  const conversation = deps.conversations.findOrCreate("web", visitorId);
  const action = parsed.data;
  if (action.action === "checkout") {
    const link = await deps.checkout.createLink(conversation.id);
    return link.ok
      ? Response.json({ url: link.url })
      : Response.json(
          { error: CHECKOUT_ERRORS_FOR_CUSTOMER[link.code] },
          { status: 409 },
        );
  }
  const result =
    action.action === "remove"
      ? await deps.cart.remove(conversation.id, action)
      : await deps.cart.setDelivery(conversation.id, action.method);
  return result.ok
    ? Response.json({ cart: presentCart(result.pricing) })
    : Response.json({ error: result.error }, { status: 409 });
}
