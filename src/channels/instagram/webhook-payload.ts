import { z } from "zod";

/**
 * Событие директа из вебхука Meta, сведённое к тому, что нужно магазину.
 * - `text` — входящее текстовое сообщение клиента: на него отвечает агент;
 * - `attachment` — клиент прислал фото, голосовое и т. п.: просим написать текстом;
 * - `echo` — сообщение, которое отправил сам магазин (наш ответ или менеджер из приложения Instagram);
 * Реакции, прочтения, удаления и неподдерживаемые сообщения отбрасываются ещё при разборе.
 */
export type InstagramEvent =
  | {
      kind: "text";
      mid: string;
      customerId: string;
      accountId: string;
      text: string;
      timestamp: number;
    }
  | {
      kind: "attachment";
      mid: string;
      customerId: string;
      accountId: string;
      timestamp: number;
    }
  | {
      kind: "echo";
      mid: string;
      customerId: string;
      accountId: string;
      text: string | null;
      timestamp: number;
    };

const messageSchema = z.object({
  mid: z.string().min(1),
  text: z.string().optional(),
  attachments: z.array(z.unknown()).optional(),
  is_echo: z.boolean().optional(),
  is_deleted: z.boolean().optional(),
  is_unsupported: z.boolean().optional(),
});

const messagingSchema = z.object({
  sender: z.object({ id: z.string() }),
  recipient: z.object({ id: z.string() }),
  timestamp: z.number().optional(),
  message: z.unknown().optional(),
});

const entrySchema = z.object({
  id: z.string().optional(),
  time: z.number().optional(),
  messaging: z.array(z.unknown()).optional(),
});

const bodySchema = z.object({
  object: z.string(),
  entry: z.array(entrySchema),
});

/**
 * Разбирает тело вебхука. Документация Meta показывает пример и объектом `{object, entry}`, и массивом таких
 * объектов — принимаем обе формы. Нераспознанные записи пропускаются, а не роняют весь вебхук: в одном запросе
 * Meta присылает до 1000 событий.
 */
export function parseInstagramWebhook(body: unknown): InstagramEvent[] {
  const bodies = Array.isArray(body) ? body : [body];
  const events: InstagramEvent[] = [];
  for (const candidate of bodies) {
    const parsed = bodySchema.safeParse(candidate);
    if (!parsed.success || parsed.data.object !== "instagram") {
      continue;
    }
    for (const entry of parsed.data.entry) {
      for (const raw of entry.messaging ?? []) {
        const event = toEvent(raw, entry.time);
        if (event) {
          events.push(event);
        }
      }
    }
  }
  return events;
}

function toEvent(
  raw: unknown,
  entryTime: number | undefined,
): InstagramEvent | undefined {
  const messaging = messagingSchema.safeParse(raw);
  if (!messaging.success || messaging.data.message === undefined) {
    return undefined; // прочтения, реакции, postback и прочее без message
  }
  const message = messageSchema.safeParse(messaging.data.message);
  if (!message.success) {
    return undefined;
  }
  const { sender, recipient } = messaging.data;
  const { mid, text, attachments, is_echo, is_deleted, is_unsupported } =
    message.data;
  if (is_deleted || is_unsupported) {
    return undefined;
  }
  const timestamp = messaging.data.timestamp ?? entryTime ?? Date.now();
  if (is_echo) {
    // Эхо: отправитель — магазин, получатель — клиент.
    return {
      kind: "echo",
      mid,
      customerId: recipient.id,
      accountId: sender.id,
      text: text ?? null,
      timestamp,
    };
  }
  const base = {
    mid,
    customerId: sender.id,
    accountId: recipient.id,
    timestamp,
  };
  if (text !== undefined && text.trim() !== "") {
    return { kind: "text", ...base, text };
  }
  if (attachments?.length) {
    return { kind: "attachment", ...base };
  }
  return undefined;
}
