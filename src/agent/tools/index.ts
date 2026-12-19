import type { InferUITools, UIDataTypes, UIMessage } from "ai";
import type { CartService } from "@/cart/cart-service";
import type { Catalog } from "@/catalog/catalog";
import type { CheckoutService } from "@/checkout/checkout-service";
import type { ConversationRepository } from "@/conversations/conversation-repository";
import type { ChatMessageMetadata } from "@/conversations/ui-messages";
import { addToCartTool } from "./add-to-cart";
import { applyPromoCodeTool } from "./apply-promo-code";
import { createCheckoutLinkTool } from "./create-checkout-link";
import { handoffToManagerTool } from "./handoff-to-manager";
import { removeFromCartTool } from "./remove-from-cart";
import { setDeliveryTool } from "./set-delivery";
import { showProductPhotoTool } from "./show-product-photo";
import { viewCartTool } from "./view-cart";

export type AgentToolsDeps = {
  catalog: Catalog;
  conversations: ConversationRepository;
  cart: CartService;
  checkout: Pick<CheckoutService, "createLink">;
  conversationId: string;
};

/** Инструменты агента для одного разговора. Набор и порядок фиксированы: от них зависит кэш промпта. */
export function createAgentTools({
  catalog,
  conversations,
  cart,
  checkout,
  conversationId,
}: AgentToolsDeps) {
  return {
    show_product_photo: showProductPhotoTool(catalog),
    handoff_to_manager: handoffToManagerTool(conversations, conversationId),
    add_to_cart: addToCartTool(cart, conversationId),
    remove_from_cart: removeFromCartTool(cart, conversationId),
    view_cart: viewCartTool(cart, conversationId),
    set_delivery: setDeliveryTool(cart, conversationId),
    apply_promo_code: applyPromoCodeTool(cart, conversationId),
    create_checkout_link: createCheckoutLinkTool(checkout, conversationId),
  };
}

export type AgentTools = ReturnType<typeof createAgentTools>;

/** Сообщение чата с типами частей наших инструментов — для виджета. */
export type ChatUIMessage = UIMessage<
  ChatMessageMetadata,
  UIDataTypes,
  InferUITools<AgentTools>
>;
