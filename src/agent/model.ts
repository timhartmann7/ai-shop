import { anthropic } from "@ai-sdk/anthropic";
import { google } from "@ai-sdk/google";

const models = {
  gemini: google("gemini-3.8-flash"),
  claude: anthropic("claude-sonnet-5-5"),
};

/**
 * Модель агента. Смена модели — правка ОДНОЙ строки ниже (`models.gemini` ↔ `models.claude`) и ключа в .env.
 * Остальной код от провайдера не зависит: опции кэша заданы для обоих провайдеров сразу.
 */
export const model = models.gemini;
