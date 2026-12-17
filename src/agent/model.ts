import { anthropic } from "@ai-sdk/anthropic";
import { google } from "@ai-sdk/google";

const models = {
  /**
   * Основная. Бесплатный ключ, ответ ~1–2 с; на нашем промпте не выводит клиенту рассуждения (замер 2026-12-17:
   * 0 утечек из 9, у 3.5 Flash-Lite — 2 из 9). Preview: если Google её уберёт — переключиться на geminiLite.
   */
  geminiLitePreview: google("gemini-3.1-flash-lite-preview"),
  /** Стабильная Flash-Lite: ~15 запросов в минуту и ~500 в сутки, но иногда пишет рассуждения в ответ. */
  geminiLite: google("gemini-3.5-flash-lite"),
  /** Сильнее, но на бесплатном ключе только 5 запросов в минуту и 20 в сутки. */
  gemini: google("gemini-3.8-flash"),
  claude: anthropic("claude-sonnet-5-5"),
};

/**
 * Модель агента. Смена модели — правка ОДНОЙ строки ниже (`models.geminiLitePreview` / `models.geminiLite` /
 * `models.gemini` / `models.claude`) и ключа в .env. Остальной код от провайдера не зависит.
 */
export const model = models.geminiLitePreview;
