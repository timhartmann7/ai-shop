import { tool } from "ai";
import { z } from "zod";
import {
  HANDOFF_REASONS,
  type ConversationRepository,
} from "@/conversations/conversation-repository";

const HANDOFF_REPLY = "Передаю разговор менеджеру, он ответит здесь же.";

export type HandoffToManagerOutput = { ok: true; replyToCustomer: string };

/** Передаёт разговор менеджеру: статус handoff, причина и краткое описание для менеджера. */
export function handoffToManagerTool(
  conversations: ConversationRepository,
  conversationId: string,
) {
  return tool({
    description:
      "Передать разговор менеджеру-человеку: возврат или обмен, жалоба, просьба позвать человека, студенческая скидка или вопрос вне знаний, важный для покупки. После вызова агент в разговоре больше не отвечает.",
    inputSchema: z.object({
      reason: z
        .enum(HANDOFF_REASONS)
        .describe(
          "return — возврат или обмен, complaint — жалоба, human — просит человека, other — другое",
        ),
      summary: z
        .string()
        .trim()
        .min(1)
        .max(300)
        .describe("Одно короткое предложение для менеджера: что хочет клиент"),
    }),
    execute: async ({ reason, summary }): Promise<HandoffToManagerOutput> => {
      conversations.handOff(conversationId, reason, summary);
      return { ok: true, replyToCustomer: HANDOFF_REPLY };
    },
  });
}
