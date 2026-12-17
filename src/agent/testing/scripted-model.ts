import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";

/** Что модель «ответит» на одном шаге: текст и/или вызовы инструментов. */
export type ScriptedStep = {
  text?: string;
  toolCalls?: { toolName: string; input: unknown }[];
  /** Сколько входных токенов прочитано из кэша — для проверки лога. */
  cacheRead?: number;
};

type StreamResult = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>;
type StreamPart =
  StreamResult["stream"] extends ReadableStream<infer T> ? T : never;

function chunks(step: ScriptedStep, stepIndex: number): StreamPart[] {
  const parts: StreamPart[] = [{ type: "stream-start", warnings: [] }];
  if (step.text) {
    const id = `text-${stepIndex}`;
    parts.push({ type: "text-start", id });
    // Текст приходит кусками, как при настоящем стриме.
    const characters = Array.from(step.text);
    for (let start = 0; start < characters.length; start += 12) {
      const delta = characters.slice(start, start + 12).join("");
      parts.push({ type: "text-delta", id, delta });
    }
    parts.push({ type: "text-end", id });
  }
  step.toolCalls?.forEach((call, index) => {
    parts.push({
      type: "tool-call",
      toolCallId: `call-${stepIndex}-${index}`,
      toolName: call.toolName,
      input: JSON.stringify(call.input),
    });
  });
  parts.push({
    type: "finish",
    finishReason: {
      unified: step.toolCalls?.length ? "tool-calls" : "stop",
      raw: undefined,
    },
    usage: {
      inputTokens: {
        total: 5000,
        noCache: 5000 - (step.cacheRead ?? 0),
        cacheRead: step.cacheRead,
        cacheWrite: undefined,
      },
      outputTokens: { total: 20, text: 20, reasoning: undefined },
    },
  });
  return parts;
}

/**
 * Mock-модель из AI SDK, которая по шагам отдаёт заранее заданные ответы. Запросы к ней лежат в
 * `model.doStreamCalls` — по ним тест проверяет, что ушло в модель.
 */
export function scriptedModel(steps: ScriptedStep[]): MockLanguageModelV4 {
  let call = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const index = Math.min(call++, steps.length - 1);
      return {
        stream: simulateReadableStream({
          chunks: chunks(steps[index]!, index),
        }),
      };
    },
  });
}

/** Модель, которая всегда падает с данной ошибкой. */
export function failingModel(error: unknown): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doStream: async () => {
      throw error;
    },
  });
}

/** Модель, которая принимает запрос и не отвечает — как зависший провайдер. */
export function silentModel(): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => {
      await new Promise((_, reject) => {
        abortSignal?.addEventListener("abort", () =>
          reject(abortSignal.reason),
        );
      });
      throw new Error("unreachable");
    },
  });
}
