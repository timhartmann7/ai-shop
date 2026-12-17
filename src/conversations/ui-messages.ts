import type { UIMessage } from "ai";
import type { StoredMessage } from "./conversation-repository";

/** Метаданные сообщения в чате: ответ менеджера виджет подписывает иначе, чем ответ агента. */
export type ChatMessageMetadata = { author?: "manager" };

/** Текст сообщения: все текстовые части подряд. */
export function messageText(message: { parts: UIMessage["parts"] }): string {
  return message.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("");
}

/** История для клиента: ответ менеджера идёт как сообщение ассистента с пометкой автора. */
export function toClientMessages(
  stored: readonly StoredMessage[],
): UIMessage<ChatMessageMetadata>[] {
  return stored.map((message) =>
    message.role === "manager"
      ? {
          id: message.id,
          role: "assistant",
          parts: message.parts,
          metadata: { author: "manager" },
        }
      : { id: message.id, role: message.role, parts: message.parts },
  );
}

/**
 * История для модели. Ответ менеджера модель видит как реплику магазина с пометкой, чтобы после возврата
 * разговора агенту понимать, что уже обещал человек.
 */
export function toAgentMessages(stored: readonly StoredMessage[]): UIMessage[] {
  return stored.map((message) =>
    message.role === "manager"
      ? {
          id: message.id,
          role: "assistant",
          parts: [
            {
              type: "text",
              text: `[Ответ менеджера магазина] ${messageText(message)}`,
            },
          ],
        }
      : { id: message.id, role: message.role, parts: message.parts },
  );
}
