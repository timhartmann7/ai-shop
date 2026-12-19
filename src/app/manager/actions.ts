"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { env } from "@/config/env";
import { instagramNotifyDeps } from "@/channels/instagram/deps";
import { notifyCustomer } from "@/channels/instagram/notify";
import { ConversationRepository } from "@/conversations/conversation-repository";
import { getDb } from "@/db";
import { checkBasicAuth } from "@/manager/basic-auth";

const MAX_REPLY_LENGTH = 2000;

/** Server action проверяет пароль сам: защита не должна зависеть только от matcher в proxy. */
async function authorizedRepository(): Promise<ConversationRepository> {
  const authorization = (await headers()).get("authorization");
  if (checkBasicAuth(authorization, env().MANAGER_PASSWORD) !== "ok") {
    throw new Error("Нужен пароль менеджера.");
  }
  return new ConversationRepository(getDb());
}

function conversationId(formData: FormData): string {
  const id = formData.get("conversationId");
  if (typeof id !== "string" || id === "") {
    throw new Error("Не указан разговор.");
  }
  return id;
}

/**
 * Ответ менеджера клиенту: сохраняется с ролью manager. Сайт подтянет его опросом виджета, в Instagram он уходит
 * через Send API (если открыто окно 24 часа; иначе — только в лог).
 */
export async function replyAction(formData: FormData): Promise<void> {
  const conversations = await authorizedRepository();
  const id = conversationId(formData);
  const text = String(formData.get("text") ?? "").trim();
  const conversation = conversations.byId(id);
  if (text && text.length <= MAX_REPLY_LENGTH && conversation) {
    conversations.appendMessage(id, {
      role: "manager",
      parts: [{ type: "text", text }],
    });
    if (conversation.channel === "instagram") {
      await notifyCustomer(id, text, instagramNotifyDeps());
    }
  }
  redirect(`/manager?c=${encodeURIComponent(id)}`);
}

/** Запрос клиента на удаление данных: разговор, сообщения, корзина и заказы удаляются из базы. */
export async function deleteConversationAction(
  formData: FormData,
): Promise<void> {
  const conversations = await authorizedRepository();
  const id = conversationId(formData);
  const conversation = conversations.byId(id);
  if (conversation) {
    // Подтверждение — до удаления: после него не останется ни канала, ни окна 24 часа.
    if (conversation.channel === "instagram") {
      await notifyCustomer(
        id,
        "Ваши данные и переписка удалены из базы магазина.",
        instagramNotifyDeps(),
      );
    }
    conversations.delete(id);
    console.info(`[manager] разговор ${id} удалён по запросу клиента`);
  }
  redirect("/manager");
}

/** Возвращает разговор агенту: дальше на сообщения клиента снова отвечает ИИ. */
export async function returnToAgentAction(formData: FormData): Promise<void> {
  const conversations = await authorizedRepository();
  conversations.returnToAgent(conversationId(formData));
  redirect("/manager");
}
