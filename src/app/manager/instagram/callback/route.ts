import { join } from "node:path";
import {
  exchangeCode,
  OAUTH_CALLBACK_PATH,
  upsertEnvFile,
} from "@/channels/instagram/oauth";
import { env } from "@/config/env";

const page = (title: string, lines: string[], status = 200) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><title>${title}</title>` +
      `<body style="font:16px system-ui;max-width:640px;margin:48px auto;line-height:1.5">` +
      `<h1>${title}</h1>${lines.map((line) => `<p>${line}</p>`).join("")}</body>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } },
  );

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ]!,
  );

/**
 * Redirect URL конфигурации Unified Login. Сюда Meta возвращает владельца после входа с кодом; код меняется на
 * токен, в разработке токен и id аккаунта пишутся в .env. Страница под Basic Auth менеджера (proxy.ts).
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const error = url.searchParams.get("error_description");
  if (error) {
    return page("Вход не выполнен", [escape(error)], 400);
  }
  const code = url.searchParams.get("code");
  if (!code) {
    return page(
      "Нет кода авторизации",
      ["Откройте Login URL из App Dashboard."],
      400,
    );
  }
  const { META_APP_ID, META_APP_SECRET, PUBLIC_BASE_URL } = env();
  if (!META_APP_ID || !META_APP_SECRET) {
    return page(
      "Не настроено",
      [
        "Заполните META_APP_ID и META_APP_SECRET в .env и откройте Login URL ещё раз.",
      ],
      500,
    );
  }
  const result = await exchangeCode(code, {
    appId: META_APP_ID,
    appSecret: META_APP_SECRET,
    redirectUri: `${PUBLIC_BASE_URL}${OAUTH_CALLBACK_PATH}`,
  });
  if (!result.ok) {
    console.error(`[instagram] обмен кода на токен не удался: ${result.error}`);
    return page("Токен не получен", [escape(result.error)], 502);
  }

  const account = result.accounts.length === 1 ? result.accounts[0] : undefined;
  const lines = [
    `Токен получен (${escape(result.accessToken.slice(0, 6))}…${
      result.expiresIn
        ? `, действует ${Math.round(result.expiresIn / 86400)} дн.`
        : ", бессрочный"
    }).`,
    result.accounts.length
      ? `Instagram-аккаунты: ${result.accounts
          .map((item) => escape(`${item.username ?? "?"} (${item.id})`))
          .join(", ")}.`
      : `Список Instagram-аккаунтов не получен${
          result.accountsError ? `: ${escape(result.accountsError)}` : ""
        }. Id возьмётся из первого вебхука.`,
  ];
  if (process.env.NODE_ENV === "development") {
    await upsertEnvFile(join(process.cwd(), ".env"), {
      INSTAGRAM_ACCESS_TOKEN: result.accessToken,
      ...(account ? { INSTAGRAM_ACCOUNT_ID: account.id } : {}),
    });
    lines.push(
      `Записано в .env: INSTAGRAM_ACCESS_TOKEN${account ? " и INSTAGRAM_ACCOUNT_ID" : ""}. Перезапуск не нужен.`,
    );
  } else {
    lines.push(
      "Вне режима разработки токен в .env не записывается: получите его локально и перенесите на сервер.",
    );
  }
  console.info(
    `[instagram] получен токен Unified Login, аккаунтов: ${result.accounts.length}`,
  );
  return page("Instagram подключён", lines);
}
