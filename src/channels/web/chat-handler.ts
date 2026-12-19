import { randomUUID } from "node:crypto";
import {
  APICallError,
  consumeStream,
  createUIMessageStreamResponse,
  LoadAPIKeyError,
  RetryError,
  toUIMessageStream,
  type LanguageModel,
  type UIMessage,
  type UIMessageChunk,
} from "ai";
import { z } from "zod";
import {
  HISTORY_LIMIT,
  runAgent,
  type AgentTimeout,
  type AgentTurnLog,
} from "@/agent/run-agent";
import { cleanReplyText } from "@/agent/clean-reply";
import { shopContext } from "@/agent/shop-context";
import { createAgentTools } from "@/agent/tools";
import type { CartService } from "@/cart/cart-service";
import type { Catalog } from "@/catalog/catalog";
import type { CheckoutService } from "@/checkout/checkout-service";
import type {
  ConversationRepository,
  ConversationStatus,
} from "@/conversations/conversation-repository";
import {
  toAgentMessages,
  toClientMessages,
  type ChatMessageMetadata,
} from "@/conversations/ui-messages";

/** Сообщение клиента — не длиннее 1 000 символов. */
export const MAX_MESSAGE_LENGTH = 1000;

/** Не больше 20 сообщений клиента в минуту на посетителя. */
const RATE_LIMIT = { messages: 20, windowMs: 60_000 } as const;

export type WebChatDeps = {
  conversations: ConversationRepository;
  catalog: Catalog;
  cart: CartService;
  checkout: Pick<CheckoutService, "createLink" | "ordersForAgent">;
  model: LanguageModel;
  timezone: string;
  now?: () => Date;
  /** Блок знаний для тестов; в приложении собирается из файлов. */
  knowledge?: string;
  onLog?: (log: AgentTurnLog) => void;
  timeout?: AgentTimeout;
};

/** Ответ GET /api/chat: история и статус разговора для виджета. */
export type ChatState = {
  status: ConversationStatus;
  messages: UIMessage<ChatMessageMetadata>[];
};

const requestSchema = z.object({
  message: z.object({
    id: z.string().min(1).max(100),
    role: z.literal("user"),
    parts: z
      .array(z.object({ type: z.literal("text"), text: z.string() }))
      .min(1),
  }),
});

