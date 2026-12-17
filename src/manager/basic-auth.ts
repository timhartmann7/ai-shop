import { createHash, timingSafeEqual } from "node:crypto";

export type BasicAuthResult = "ok" | "unauthorized" | "not-configured";

/** Заголовок ответа 401: браузер покажет окно входа. */
export const BASIC_AUTH_CHALLENGE =
  'Basic realm="Orchard manager", charset="UTF-8"';

/** Сравнение без утечки по времени: сравниваем хэши одинаковой длины. */
function sameSecret(a: string, b: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

/**
 * Проверка Basic Auth страницы менеджера. Имя пользователя любое, пароль — MANAGER_PASSWORD.
 * Без пароля в .env страница закрыта совсем, а не открыта всем.
 */
export function checkBasicAuth(
  authorization: string | null,
  password: string | undefined,
): BasicAuthResult {
  if (!password) {
    return "not-configured";
  }
  const match = authorization?.match(/^Basic\s+([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    return "unauthorized";
  }
  const decoded = Buffer.from(match[1]!, "base64").toString("utf8");
  const separator = decoded.indexOf(":");
  if (separator < 0) {
    return "unauthorized";
  }
  return sameSecret(decoded.slice(separator + 1), password)
    ? "ok"
    : "unauthorized";
}
