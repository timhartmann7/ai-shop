import {
  convertToModelMessages,
  isStepCount,
  streamText,
  type LanguageModel,
  type LanguageModelUsage,
  type ProviderMetadata,
  type SystemModelMessage,
  type UIMessage,
} from "ai";
import type { Channel } from "@/conversations/conversation-repository";
import { knowledgeBlock } from "./knowledge";
import type { AgentTools } from "./tools";

/** Сколько последних сообщений разговора видит модель. */
export const HISTORY_LIMIT = 20;

/** Предел шагов агента (вызов инструмента + ответ) за один ход. */
const MAX_STEPS = 5;

/**
 * Клиент не должен ждать минутами, если провайдер перегружен или завис: один повтор и предел на весь ход.
 * Первый кусок ответа ждём до 30 с, весь ход — до 60 с; дальше клиент получит понятную ошибку.
 */
const MAX_RETRIES = 1;
const TIMEOUT: AgentTimeout = { totalMs: 60_000, firstChunkMs: 30_000 };

export type AgentTimeout = { totalMs: number; firstChunkMs: number };

/**
 * Памятка главных правил в конце промпта: слабая модель (Flash-Lite) лучше держит то, что стоит ближе
 * к вопросу клиента, чем правила в начале 10-тысячного блока знаний.
 */
const REMINDER =
  "Памятка перед ответом: 1–3 предложения одним абзацем, без списков, если клиент не просил перечислить, и не больше одного вопроса; " +
  "цены и наличие — только из каталога, цену, которую назвал клиент, не повторяй даже в отказе; " +
  "если варианта нет в наличии — сразу назови ближайший доступный с ценой; " +
  "на вопросы о цене, наличии, доставке и акциях отвечай сам; " +
  "handoff_to_manager — только при возврате или обмене, жалобе, просьбе позвать человека или студенческой скидке.";

/** Агент пообещал передать разговор менеджеру — по этой фразе код страхует пропущенный вызов инструмента. */
const HANDOFF_PROMISE = /переда(ю|л|м)[^.!?]{0,40}менеджер/i;

const CHANNEL_NAMES: Record<Channel, string> = {
  web: "чат на сайте (можно **жирный**)",
  instagram: "директ Instagram (только текст, без разметки)",
};

