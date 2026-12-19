import { readFile, writeFile } from "node:fs/promises";

const GRAPH = "https://graph.facebook.com/v27.0";

/** Путь, который регистрируется в App Dashboard как Redirect URL конфигурации Unified Login. */
export const OAUTH_CALLBACK_PATH = "/manager/instagram/callback";

type InstagramAccount = { id: string; username?: string };

type OAuthResult =
  | {
      ok: true;
      accessToken: string;
      expiresIn: number | undefined;
      accounts: InstagramAccount[];
      accountsError: string | undefined;
    }
  | { ok: false; error: string };

/**
 * Обмен кода Facebook Login for Business (конфигурация «Instagram API (Unified Login)») на токен системного
 * пользователя бизнеса клиента: `GET graph.facebook.com/v27.0/oauth/access_token`. Затем — Instagram-аккаунты,
 * доступные токену (`/me/assigned_instagram_accounts`), чтобы взять id аккаунта магазина.
 */
export async function exchangeCode(
  code: string,
  options: {
    appId: string;
    appSecret: string;
    redirectUri: string;
    fetch?: typeof fetch;
  },
): Promise<OAuthResult> {
  const fetchImpl = options.fetch ?? fetch;
  const url = new URL(`${GRAPH}/oauth/access_token`);
  url.searchParams.set("client_id", options.appId);
  url.searchParams.set("client_secret", options.appSecret);
  url.searchParams.set("redirect_uri", options.redirectUri);
  url.searchParams.set("code", code);
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: { message?: string };
  };
  if (!response.ok || !body.access_token) {
    return {
      ok: false,
      error: body.error?.message ?? `HTTP ${response.status}`,
    };
  }
  const accounts = await fetchImpl(
    `${GRAPH}/me/assigned_instagram_accounts?fields=id,username`,
    {
      headers: { authorization: `Bearer ${body.access_token}` },
      signal: AbortSignal.timeout(15_000),
    },
  );
  const accountsBody = (await accounts.json().catch(() => ({}))) as {
    data?: InstagramAccount[];
    error?: { message?: string };
  };
  return {
    ok: true,
    accessToken: body.access_token,
    expiresIn: body.expires_in,
    accounts: accountsBody.data ?? [],
    accountsError: accounts.ok
      ? undefined
      : (accountsBody.error?.message ?? `HTTP ${accounts.status}`),
  };
}

/** Записывает или заменяет переменные в .env (только для локальной разработки). */
export async function upsertEnvFile(
  path: string,
  values: Record<string, string>,
): Promise<void> {
  let text = await readFile(path, "utf8").catch(() => "");
  for (const [key, value] of Object.entries(values)) {
    const line = `${key}=${value}`;
    const pattern = new RegExp(`^${key}=.*$`, "m");
    text = pattern.test(text)
      ? text.replace(pattern, () => line)
      : `${text.replace(/\n?$/, "\n")}${line}\n`;
  }
  await writeFile(path, text);
}
