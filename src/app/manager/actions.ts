"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { env } from "@/config/env";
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

/** Ответ менеджера клиенту: сохраняется с ролью manager, виджет клиента подтянет его опросом. */
export async function replyAction(formData: FormData): Promise<void> {
  const conversations = await authorizedRepository();
  const id = conversationId(formData);
  const text = String(formData.get("text") ?? "").trim();
  if (text && text.length <= MAX_REPLY_LENGTH && conversations.byId(id)) {
    conversations.appendMessage(id, {
      role: "manager",
      parts: [{ type: "text", text }],
    });
  }
  redirect(`/manager?c=${encodeURIComponent(id)}`);
}

/** Возвращает разговор агенту: дальше на сообщения клиента снова отвечает ИИ. */
export async function returnToAgentAction(formData: FormData): Promise<void> {
  const conversations = await authorizedRepository();
  conversations.returnToAgent(conversationId(formData));
  redirect("/manager");
}
