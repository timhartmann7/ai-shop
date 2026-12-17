import { handleChatGet, handleChatPost } from "@/channels/web/chat-handler";
import { webChatDeps } from "@/channels/web/deps";
import { ensureVisitorId, readVisitorId } from "@/channels/web/visitor";

/** История чата текущего посетителя и статус разговора (active / handoff). */
export async function GET() {
  const visitorId = await readVisitorId();
  return Response.json(handleChatGet(visitorId, webChatDeps()));
}

/** Новое сообщение клиента: стрим ответа агента или 202, если разговор у менеджера. */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Не удалось прочитать сообщение." },
      { status: 400 },
    );
  }
  const visitorId = await ensureVisitorId();
  return handleChatPost(visitorId, body, webChatDeps());
}
