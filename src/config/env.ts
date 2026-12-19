import { z } from "zod";

/** Пустая строка в .env значит «не задано»: так шаблон из .env.example не ломает проверку. */
const optional = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().optional(),
);

const timezone = z.string().refine((value) => {
  try {
    new Intl.DateTimeFormat("ru-RU", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, "ожидается часовой пояс IANA, например America/New_York");

const envSchema = z.object({
  GOOGLE_GENERATIVE_AI_API_KEY: optional,
  ANTHROPIC_API_KEY: optional,
  DATABASE_PATH: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().default("data/orchard.db"),
  ),
  STORE_TIMEZONE: z.preprocess(
    (value) => (value === "" ? undefined : value),
    timezone.default("America/New_York"),
  ),
  MANAGER_PASSWORD: optional,
  /** Публичный адрес сайта: на него Stripe возвращает клиента после оплаты. */
  PUBLIC_BASE_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .url({ protocol: /^https?$/ })
      .default("http://localhost:3000")
      .transform((value) => value.replace(/\/+$/, "")),
  ),
  STRIPE_SECRET_KEY: optional,
  STRIPE_WEBHOOK_SECRET: optional,
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

/**
 * Переменные окружения, проверенные zod. Читаются лениво при первом обращении: код, которому ключи
 * не нужны, не падает без .env (на этом держится `npm run check`).
 */
export function env(): Env {
  if (!cached) {
    const result = envSchema.safeParse(process.env);
    if (!result.success) {
      throw new Error(
        `Переменные окружения не прошли проверку:\n${z.prettifyError(result.error)}`,
      );
    }
    cached = result.data;
  }
  return cached;
}
