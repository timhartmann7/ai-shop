import { randomUUID } from "node:crypto";
import {
  consumeStream,
  toUIMessageStream,
  type LanguageModel,
  type UIMessage,
} from "ai";
import {
  HISTORY_LIMIT,
  runAgent,
  type AgentTimeout,
  type AgentTurnLog,
} from "@/agent/run-agent";
import { shopContext } from "@/agent/shop-context";
import { createAgentTools } from "@/agent/tools";
import type { CartService } from "@/cart/cart-service";
import type { Catalog } from "@/catalog/catalog";
import type { CheckoutService } from "@/checkout/checkout-service";
import type {
  Conversation,
  ConversationRepository,
} from "@/conversations/conversation-repository";
import { toAgentMessages } from "@/conversations/ui-messages";
import type { InstagramEventRepository } from "./event-repository";
import { outgoingMessages, summarizeTurn } from "./outgoing";
import type { InstagramSender, OutgoingMessage } from "./send-api";
import { isValidSignature } from "./signature";
import { truncateUtf8 } from "./text";
import { parseInstagramWebhook, type InstagramEvent } from "./webhook-payload";

/** Meta разрешает писать клиенту 24 часа после его последнего сообщения. */
const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Не больше 20 сообщений клиента в минуту: остальные сохраняются, но агент на них не отвечает. */
const RATE_LIMIT = { messages: 20, windowMs: 60_000 } as const;

/** Эхо нашего ответа может прийти раньше, чем Send API вернёт id сообщения: ждём, прежде чем разбирать эхо. */
const ECHO_DELAY_MS = 5_000;

export const ATTACHMENT_REPLY =
  "Пока я понимаю только текст. Напишите, пожалуйста, словами, что вас интересует.";

const FAILURE_REPLY =
  "Не получилось ответить: сервис сейчас недоступен. Напишите, пожалуйста, ещё раз через минуту.";

export type InstagramDeps = {
  conversations: ConversationRepository;
  events: InstagramEventRepository;
  catalog: Catalog;
  cart: CartService;
  checkout: Pick<CheckoutService, "createLink" | "ordersForAgent">;
  model: LanguageModel;
  sender: InstagramSender;
  timezone: string;
  /** Публичный адрес сайта (туннель или домен): по нему Meta скачивает фото. */
  baseUrl: string;
  verifyToken: string | undefined;
  /** Секреты, которыми может быть подписан вебхук (META_APP_SECRET, INSTAGRAM_APP_SECRET). */
  appSecrets: string[];
  /** Запускает работу после ответа Meta (`after` из next/server; в тестах — сбор промисов). */
  schedule: (task: () => Promise<void>) => void;
  /** Сообщает id аккаунта магазина из вебхука — для отправки, если INSTAGRAM_ACCOUNT_ID не задан. */
  onAccountId?: (accountId: string) => void;
  now?: () => Date;
  knowledge?: string;
  onLog?: (log: AgentTurnLog) => void;
  timeout?: AgentTimeout;
  echoDelayMs?: number;
};

const text = (body: string, status: number) =>
  new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });

/**
 * Проверка вебхука: Meta шлёт `GET ?hub.mode=subscribe&hub.verify_token=…&hub.challenge=…` и ждёт в ответ
 * `hub.challenge` как есть.
 */
export function handleInstagramVerify(
  url: URL,
  verifyToken: string | undefined,
): Response {
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  if (!verifyToken) {
    console.error("[instagram] INSTAGRAM_VERIFY_TOKEN не задан");
    return text("Verify token is not configured", 500);
  }
  if (mode !== "subscribe" || token !== verifyToken || !challenge) {
    console.warn("[instagram] проверка вебхука не прошла: неверный токен");
    return text("Forbidden", 403);
  }
  console.info("[instagram] Meta подтвердила адрес вебхука");
  return text(challenge, 200);
}

/** Очередь на разговор: сообщения одного клиента обрабатываются по порядку, а не двумя ходами агента сразу. */
const queues = new Map<string, Promise<void>>();

