import { instagramDeps } from "@/channels/instagram/deps";
import {
  handleInstagramVerify,
  handleInstagramWebhook,
} from "@/channels/instagram/handler";
import { env } from "@/config/env";

/** Meta проверяет адрес вебхука: отвечаем `hub.challenge`, если совпал Verify token. */
export function GET(request: Request) {
  return handleInstagramVerify(
    new URL(request.url),
    env().INSTAGRAM_VERIFY_TOKEN,
  );
}

/** События директа. Подпись — по сырому телу; ход агента — после ответа 200 (`after`). */
export async function POST(request: Request) {
  return handleInstagramWebhook(
    await request.text(),
    request.headers.get("x-hub-signature-256"),
    instagramDeps(),
  );
}