/** Короткое служебное сообщение после блока знаний. Меняется от запроса к запросу и поэтому не кэшируется. */
export function dynamicContext(
  now: Date,
  timezone: string,
  channel: Channel,
): string {
  const time = new Intl.DateTimeFormat("ru-RU", {
    timeZone: timezone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(now);
  return [
    `Служебная информация, не от клиента. Сейчас по времени магазина: ${time}. Канал: ${CHANNEL_NAMES[channel]}.`,
    REMINDER,
  ].join("\n");
}

/**
 * Системная часть запроса: сначала блок знаний с точкой кэша (Claude — явно на 1 час, Gemini — неявный кэш
 * по общему префиксу), затем динамика. Порядок важен: всё изменчивое идёт после кэшируемого блока.
 */
function agentInstructions(
  knowledge: string,
  dynamic: string,
): SystemModelMessage[] {
  return [
    {
      role: "system",
      content: knowledge,
      providerOptions: {
        anthropic: { cacheControl: { type: "ephemeral", ttl: "1h" } },
      },
    },
    { role: "system", content: dynamic },
  ];
}

/** Опции под каждого провайдера сразу: чужие опции провайдер игнорирует. Короткие ответы — мало размышлений. */
const PROVIDER_OPTIONS = {
  anthropic: { effort: "low" },
  google: { thinkingConfig: { thinkingLevel: "low" } },
};

export type AgentTurnLog = {
  model: string;
  steps: number;
  inputTokens: number | undefined;
  cacheReadTokens: number | undefined;
  cacheWriteTokens: number | undefined;
  outputTokens: number | undefined;
  ms: number;
};

/** Сколько прочитано из кэша: стандартное поле usage, а у Gemini — ещё и метаданные провайдера. */
function cacheReadTokens(
  usage: LanguageModelUsage,
  providerMetadata: ProviderMetadata | undefined,
): number | undefined {
  const fromUsage = usage.inputTokenDetails.cacheReadTokens;
  if (fromUsage !== undefined) {
    return fromUsage;
  }
  const google = providerMetadata?.google as
    { usageMetadata?: { cachedContentTokenCount?: number } } | undefined;
  return google?.usageMetadata?.cachedContentTokenCount;
}

export function formatTurnLog(log: AgentTurnLog): string {
  const value = (n: number | undefined) => (n === undefined ? "—" : String(n));
  return [
    "[agent]",
    `model=${log.model}`,
    `steps=${log.steps}`,
    `input=${value(log.inputTokens)}`,
    `cacheRead=${value(log.cacheReadTokens)}`,
    `cacheWrite=${value(log.cacheWriteTokens)}`,
    `output=${value(log.outputTokens)}`,
    `ms=${log.ms}`,
  ].join(" ");
}

function lastUserText(history: readonly UIMessage[]): string {
  const last = [...history]
    .reverse()
    .find((message) => message.role === "user");
  return (
    last?.parts
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join(" ") ?? ""
  );
}

export type RunAgentOptions = {
  model: LanguageModel;
  tools: AgentTools;
  /** История разговора для модели (см. toAgentMessages); берутся последние HISTORY_LIMIT сообщений. */
  history: readonly UIMessage[];
  channel: Channel;
  timezone: string;
  now?: Date;
  /** Блок знаний; по умолчанию — собранный из настоящих файлов. */
  knowledge?: string;
  onLog?: (log: AgentTurnLog) => void;
  /** Пределы времени хода; в тестах — короче. */
  timeout?: AgentTimeout;
};

/**
 * Один ход агента, не зависящий от канала. Возвращает результат streamText: сайт превращает его в стрим
 * для useChat, Instagram (слайс 4) дождётся текста целиком.
 */
export async function runAgent({
  model,
  tools,
  history,
  channel,
  timezone,
  now = new Date(),
  knowledge,
  onLog = (log) => console.info(formatTurnLog(log)),
  timeout = TIMEOUT,
}: RunAgentOptions) {
  const block = knowledge ?? (await knowledgeBlock());
  const messages = await convertToModelMessages(history.slice(-HISTORY_LIMIT), {
    tools,
  });
  const startedAt = Date.now();

  return streamText({
    model,
    tools,
    instructions: agentInstructions(
      block,
      dynamicContext(now, timezone, channel),
    ),
    messages,
    stopWhen: isStepCount(MAX_STEPS),
    maxRetries: MAX_RETRIES,
    timeout,
    // После передачи менеджеру агент только прощается одной фразой и больше ничего не вызывает.
    prepareStep: ({ steps }) =>
      steps.some((step) =>
        step.toolCalls.some((call) => call.toolName === "handoff_to_manager"),
      )
        ? { toolChoice: "none" }
        : {},
    providerOptions: PROVIDER_OPTIONS,
    onAbort: ({ steps }) => {
      console.warn(
        `[agent] ход прерван по таймауту: шагов ${steps.length}, ${Date.now() - startedAt} мс`,
      );
    },
    onEnd: async (event) => {
      // Страховка: модель написала «передаю менеджеру», но не вызвала инструмент. Обещание клиенту должно
      // быть правдой, поэтому разговор передаёт код.
      const handedOff = event.steps.some((step) =>
        step.toolCalls.some((call) => call.toolName === "handoff_to_manager"),
      );
      const text = event.steps.map((step) => step.text).join(" ");
      if (!handedOff && HANDOFF_PROMISE.test(text)) {
        console.warn(
          "[agent] обещал передать менеджеру без вызова инструмента — передаёт код",
        );
        await tools.handoff_to_manager.execute?.(
          {
            reason: "other",
            summary:
              `Агент пообещал передать разговор менеджеру: ${lastUserText(history)}`.slice(
                0,
                300,
              ),
          },
          { toolCallId: "safety-net", messages: [], context: {} },
        );
      }
      onLog({
        model: `${event.model.provider}/${event.model.modelId}`,
        steps: event.stepNumber + 1,
        inputTokens: event.totalUsage.inputTokens,
        cacheReadTokens: cacheReadTokens(
          event.totalUsage,
          event.providerMetadata,
        ),
        cacheWriteTokens: event.totalUsage.inputTokenDetails.cacheWriteTokens,
        outputTokens: event.totalUsage.outputTokens,
        ms: Date.now() - startedAt,
      });
    },
  });
}