function errorResponse(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

const TIMEOUT_MESSAGE =
  "Продавец не успел ответить: сервис ИИ отвечает слишком долго. Попробуйте ещё раз.";

/** Понятная клиенту причина сбоя модели. Подробности — только в лог сервера. */
function chatErrorMessage(error: unknown): string {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  if (LoadAPIKeyError.isInstance(cause)) {
    return "Чат пока не настроен: у магазина нет ключа ИИ. Попробуйте позже.";
  }
  if (APICallError.isInstance(cause)) {
    if (cause.statusCode === 429) {
      return "Продавец сейчас перегружен: исчерпан лимит запросов к ИИ. Попробуйте через минуту.";
    }
    if (cause.statusCode === 503 || cause.statusCode === 529) {
      return "Сервис ИИ сейчас перегружен. Попробуйте ещё раз через минуту.";
    }
    if (cause.statusCode === 401 || cause.statusCode === 403) {
      return "Чат временно недоступен: ключ ИИ не принят. Попробуйте позже.";
    }
  }
  return "Не получилось ответить: сервис ИИ сейчас недоступен. Попробуйте ещё раз через минуту.";
}

/** История разговора посетителя для виджета. */
export function handleChatGet(
  visitorId: string | undefined,
  { conversations }: Pick<WebChatDeps, "conversations">,
): ChatState {
  const conversation = visitorId
    ? conversations.find("web", visitorId)
    : undefined;
  if (!conversation) {
    return { status: "active", messages: [] };
  }
  return {
    status: conversation.status,
    messages: toClientMessages(conversations.messages(conversation.id)),
  };
}

/**
 * Сообщение клиента с сайта. Сохраняет его, проверяет ограничения и статус разговора и, если разговор не
 * у менеджера, стримит ответ агента в формате useChat. Ответ агента сохраняется, когда стрим закончится.
 */
export async function handleChatPost(
  visitorId: string,
  body: unknown,
  deps: WebChatDeps,
): Promise<Response> {
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(400, "Не удалось прочитать сообщение.");
  }
  const { message } = parsed.data;
  const text = message.parts.map((part) => part.text).join("");
  if (text.trim() === "") {
    return errorResponse(400, "Сообщение пустое.");
  }
  if (text.length > MAX_MESSAGE_LENGTH) {
    return errorResponse(
      400,
      `Сообщение длиннее ${MAX_MESSAGE_LENGTH} символов. Сократите его, пожалуйста.`,
    );
  }

  const { conversations } = deps;
  const now = deps.now ?? (() => new Date());
  const conversation = conversations.findOrCreate("web", visitorId);
  const windowStart = new Date(now().getTime() - RATE_LIMIT.windowMs);
  if (
    conversations.countUserMessagesSince(conversation.id, windowStart) >=
    RATE_LIMIT.messages
  ) {
    return errorResponse(
      429,
      "Слишком много сообщений подряд: не больше 20 в минуту. Подождите немного.",
    );
  }

  try {
    conversations.appendMessage(conversation.id, {
      id: message.id,
      role: "user",
      parts: message.parts,
    });
  } catch {
    return errorResponse(409, "Это сообщение уже отправлено.");
  }

  // Разговор у менеджера: агент молчит, сообщение ждёт ответа человека.
  if (conversation.status === "handoff") {
    return Response.json({ status: "handoff" }, { status: 202 });
  }

  const history = toAgentMessages(
    conversations.messages(conversation.id, HISTORY_LIMIT),
  );
  const tools = createAgentTools({
    catalog: deps.catalog,
    conversations,
    cart: deps.cart,
    checkout: deps.checkout,
    conversationId: conversation.id,
  });
  // Статус заказа перепроверяется у Stripe, если он ещё не оплачен: агент отвечает на «оплатился?» по факту.
  // Сначала заказы, потом корзина: подтверждённая оплата очищает корзину.
  const orders = await deps.checkout.ordersForAgent(conversation.id);
  const shop = shopContext(
    await deps.cart.view(conversation.id),
    orders,
    deps.timezone,
  );

  let result: Awaited<ReturnType<typeof runAgent>>;
  try {
    result = await runAgent({
      model: deps.model,
      tools,
      history,
      channel: "web",
      timezone: deps.timezone,
      now: now(),
      knowledge: deps.knowledge,
      onLog: deps.onLog,
      timeout: deps.timeout,
      shop,
    });
  } catch (error) {
    console.error("[chat] агент не запустился", error);
    return errorResponse(500, chatErrorMessage(error));
  }

  const originalMessages: UIMessage[] = [
    { id: message.id, role: "user", parts: message.parts },
  ];
  const stream = toUIMessageStream({
    stream: result.stream,
    tools,
    originalMessages,
    generateMessageId: randomUUID,
    onError: (error) => {
      console.error("[chat] ошибка модели", error);
      return chatErrorMessage(error);
    },
    onEnd: ({ responseMessage }) => {
      // В базу — только ответ клиенту, без «рассуждений вслух»: виджет после ответа берёт историю с сервера,
      // а модель в следующих ходах не копирует испорченный формат.
      const cleaned: UIMessage["parts"] = [];
      for (const part of responseMessage.parts) {
        if (part.type !== "text") {
          cleaned.push(part);
          continue;
        }
        const text = cleanReplyText(part.text);
        if (text) cleaned.push({ ...part, text });
      }
      if (cleaned.some((part) => part.type !== "step-start")) {
        conversations.appendMessage(conversation.id, {
          id: responseMessage.id,
          role: "assistant",
          parts: cleaned,
        });
      }
    },
  });

  // Ход прерывается только по таймауту (сигнал клиента в модель не передаём): вместо немого `abort`
  // клиент получает понятную ошибку.
  const withTimeoutError = stream.pipeThrough(
    new TransformStream<UIMessageChunk, UIMessageChunk>({
      transform(chunk, controller) {
        controller.enqueue(
          chunk.type === "abort"
            ? { type: "error", errorText: TIMEOUT_MESSAGE }
            : chunk,
        );
      },
    }),
  );

  // consumeSseStream дочитывает стрим, даже если клиент закрыл вкладку: ответ всё равно сохранится.
  return createUIMessageStreamResponse({
    stream: withTimeoutError,
    consumeSseStream: ({ stream }) => consumeStream({ stream }),
  });
}
