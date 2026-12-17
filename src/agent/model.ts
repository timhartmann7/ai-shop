import { anthropic } from "@ai-sdk/anthropic";
import { google } from "@ai-sdk/google";

const models = {
  /** Основная: на бесплатном ключе ~15 запросов в минуту и ~500 в сутки. */
  geminiLite: google("gemini-3.5-flash-lite"),
  /** Сильнее, но на бесплатном ключе только 5 запросов в минуту и 20 в сутки. */
  gemini: google("gemini-3.8-flash"),
  claude: anthropic("claude-sonnet-5-5"),
};

/**
 * Модель агента. Смена модели — правка ОДНОЙ строки ниже (`models.geminiLite` / `models.gemini` /
 * `models.claude`) и ключа в .env. Остальной код от провайдера не зависит: опции кэша заданы для всех сразу.
 */
export const model = models.geminiLite;
