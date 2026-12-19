import { model } from "@/agent/model";
import { catalog } from "@/catalog";
import { shopServices } from "@/checkout/deps";
import { env } from "@/config/env";
import { ConversationRepository } from "@/conversations/conversation-repository";
import { getDb } from "@/db";
import type { WebChatDeps } from "./chat-handler";

/** Настоящие зависимости чата: база из DATABASE_PATH, модель из model.ts, корзина и Stripe, время магазина. */
export function webChatDeps(): WebChatDeps {
  const { cart, checkout } = shopServices();
  return {
    conversations: new ConversationRepository(getDb()),
    catalog,
    cart,
    checkout,
    model,
    timezone: env().STORE_TIMEZONE,
  };
}
