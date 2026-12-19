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
  /** App ID приложения Meta (App settings → Basic): для обмена кода Unified Login на токен. */
  META_APP_ID: optional,
  /** App Secret приложения Meta: им Meta подписывает вебхук (`X-Hub-Signature-256`). */
  META_APP_SECRET: optional,
  /**
   * Второй секрет для подписи — Instagram App Secret из «API setup with Instagram login». Документация Meta
   * не говорит однозначно, каким секретом подписан вебхук, поэтому принимаем любой из двух.
   */
  INSTAGRAM_APP_SECRET: optional,
  /** Любая строка: та же вписывается в Verify token вебхука в App Dashboard. */
  INSTAGRAM_VERIFY_TOKEN: optional,
  /** Токен доступа (системный пользователь Unified Login или токен из «Generate token»). */
  INSTAGRAM_ACCESS_TOKEN: optional,
  /** Id Instagram-аккаунта магазина; пусто — берётся из вебхука, а без него — `me`. */
  INSTAGRAM_ACCOUNT_ID: optional,
  /**
   * Хост Graph API. Пусто — по токену: `IGAA…` (Instagram User token) → graph.instagram.com,
   * иначе (Unified Login, системный пользователь) → graph.facebook.com.
   */
  INSTAGRAM_GRAPH_HOST: optional,
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

/**
 * Переменные окружения, проверенные zod. Читаются лениво при первом обращении: код, которому ключи
 * не нужны, не падает без .env (на этом держится `npm run check`).
 */
export function env(): Env {
  // В разработке .env правят при запущенном `next dev` (ключи Instagram, адрес туннеля): не кэшируем, чтобы
  // новые значения подхватывались без перезапуска.
  if (!cached || process.env.NODE_ENV === "development") {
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