function enqueue(key: string, task: () => Promise<void>): Promise<void> {
  const previous = queues.get(key) ?? Promise.resolve();
  const next = previous.then(task, task).finally(() => {
    if (queues.get(key) === next) {
      queues.delete(key);
    }
  });
  queues.set(key, next);
  return next;
}

/**
 * Событие вебхука. Подпись проверяется по СЫРОМУ телу, неверная → 401 и тело не разбирается. Входящие сообщения
 * «занимаются» в `instagram_events` сразу (повтор вебхука — пропуск), а ход агента идёт после ответа 200:
 * Meta ждёт быстрый ответ и повторяет недоставленное до 36 часов.
 */
export function handleInstagramWebhook(
  rawBody: string,
  signature: string | null,
  deps: InstagramDeps,
): Response {
  if (deps.appSecrets.length === 0) {
    console.error("[instagram] META_APP_SECRET не задан");
    return text("App secret is not configured", 500);
  }
  if (!isValidSignature(rawBody, signature, deps.appSecrets)) {
    console.warn("[instagram] вебхук с неверной подписью отклонён");
    return text("Invalid signature", 401);
  }
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return text("Invalid JSON", 400);
  }
  const events = parseInstagramWebhook(body);
  for (const event of events) {
    deps.onAccountId?.(event.accountId);
    if (event.kind === "echo") {
      deps.schedule(() => handleEcho(event, deps));
      continue;
    }
    if (!deps.events.claimIncoming(event.mid)) {
      console.info(`[instagram] повтор сообщения ${event.mid} пропущен`);
      continue;
    }
    deps.schedule(() =>
      enqueue(event.customerId, () => handleIncoming(event, deps)),
    );
  }
  return text("EVENT_RECEIVED", 200);
}

/** Отправляет сообщения по очереди; id отправленных запоминает, чтобы их эхо не стало «ответом менеджера». */
export async function sendAll(
  customerId: string,
  messages: readonly OutgoingMessage[],
  deps: Pick<InstagramDeps, "sender" | "events">,
): Promise<boolean> {
  let allSent = true;
  for (const message of messages) {
    const result = await deps.sender.send(customerId, message);
    if (result.ok) {
      if (result.messageId) {
        deps.events.recordOutgoing(result.messageId);
      }
    } else {
      allSent = false;
      console.error(
        `[instagram] Send API не принял ${message.type} (HTTP ${result.status}): ${result.error}`,
      );
    }
  }
  return allSent;
}

/** Окно 24 часа открыто: клиент писал не раньше чем сутки назад. */
export function replyWindowOpen(
  conversation: Conversation,
  conversations: ConversationRepository,
  now: Date,
): boolean {
  const last = conversations.lastUserMessageAt(conversation.id);
  return last !== undefined && now.getTime() - last.getTime() < REPLY_WINDOW_MS;
}

async function handleIncoming(
  event: Extract<InstagramEvent, { kind: "text" | "attachment" }>,
  deps: InstagramDeps,
): Promise<void> {
  const { conversations } = deps;
  const now = deps.now ?? (() => new Date());
  const conversation = conversations.findOrCreate(
    "instagram",
    event.customerId,
  );
  const windowStart = new Date(now().getTime() - RATE_LIMIT.windowMs);
  const tooMany =
    conversations.countUserMessagesSince(conversation.id, windowStart) >=
    RATE_LIMIT.messages;

  const userText =
    event.kind === "text"
      ? truncateUtf8(event.text, 4000)
      : "[Клиент прислал вложение без текста]";
  conversations.appendMessage(conversation.id, {
    id: `ig:${event.mid}`,
    role: "user",
    parts: [{ type: "text", text: userText }],
  });

  // Разговор у менеджера: агент молчит, сообщение ждёт ответа человека в /manager.
  if (conversations.byId(conversation.id)?.status === "handoff") {
    return;
  }
  if (tooMany) {
    console.warn(
      `[instagram] ${event.customerId}: больше 20 сообщений в минуту`,
    );
    return;
  }
  if (event.kind === "attachment") {
    conversations.appendMessage(conversation.id, {
      role: "assistant",
      parts: [{ type: "text", text: ATTACHMENT_REPLY }],
    });
    await sendAll(
      event.customerId,
      [{ type: "text", text: ATTACHMENT_REPLY }],
      deps,
    );
    return;
  }

  try {
    const response = await agentTurn(conversation.id, deps, now());
    const summary = summarizeTurn(response.parts, deps.baseUrl);
    const pricing =
      summary.cartTouched || summary.checkout
        ? await deps.cart.view(conversation.id)
        : undefined;
    const messages = outgoingMessages(summary, pricing, deps.baseUrl);
    if (messages.length === 0) {
      console.warn("[instagram] агент не дал ответа клиенту");
      return;
    }
    await sendAll(event.customerId, messages, deps);
  } catch (error) {
    console.error("[instagram] ход агента не удался", error);
    await sendAll(
      event.customerId,
      [{ type: "text", text: FAILURE_REPLY }],
      deps,
    );
  }
}

