import { randomUUID } from "node:crypto";
import type { UIMessage } from "ai";
import type { Db } from "@/db";

export type Channel = "web" | "instagram";

export type ConversationStatus = "active" | "handoff";

export const HANDOFF_REASONS = [
  "return",
  "complaint",
  "human",
  "other",
] as const;

export type HandoffReason = (typeof HANDOFF_REASONS)[number];

export type Conversation = {
  id: string;
  channel: Channel;
  externalId: string;
  status: ConversationStatus;
  handoffReason: HandoffReason | null;
  handoffSummary: string | null;
  handoffAt: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Кто написал сообщение: клиент, агент или менеджер магазина. */
export type MessageRole = "user" | "assistant" | "manager";

export type StoredMessage = {
  id: string;
  role: MessageRole;
  parts: UIMessage["parts"];
  createdAt: string;
};

type ConversationRow = {
  id: string;
  channel: Channel;
  external_id: string;
  status: ConversationStatus;
  handoff_reason: HandoffReason | null;
  handoff_summary: string | null;
  handoff_at: string | null;
  created_at: string;
  updated_at: string;
};

type MessageRow = {
  id: string;
  role: MessageRole;
  parts: string;
  created_at: string;
};

function toConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    channel: row.channel,
    externalId: row.external_id,
    status: row.status,
    handoffReason: row.handoff_reason,
    handoffSummary: row.handoff_summary,
    handoffAt: row.handoff_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toMessage(row: MessageRow): StoredMessage {
  return {
    id: row.id,
    role: row.role,
    parts: JSON.parse(row.parts) as UIMessage["parts"],
    createdAt: row.created_at,
  };
}

/** Разговоры и сообщения в SQLite. Канал (сайт, Instagram) — только поле разговора, логика общая. */
export class ConversationRepository {
  constructor(
    private readonly db: Db,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Разговор посетителя в канале; создаётся при первом сообщении. */
  findOrCreate(channel: Channel, externalId: string): Conversation {
    const existing = this.find(channel, externalId);
    if (existing) {
      return existing;
    }
    const at = this.now().toISOString();
    this.db
      .prepare(
        `INSERT INTO conversations (id, channel, external_id, status, created_at, updated_at)
         VALUES (?, ?, ?, 'active', ?, ?)
         ON CONFLICT (channel, external_id) DO NOTHING`,
      )
      .run(randomUUID(), channel, externalId, at, at);
    return this.find(channel, externalId)!;
  }

  find(channel: Channel, externalId: string): Conversation | undefined {
    const row = this.db
      .prepare<[Channel, string], ConversationRow>(
        "SELECT * FROM conversations WHERE channel = ? AND external_id = ?",
      )
      .get(channel, externalId);
    return row && toConversation(row);
  }

  byId(id: string): Conversation | undefined {
    const row = this.db
      .prepare<[string], ConversationRow>(
        "SELECT * FROM conversations WHERE id = ?",
      )
      .get(id);
    return row && toConversation(row);
  }

  /** Передаёт разговор менеджеру: агент в нём больше не отвечает. */
  handOff(id: string, reason: HandoffReason, summary: string): void {
    const at = this.now().toISOString();
    this.db
      .prepare(
        `UPDATE conversations
         SET status = 'handoff', handoff_reason = ?, handoff_summary = ?, handoff_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(reason, summary, at, at, id);
  }

  /** Менеджер возвращает разговор агенту. Причина передачи остаётся в истории разговора. */
  returnToAgent(id: string): void {
    this.db
      .prepare(
        "UPDATE conversations SET status = 'active', updated_at = ? WHERE id = ?",
      )
      .run(this.now().toISOString(), id);
  }

  /**
   * Удаляет разговор по запросу клиента на удаление данных: вместе с ним каскадом уходят сообщения, корзина
   * и заказы (ON DELETE CASCADE).
   */
  delete(id: string): void {
    this.db.prepare("DELETE FROM conversations WHERE id = ?").run(id);
  }

  /** Разговоры у менеджера, новые передачи сверху. */
  listHandoffs(): Conversation[] {
    return this.db
      .prepare<[], ConversationRow>(
        "SELECT * FROM conversations WHERE status = 'handoff' ORDER BY handoff_at DESC",
      )
      .all()
      .map(toConversation);
  }

  appendMessage(
    conversationId: string,
    message: { id?: string; role: MessageRole; parts: UIMessage["parts"] },
  ): StoredMessage {
    const stored: StoredMessage = {
      id: message.id ?? randomUUID(),
      role: message.role,
      parts: message.parts,
      createdAt: this.now().toISOString(),
    };
    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO messages (id, conversation_id, role, parts, created_at) VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          stored.id,
          conversationId,
          stored.role,
          JSON.stringify(stored.parts),
          stored.createdAt,
        );
      this.db
        .prepare("UPDATE conversations SET updated_at = ? WHERE id = ?")
        .run(stored.createdAt, conversationId);
    })();
    return stored;
  }

  /** Сообщения разговора по порядку; с `limit` — только последние. */
  messages(conversationId: string, limit?: number): StoredMessage[] {
    const rows =
      limit === undefined
        ? this.db
            .prepare<[string], MessageRow>(
              "SELECT id, role, parts, created_at FROM messages WHERE conversation_id = ? ORDER BY seq",
            )
            .all(conversationId)
        : this.db
            .prepare<[string, number], MessageRow>(
              `SELECT * FROM (
                 SELECT seq, id, role, parts, created_at FROM messages
                 WHERE conversation_id = ? ORDER BY seq DESC LIMIT ?
               ) ORDER BY seq`,
            )
            .all(conversationId, limit);
    return rows.map(toMessage);
  }

  /** Когда клиент написал последний раз: от этого момента Meta даёт 24 часа на ответы в директ. */
  lastUserMessageAt(conversationId: string): Date | undefined {
    const row = this.db
      .prepare<[string], { created_at: string }>(
        `SELECT created_at FROM messages
         WHERE conversation_id = ? AND role = 'user' ORDER BY seq DESC LIMIT 1`,
      )
      .get(conversationId);
    return row && new Date(row.created_at);
  }

  /** Сколько сообщений клиент написал после момента `since` — для ограничения частоты. */
  countUserMessagesSince(conversationId: string, since: Date): number {
    const row = this.db
      .prepare<[string, string], { count: number }>(
        `SELECT COUNT(*) AS count FROM messages
         WHERE conversation_id = ? AND role = 'user' AND created_at > ?`,
      )
      .get(conversationId, since.toISOString());
    return row?.count ?? 0;
  }
}
