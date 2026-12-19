import { after } from "next/server";
import { model } from "@/agent/model";
import { catalog } from "@/catalog";
import { shopServices } from "@/checkout/deps";
import { env } from "@/config/env";
import { ConversationRepository } from "@/conversations/conversation-repository";
import { getDb } from "@/db";
import { InstagramEventRepository } from "./event-repository";
import type { InstagramDeps } from "./handler";
import type { NotifyDeps } from "./notify";
import { graphSender, type InstagramSender } from "./send-api";

/** Id аккаунта магазина из последнего вебхука: на случай, если INSTAGRAM_ACCOUNT_ID не задан. */
const holder = globalThis as typeof globalThis & {
  orchardInstagramAccountId?: string;
};

function accountId(): string | undefined {
  return env().INSTAGRAM_ACCOUNT_ID ?? holder.orchardInstagramAccountId;
}

/** Send API из .env; без токена — отправка не настроена, ошибка в лог. */
function sender(): InstagramSender {
  const { INSTAGRAM_ACCESS_TOKEN, INSTAGRAM_GRAPH_HOST } = env();
  if (!INSTAGRAM_ACCESS_TOKEN) {
    return {
      send: async () => ({
        ok: false,
        status: 0,
        error: "INSTAGRAM_ACCESS_TOKEN не задан",
      }),
    };
  }
  return graphSender({
    accessToken: INSTAGRAM_ACCESS_TOKEN,
    accountId,
    host: INSTAGRAM_GRAPH_HOST,
  });
}

/** Зависимости для сообщений не в ответ клиенту: оплата, ответ менеджера. */
export function instagramNotifyDeps(): NotifyDeps {
  const db = getDb();
  return {
    conversations: new ConversationRepository(db),
    events: new InstagramEventRepository(db),
    sender: sender(),
  };
}

/** Настоящие зависимости вебхука Instagram. */
export function instagramDeps(): InstagramDeps {
  const db = getDb();
  const config = env();
  const { cart, checkout } = shopServices();
  return {
    conversations: new ConversationRepository(db),
    events: new InstagramEventRepository(db),
    catalog,
    cart,
    checkout,
    model,
    sender: sender(),
    timezone: config.STORE_TIMEZONE,
    baseUrl: config.PUBLIC_BASE_URL,
    verifyToken: config.INSTAGRAM_VERIFY_TOKEN,
    appSecrets: [config.META_APP_SECRET, config.INSTAGRAM_APP_SECRET].filter(
      (secret): secret is string => Boolean(secret),
    ),
    schedule: (task) =>
      after(() =>
        task().catch((error: unknown) =>
          console.error("[instagram] обработка события упала", error),
        ),
      ),
    onAccountId: (id) => {
      holder.orchardInstagramAccountId = id;
    },
  };
}