/** Ход агента без стрима: дочитываем ответ целиком и сохраняем его в разговор, как это делает сайт. */
async function agentTurn(
  conversationId: string,
  deps: InstagramDeps,
  now: Date,
): Promise<UIMessage> {
  const { conversations } = deps;
  const history = toAgentMessages(
    conversations.messages(conversationId, HISTORY_LIMIT),
  );
  const tools = createAgentTools({
    catalog: deps.catalog,
    conversations,
    cart: deps.cart,
    checkout: deps.checkout,
    conversationId,
  });
  const orders = await deps.checkout.ordersForAgent(conversationId);
  const shop = shopContext(
    await deps.cart.view(conversationId),
    orders,
    deps.timezone,
  );
  const result = await runAgent({
    model: deps.model,
    tools,
    history,
    channel: "instagram",
    timezone: deps.timezone,
    now,
    knowledge: deps.knowledge,
    onLog: deps.onLog,
    timeout: deps.timeout,
    shop,
  });

  let response: UIMessage | undefined;
  let failure: unknown;
  const stream = toUIMessageStream({
    stream: result.stream,
    tools,
    generateMessageId: randomUUID,
    onError: (error) => {
      failure = error;
      return "error";
    },
    onEnd: ({ responseMessage }) => {
      response = responseMessage;
    },
  });
  await consumeStream({ stream });
  if (failure || !response) {
    throw failure ?? new Error("агент не вернул ответ");
  }

  // В базу — те же части, что увидел клиент: текст уже без «рассуждений» и markdown.
  const summary = summarizeTurn(response.parts, deps.baseUrl);
  const parts: UIMessage["parts"] = [];
  let textSaved = false;
  for (const part of response.parts) {
    if (part.type === "text") {
      if (!textSaved && summary.text) {
        parts.push({ ...part, text: summary.text });
        textSaved = true;
      }
      continue;
    }
    parts.push(part);
  }
  if (parts.some((part) => part.type !== "step-start")) {
    conversations.appendMessage(conversationId, {
      id: response.id,
      role: "assistant",
      parts,
    });
  }
  return response;
}

/**
 * Эхо — сообщение, которое ушло от имени магазина. Наше собственное (ответ агента, менеджера из /manager)
 * пропускаем. Остальное написал менеджер прямо в приложении Instagram: сохраняем в разговор с ролью manager,
 * чтобы агент и /manager видели его. Агента эхо не будит.
 */
async function handleEcho(
  event: Extract<InstagramEvent, { kind: "echo" }>,
  deps: InstagramDeps,
): Promise<void> {
  await new Promise((resolve) =>
    setTimeout(resolve, deps.echoDelayMs ?? ECHO_DELAY_MS),
  );
  if (deps.events.isOwnMessage(event.mid) || !event.text) {
    return;
  }
  if (!deps.events.claimEcho(event.mid)) {
    return;
  }
  const conversation = deps.conversations.find("instagram", event.customerId);
  if (!conversation) {
    return;
  }
  deps.conversations.appendMessage(conversation.id, {
    role: "manager",
    parts: [{ type: "text", text: event.text }],
  });
}
