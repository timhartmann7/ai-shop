/** Версия Graph API из актуальной документации Instagram Platform (декабрь 2026). */
const GRAPH_API_VERSION = "v27.0";

/** Одно исходящее сообщение в директ. */
export type OutgoingMessage =
  | { type: "text"; text: string }
  | { type: "image"; url: string }
  | {
      type: "payment";
      title: string;
      subtitle: string;
      imageUrl: string | undefined;
      url: string;
      buttonTitle: string;
    };

type SendResult =
  | { ok: true; messageId: string | undefined }
  | { ok: false; status: number; error: string };

/** Отправка в директ. В тестах — заглушка, в приложении — Graph API. */
export type InstagramSender = {
  send(customerId: string, message: OutgoingMessage): Promise<SendResult>;
};

/** Тело запроса Send API для одного сообщения. */
export function sendApiBody(customerId: string, message: OutgoingMessage) {
  const recipient = { id: customerId };
  switch (message.type) {
    case "text":
      return { recipient, message: { text: message.text } };
    case "image":
      return {
        recipient,
        message: {
          attachment: { type: "image", payload: { url: message.url } },
        },
      };
    case "payment":
      return {
        recipient,
        message: {
          attachment: {
            type: "template",
            payload: {
              template_type: "generic",
              elements: [
                {
                  title: message.title.slice(0, 80),
                  subtitle: message.subtitle.slice(0, 80),
                  ...(message.imageUrl ? { image_url: message.imageUrl } : {}),
                  default_action: { type: "web_url", url: message.url },
                  buttons: [
                    {
                      type: "web_url",
                      url: message.url,
                      title: message.buttonTitle,
                    },
                  ],
                },
              ],
            },
          },
        },
      };
  }
}

/** Хост по виду токена: Instagram User token (`IGAA…`) работает только с graph.instagram.com. */
export function graphHost(token: string, override?: string): string {
  if (override) {
    return override.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  }
  return token.startsWith("IG") ? "graph.instagram.com" : "graph.facebook.com";
}

export type GraphSenderOptions = {
  accessToken: string;
  /** Id аккаунта магазина; без него — `me`. */
  accountId: () => string | undefined;
  host?: string;
  fetch?: typeof fetch;
};

/**
 * Send API: `POST https://<host>/v27.0/<IG_ID>/messages` с токеном в заголовке Authorization.
 * Ошибки не бросаются, а возвращаются: вызывающий логирует их и продолжает.
 */
export function graphSender({
  accessToken,
  accountId,
  host,
  fetch: fetchImpl = fetch,
}: GraphSenderOptions): InstagramSender {
  const base = `https://${graphHost(accessToken, host)}/${GRAPH_API_VERSION}`;
  return {
    async send(customerId, message) {
      const url = `${base}/${accountId() ?? "me"}/messages`;
      let response: Response;
      try {
        response = await fetchImpl(url, {
          method: "POST",
          headers: {
            authorization: `Bearer ${accessToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify(sendApiBody(customerId, message)),
          signal: AbortSignal.timeout(15_000),
        });
      } catch (error) {
        return { ok: false, status: 0, error: String(error) };
      }
      const text = await response.text();
      if (!response.ok) {
        return { ok: false, status: response.status, error: text };
      }
      try {
        const data = JSON.parse(text) as { message_id?: string };
        return { ok: true, messageId: data.message_id };
      } catch {
        return { ok: true, messageId: undefined };
      }
    },
  };
}
