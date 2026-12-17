/** Скрипты запускаются вне Next.js, поэтому .env читаем сами. Без файла — берём окружение как есть. */
export function loadEnv(): void {
  try {
    process.loadEnvFile(".env");
  } catch {
    // .env нет — переменные могут прийти из окружения
  }
}
