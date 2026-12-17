import { model } from "@/agent/model";
import { catalog } from "@/catalog";
import { env } from "@/config/env";
import { ConversationRepository } from "@/conversations/conversation-repository";
import { getDb } from "@/db";
import type { WebChatDeps } from "./chat-handler";

/** Настоящие зависимости чата: база из DATABASE_PATH, модель из model.ts, часовой пояс магазина. */
export function webChatDeps(): WebChatDeps {
  return {
    conversations: new ConversationRepository(getDb()),
    catalog,
    model,
    timezone: env().STORE_TIMEZONE,
  };
}
