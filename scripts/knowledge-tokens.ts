/**
 * Точный размер блока знаний в токенах через API провайдера текущей модели (src/agent/model.ts).
 * Запуск: `npm run knowledge:tokens`. Нужен ключ провайдера в .env.
 */
import { model } from "@/agent/model";
import { KNOWLEDGE_MIN_TOKENS, knowledgeBlock } from "@/agent/knowledge";
import { loadEnv } from "./load-env";

loadEnv();

type Model = { provider: string; modelId: string };

function requireKey(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Нет ${name} в .env: без ключа провайдер не посчитает токены.`,
    );
  }
  return value;
}

async function countWithGoogle(modelId: string, text: string): Promise<number> {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:countTokens`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": requireKey("GOOGLE_GENERATIVE_AI_API_KEY"),
      },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text }] }] }),
    },
  );
  if (!response.ok) {
    throw new Error(
      `Gemini countTokens: ${response.status} ${await response.text()}`,
    );
  }
  const { totalTokens } = (await response.json()) as { totalTokens: number };
  return totalTokens;
}

async function countWithAnthropic(
  modelId: string,
  text: string,
): Promise<number> {
  const count = async (system: string | undefined) => {
    const response = await fetch(
      "https://api.anthropic.com/v1/messages/count_tokens",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": requireKey("ANTHROPIC_API_KEY"),
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: modelId,
          ...(system ? { system } : {}),
          messages: [{ role: "user", content: "." }],
        }),
      },
    );
    if (!response.ok) {
      throw new Error(
        `Anthropic count_tokens: ${response.status} ${await response.text()}`,
      );
    }
    return ((await response.json()) as { input_tokens: number }).input_tokens;
  };
  // Вычитаем служебные токены пустого запроса: остаётся сам блок.
  return (await count(text)) - (await count(undefined));
}

async function main() {
  const { provider, modelId } = model as unknown as Model;
  const block = await knowledgeBlock();
  const tokens = provider.startsWith("google")
    ? await countWithGoogle(modelId, block)
    : provider.startsWith("anthropic")
      ? await countWithAnthropic(modelId, block)
      : undefined;
  if (tokens === undefined) {
    throw new Error(`Не умею считать токены для провайдера ${provider}.`);
  }
  const ok = tokens > KNOWLEDGE_MIN_TOKENS;
  console.log(`Модель:        ${provider} / ${modelId}`);
  console.log(`Символов:      ${block.length}`);
  console.log(
    `Токенов:       ${tokens} (${(block.length / tokens).toFixed(2)} символа на токен)`,
  );
  console.log(
    `Порог кэша:    > ${KNOWLEDGE_MIN_TOKENS} — ${ok ? "выполнен" : "НЕ выполнен"}`,
  );
  if (!ok) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
