import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  ConversationRepository,
  type Conversation,
  type HandoffReason,
  type StoredMessage,
} from "@/conversations/conversation-repository";
import { RichText } from "@/components/rich-text";
import { getDb } from "@/db";
import {
  deleteConversationAction,
  replyAction,
  returnToAgentAction,
} from "./actions";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Менеджер",
  robots: { index: false, follow: false },
};

const REASONS: Record<HandoffReason, string> = {
  return: "Возврат",
  complaint: "Жалоба",
  human: "Просит человека",
  other: "Другое",
};

const CHANNELS = { web: "сайт", instagram: "Instagram" } as const;

const AUTHORS = {
  user: "Клиент",
  assistant: "Агент",
  manager: "Менеджер",
} as const;

function formatTime(iso: string | null): string {
  if (!iso) {
    return "—";
  }
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** Текст сообщения для менеджера: вызовы инструментов агента — короткой пометкой. */
function describeParts(message: StoredMessage): string[] {
  return message.parts.flatMap((part) => {
    if (part.type === "text") {
      return part.text ? [part.text] : [];
    }
    if (part.type === "tool-show_product_photo" && "output" in part) {
      const output = part.output as
        | { ok: true; name: string; colorName: string; price: string }
        | { ok: false };
      return output.ok
        ? [
            `[Показал фото: ${output.name}, ${output.colorName}, ${output.price}]`,
          ]
        : [];
    }
    if (part.type === "tool-handoff_to_manager" && "input" in part) {
      const input = part.input as { reason: HandoffReason; summary: string };
      return [`[Передал менеджеру: ${input.reason} — ${input.summary}]`];
    }
    return [];
  });
}

function ReasonBadge({ reason }: { reason: HandoffReason | null }) {
  if (!reason) {
    return null;
  }
  return (
    <span className={styles.reason}>
      {REASONS[reason]} <code>{reason}</code>
    </span>
  );
}

function ConversationList({
  conversations,
  selectedId,
}: {
  conversations: Conversation[];
  selectedId: string | undefined;
}) {
  if (conversations.length === 0) {
    return (
      <p className={styles.muted}>
        Передач нет. Когда агент передаст разговор, он появится здесь.
      </p>
    );
  }
  return (
    <ul className={styles.list}>
      {conversations.map((conversation) => (
        <li key={conversation.id}>
          <Link
            href={`/manager?c=${conversation.id}`}
            className={`${styles.item} ${
              conversation.id === selectedId ? styles.itemSelected : ""
            }`}
            aria-current={conversation.id === selectedId ? "page" : undefined}
          >
            <span className={styles.itemTop}>
              <ReasonBadge reason={conversation.handoffReason} />
              <span className={styles.muted}>
                {formatTime(conversation.handoffAt)}
              </span>
            </span>
            <span className={styles.summary}>
              {conversation.handoffSummary}
            </span>
            <span className={styles.muted}>
              Канал: {CHANNELS[conversation.channel]}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ConversationView({
  conversation,
  messages,
}: {
  conversation: Conversation;
  messages: StoredMessage[];
}) {
  const inHandoff = conversation.status === "handoff";
  return (
    <section className={styles.conversation} aria-labelledby="conversation">
      <header className={styles.conversationHeader}>
        <div>
          <h2 id="conversation" className={styles.heading}>
            Разговор · {CHANNELS[conversation.channel]}
          </h2>
          <p className={styles.muted}>
            {inHandoff ? (
              <>
                У менеджера с {formatTime(conversation.handoffAt)} ·{" "}
                <ReasonBadge reason={conversation.handoffReason} />
              </>
            ) : (
              "Разговор у агента"
            )}
          </p>
          {conversation.handoffSummary && (
            <p className={styles.summary}>{conversation.handoffSummary}</p>
          )}
        </div>
        <div className={styles.headerActions}>
          {inHandoff && (
            <form action={returnToAgentAction}>
              <input
                type="hidden"
                name="conversationId"
                value={conversation.id}
              />
              <button type="submit" className={styles.secondary}>
                Вернуть агенту
              </button>
            </form>
          )}
          <form action={deleteConversationAction}>
            <input
              type="hidden"
              name="conversationId"
              value={conversation.id}
            />
            <button
              type="submit"
              className={styles.danger}
              title="По запросу клиента: переписка, корзина и заказы удаляются без возможности восстановить"
            >
              Удалить данные клиента
            </button>
          </form>
        </div>
      </header>

      <ol className={styles.messages}>
        {messages.map((message) => (
          <li
            key={message.id}
            className={`${styles.message} ${styles[message.role]}`}
          >
            <span className={styles.author}>
              {AUTHORS[message.role]} · {formatTime(message.createdAt)}
            </span>
            {describeParts(message).map((text, index) => (
              <p key={index} className={styles.text}>
                <RichText text={text} />
              </p>
            ))}
          </li>
        ))}
      </ol>

      {inHandoff && (
        <form action={replyAction} className={styles.reply}>
          <input type="hidden" name="conversationId" value={conversation.id} />
          <label htmlFor="reply" className="visually-hidden">
            Ответ клиенту
          </label>
          <textarea
            id="reply"
            name="text"
            required
            maxLength={2000}
            rows={3}
            placeholder="Ответ клиенту — появится у него в чате"
            className={styles.input}
          />
          <button type="submit" className={styles.primary}>
            Отправить
          </button>
        </form>
      )}
    </section>
  );
}

async function ManagerView({
  searchParams,
}: {
  searchParams: Promise<{ c?: string | string[] }>;
}) {
  await connection();
  const { c } = await searchParams;
  const conversations = new ConversationRepository(getDb());
  const handoffs = conversations.listHandoffs();
  const selectedId = typeof c === "string" ? c : handoffs[0]?.id;
  const selected = selectedId ? conversations.byId(selectedId) : undefined;

  return (
    <div className={styles.layout}>
      <nav aria-label="Передачи менеджеру" className={styles.sidebar}>
        <h2 className={styles.heading}>Передачи · {handoffs.length}</h2>
        <ConversationList conversations={handoffs} selectedId={selected?.id} />
      </nav>
      {selected ? (
        <ConversationView
          conversation={selected}
          messages={conversations.messages(selected.id)}
        />
      ) : (
        <p className={styles.muted}>Выберите разговор слева.</p>
      )}
    </div>
  );
}

export default function ManagerPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string | string[] }>;
}) {
  return (
    <div className={styles.page}>
      <div className={styles.titleRow}>
        <h1 className={styles.title}>Разговоры у менеджера</h1>
        <Link href="/manager" className={styles.secondary}>
          Обновить
        </Link>
      </div>
      <Suspense fallback={<p className={styles.muted}>Загружаем разговоры…</p>}>
        <ManagerView searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
