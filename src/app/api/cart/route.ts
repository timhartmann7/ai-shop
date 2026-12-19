import { handleCartGet, handleCartPost } from "@/channels/web/cart-handler";
import { ensureVisitorId, readVisitorId } from "@/channels/web/visitor";
import { shopServices } from "@/checkout/deps";
import { ConversationRepository } from "@/conversations/conversation-repository";
import { getDb } from "@/db";

function deps() {
  const { cart, checkout } = shopServices();
  return { conversations: new ConversationRepository(getDb()), cart, checkout };
}

/** Корзина текущего посетителя для панели на сайте. */
export async function GET() {
  return Response.json({
    cart: await handleCartGet(await readVisitorId(), deps()),
  });
}

/** Действие из панели: убрать позицию, выбрать доставку, перейти к оплате. */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Не удалось прочитать запрос." },
      { status: 400 },
    );
  }
  return handleCartPost(await ensureVisitorId(), body, deps());
}
