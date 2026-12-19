import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Проверяет `X-Hub-Signature-256: sha256=<hex>` — HMAC-SHA256 СЫРОГО тела запроса ключом App Secret.
 * Подходит любой из переданных секретов (см. `INSTAGRAM_APP_SECRET` в env.ts). Сравнение — за постоянное время.
 */
export function isValidSignature(
  rawBody: string,
  header: string | null,
  secrets: readonly string[],
): boolean {
  const match = header?.match(/^sha256=([0-9a-f]{64})$/i);
  if (!match) {
    return false;
  }
  const received = Buffer.from(match[1]!.toLowerCase(), "hex");
  return secrets.some((secret) => {
    const expected = createHmac("sha256", secret).update(rawBody).digest();
    return timingSafeEqual(expected, received);
  });
}

/** Подпись для тестов и ручной проверки вебхука через curl. */
export function signBody(rawBody: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
}
