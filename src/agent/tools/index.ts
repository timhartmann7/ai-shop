import type { InferUITools, UIDataTypes, UIMessage } from "ai";
import type { Catalog } from "@/catalog/catalog";
import type { ConversationRepository } from "@/conversations/conversation-repository";
import type { ChatMessageMetadata } from "@/conversations/ui-messages";
import { handoffToManagerTool } from "./handoff-to-manager";
import { showProductPhotoTool } from "./show-product-photo";

export type AgentToolsDeps = {
  catalog: Catalog;
  conversations: ConversationRepository;
  conversationId: string;
};

/** Инструменты агента для одного разговора. Набор и порядок фиксированы: от них зависит кэш промпта. */
export function createAgentTools({
  catalog,
  conversations,
  conversationId,
}: AgentToolsDeps) {
  return {
    show_product_photo: showProductPhotoTool(catalog),
    handoff_to_manager: handoffToManagerTool(conversations, conversationId),
  };
}

export type AgentTools = ReturnType<typeof createAgentTools>;

/** Сообщение чата с типами частей наших инструментов — для виджета. */
export type ChatUIMessage = UIMessage<
  ChatMessageMetadata,
  UIDataTypes,
  InferUITools<AgentTools>
>;
