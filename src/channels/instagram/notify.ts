import type { ConversationRepository } from "@/conversations/conversation-repository";
import type { Order } from "@/checkout/order-repository";
import type { InstagramEventRepository } from "./event-repository";
import { replyWindowOpen, sendAll } from "./handler";
import type { InstagramSender } from "./send-api";
import { stripMarkdown, truncateUtf8 } from "./text";

export type NotifyDeps = {
  conversations: ConversationRepository;
  events: InstagramEventRepository;
  sender: InstagramSender;
  now?: () => Date;
};

export type NotifyResult =
  "sent" | "not-instagram" | "window-closed" | "failed";

/**
 * Сообщение клиенту в директ не в ответ на его сообщение (оплата, ответ менеджера из /manager). Meta разрешает
 * такое только в течение 24 часов после последнего сообщения клиента — иначе не отправляем и пишем в лог.
 */
export async function notifyCustomer(
  conversationId: string,
  text: string,
  deps: NotifyDeps,
): Promise<NotifyResult> {
  const conversation = deps.conversations.byId(conversationId);
  if (!conversation || conversation.channel !== "instagram") {
    return "not-instagram";
  }
  const now = deps.now?.() ?? new Date();
  if (!replyWindowOpen(conversation, deps.conversations, now)) {
    console.warn(
      `[instagram] ${conversation.externalId}: окно 24 часа закрыто, сообщение не отправлено`,
    );
    return "window-closed";
  }
  const sent = await sendAll(
    conversation.externalId,
    [{ type: "text", text: truncateUtf8(stripMarkdown(text)) }],
    deps,
  );
  return sent ? "sent" : "failed";
}

/** Подтверждение оплаты: тот же смысл, что на странице успеха. */
function paidOrderText(order: Order): string {
  const next =
    order.snapshot.delivery?.method === "pickup"
      ? "Заказ будет готов к выдаче через 2 часа. Назовите номер заказа в пункте выдачи."
      : "Мы свяжемся с вами по доставке. Номер заказа пригодится, если будут вопросы.";
  return `Оплата получена, спасибо! Заказ ${order.number} оформлен. ${next}`;
}

/** Заказ из разговора Instagram оплачен: подтверждение уходит в директ и сохраняется в разговор. */
export async function notifyOrderPaid(
  order: Order,
  deps: NotifyDeps,
): Promise<NotifyResult> {
  const conversation = deps.conversations.byId(order.conversationId);
  if (!conversation || conversation.channel !== "instagram") {
    return "not-instagram";
  }
  const text = paidOrderText(order);
  const result = await notifyCustomer(conversation.id, text, deps);
  if (result === "sent") {
    deps.conversations.appendMessage(conversation.id, {
      role: "assistant",
      parts: [{ type: "text", text }],
    });
  }
  return result;
}
