"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, generateId } from "ai";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import type { ChatUIMessage } from "@/agent/tools";
import { CART_TOOL_NAMES } from "@/agent/tools/cart-output";
import type { ShowProductPhotoOutput } from "@/agent/tools/show-product-photo";
import type { CheckoutLinkResult } from "@/checkout/checkout-service";
import type { ConversationStatus } from "@/conversations/conversation-repository";
import { RichText } from "@/components/rich-text";
import { notifyCartChanged } from "./cart-events";
import styles from "./chat-widget.module.css";

const API = "/api/chat";
const CHAT_ID = "site-chat";
const MAX_LENGTH = 1000;
const POLL_MS = 5000;

type ChatState = { status: ConversationStatus; messages: ChatUIMessage[] };

/** Ошибка HTTP приходит телом `{ error }`, ошибка стрима — готовым текстом. */
function readableError(error: Error): string {
  try {
    const parsed = JSON.parse(error.message) as { error?: unknown };
    if (typeof parsed.error === "string") {
      return parsed.error;
    }
  } catch {
    // не JSON — это уже текст ошибки из стрима
  }
  return error.message && !error.message.startsWith("Failed to fetch")
    ? error.message
    : "Не получилось отправить сообщение. Проверьте интернет и попробуйте ещё раз.";
}

async function fetchChatState(): Promise<ChatState> {
  const response = await fetch(API, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`GET ${API}: ${response.status}`);
  }
  return (await response.json()) as ChatState;
}

function isHandoff(message: ChatUIMessage): boolean {
  return message.parts.some(
    (part) =>
      part.type === "tool-handoff_to_manager" &&
      part.state === "output-available",
  );
}

/** Id вызовов инструментов корзины, которые уже выполнились: после каждого нового панель перечитывает корзину. */
function cartToolCallIds(messages: readonly ChatUIMessage[]): string[] {
  const names = new Set<string>(CART_TOOL_NAMES.map((name) => `tool-${name}`));
  return messages.flatMap((message) =>
    message.parts.flatMap((part) =>
      names.has(part.type) &&
      "state" in part &&
      part.state === "output-available" &&
      "toolCallId" in part
        ? [part.toolCallId]
        : [],
    ),
  );
}

/** Кнопка «Оплатить» — ссылку создал инструмент create_checkout_link, модель её не пишет. */
function PayButton({ link }: { link: CheckoutLinkResult }) {
  if (!link.ok) {
    return null;
  }
  return (
    <a href={link.url} className={styles.pay}>
      Оплатить {link.total}
      <span className={styles.payNote}>Заказ {link.orderNumber} · Stripe</span>
    </a>
  );
}

function PhotoCard({ photo }: { photo: ShowProductPhotoOutput }) {
  if (!photo.ok) {
    return null;
  }
  return (
    <Link href={photo.href} scroll={false} className={styles.photo}>
      <span className={styles.photoMedia}>
        <Image
          src={photo.imageUrl}
          alt={`${photo.name}, цвет ${photo.colorName}`}
          fill
          sizes="240px"
          className={styles.photoImage}
        />
      </span>
      <span className={styles.photoBody}>
        <span className={styles.photoName}>{photo.name}</span>
        <span className={styles.photoColor}>{photo.colorName}</span>
        <span className={styles.photoPrice}>
          {photo.priceFrom ? `от ${photo.price}` : photo.price}
        </span>
      </span>
    </Link>
  );
}

function MessageView({ message }: { message: ChatUIMessage }) {
  const fromManager = message.metadata?.author === "manager";
  const author =
    message.role === "user" ? "Вы" : fromManager ? "Менеджер" : "Продавец";
  // Кнопка «Оплатить» — под текстом ответа: сначала клиент читает итог, потом платит.
  const parts = [
    ...message.parts.filter(
      (part) => part.type !== "tool-create_checkout_link",
    ),
    ...message.parts.filter(
      (part) => part.type === "tool-create_checkout_link",
    ),
  ];
  const content = parts.map((part, index) => {
    if (part.type === "text") {
      return part.text ? (
        <p key={index} className={styles.text}>
          <RichText text={part.text} />
        </p>
      ) : null;
    }
    if (
      part.type === "tool-show_product_photo" &&
      part.state === "output-available"
    ) {
      return <PhotoCard key={index} photo={part.output} />;
    }
    if (
      part.type === "tool-create_checkout_link" &&
      part.state === "output-available"
    ) {
      return <PayButton key={index} link={part.output} />;
    }
    return null;
  });
  if (!content.some(Boolean)) {
    return null;
  }
  return (
    <li
      className={`${styles.message} ${
        message.role === "user" ? styles.fromUser : styles.fromStore
      }`}
    >
      <span className={fromManager ? styles.authorManager : styles.author}>
        {author}
      </span>
      {content}
    </li>
  );
}

/**
 * Чат с ИИ-продавцом в правом нижнем углу каждой страницы. Ответ агента печатается по мере генерации,
 * история приходит с сервера, пока разговор у менеджера — виджет раз в 5 секунд подтягивает его ответы.
 */
export function ChatWidget() {
  // Страница менеджера — рабочее место сотрудника, чат клиента там не нужен.
  const onManagerPage = usePathname().startsWith("/manager");
  return onManagerPage ? null : <ChatPanel />;
}

function ChatPanel() {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<ConversationStatus>("active");
  const [loaded, setLoaded] = useState(false);
  const [input, setInput] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [sendingToManager, setSendingToManager] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const panelId = useId();
  const titleId = useId();
  const inputId = useId();

  const { messages, setMessages, sendMessage, status, clearError } =
    useChat<ChatUIMessage>({
      id: CHAT_ID,
      transport: new DefaultChatTransport({
        api: API,
        // История хранится на сервере: отправляем только новое сообщение.
        prepareSendMessagesRequest: ({ id, messages }) => ({
          body: { id, message: messages.at(-1) },
        }),
      }),
      onFinish: ({ message }) => {
        if (isHandoff(message)) {
          setMode("handoff");
        } else {
          // Разговор мог передать менеджеру код (страховка в run-agent) — статус берём с сервера.
          void sync();
        }
      },
      onError: (error) => {
        setNotice(readableError(error));
        void sync();
      },
    });

  /** Сверяет историю и статус с сервером: источник правды — база. */
  const sync = useCallback(async () => {
    try {
      const state = await fetchChatState();
      setMessages(state.messages);
      setMode(state.status);
    } catch {
      // сеть пропала — попробуем при следующем опросе
    } finally {
      setLoaded(true);
    }
  }, [setMessages]);

  useEffect(() => {
    void sync();
  }, [sync]);

  // Пока разговор у менеджера, подтягиваем его ответы и возврат агенту.
  useEffect(() => {
    if (mode !== "handoff") {
      return;
    }
    const timer = setInterval(() => void sync(), POLL_MS);
    return () => clearInterval(timer);
  }, [mode, sync]);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
    }
  }, [open]);

  // Агент поменял корзину — панель в шапке перечитывает её сразу, без перезагрузки страницы.
  const seenCartCalls = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = cartToolCallIds(messages);
    if (seenCartCalls.current === null) {
      // Первая загрузка истории — это старые вызовы, панель и так читает корзину при открытии страницы.
      if (loaded) seenCartCalls.current = new Set(ids);
      return;
    }
    const fresh = ids.filter((id) => !seenCartCalls.current!.has(id));
    if (fresh.length > 0) {
      fresh.forEach((id) => seenCartCalls.current!.add(id));
      notifyCartChanged();
    }
  }, [messages, loaded]);

  useEffect(() => {
    const list = listRef.current;
    if (list) {
      list.scrollTop = list.scrollHeight;
    }
  }, [messages, open, status]);

  const busy =
    status === "submitted" || status === "streaming" || sendingToManager;

  const close = () => {
    setOpen(false);
    toggleRef.current?.focus();
  };

  async function sendToManager(text: string) {
    const message: ChatUIMessage = {
      id: generateId(),
      role: "user",
      parts: [{ type: "text", text }],
    };
    setMessages((current) => [...current, message]);
    setSendingToManager(true);
    try {
      const response = await fetch(API, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: CHAT_ID, message }),
      });
      if (!response.ok) {
        setNotice(readableError(new Error(await response.text())));
        setInput(text);
      } else if (response.status !== 202) {
        // Менеджер уже вернул разговор агенту: дочитываем ответ и берём историю с сервера.
        await response.text();
      }
    } catch {
      setNotice(
        "Не получилось отправить сообщение. Проверьте интернет и попробуйте ещё раз.",
      );
      setInput(text);
    } finally {
      setSendingToManager(false);
      await sync();
    }
  }

  function submit(event?: FormEvent) {
    event?.preventDefault();
    const text = input.trim();
    if (!text || busy || !loaded) {
      return;
    }
    setNotice(null);
    setInput("");
    if (mode === "handoff") {
      void sendToManager(text);
    } else {
      clearError();
      void sendMessage({ text });
    }
  }

  function onInputKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <div className={styles.root}>
      {open && (
        <section
          id={panelId}
          role="dialog"
          aria-labelledby={titleId}
          className={styles.panel}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              close();
            }
          }}
        >
          <header className={styles.header}>
            <div>
              <h2 id={titleId} className={styles.title}>
                Продавец Orchard
              </h2>
              <p className={styles.subtitle}>
                {mode === "handoff"
                  ? "Разговор у менеджера — он ответит здесь же"
                  : "Цены, наличие, доставка и скидки"}
              </p>
            </div>
            <button
              type="button"
              className={styles.close}
              onClick={close}
              aria-label="Закрыть чат"
            >
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                aria-hidden="true"
              >
                <path
                  d="M6 6l12 12M18 6L6 18"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </header>

          <ol
            ref={listRef}
            className={styles.messages}
            role="log"
            aria-live="polite"
            aria-label="Сообщения"
          >
            {messages.length === 0 && (
              <li className={styles.empty}>
                Здравствуйте! Спросите про цену, наличие, цвета, доставку или
                акции — отвечу по каталогу магазина.
              </li>
            )}
            {messages.map((message) => (
              <MessageView key={message.id} message={message} />
            ))}
            {status === "submitted" && (
              <li className={`${styles.message} ${styles.fromStore}`}>
                <span className={styles.typing} aria-label="Продавец печатает">
                  <span />
                  <span />
                  <span />
                </span>
              </li>
            )}
          </ol>

          {notice && (
            <p className={styles.notice} role="alert">
              {notice}
            </p>
          )}

          <form className={styles.form} onSubmit={submit}>
            <label htmlFor={inputId} className="visually-hidden">
              Сообщение
            </label>
            <textarea
              id={inputId}
              ref={inputRef}
              className={styles.input}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder={
                mode === "handoff" ? "Сообщение менеджеру" : "Ваш вопрос"
              }
              rows={1}
              maxLength={MAX_LENGTH}
              enterKeyHint="send"
            />
            <button
              type="submit"
              className={styles.send}
              disabled={busy || !loaded || input.trim() === ""}
              aria-label="Отправить"
            >
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                aria-hidden="true"
              >
                <path
                  d="M12 19V5M5 12l7-7 7 7"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </svg>
            </button>
          </form>
          {input.length > MAX_LENGTH - 100 && (
            <p className={styles.counter} aria-live="polite">
              {input.length} из {MAX_LENGTH}
            </p>
          )}
        </section>
      )}

      <button
        ref={toggleRef}
        type="button"
        className={`${styles.toggle} ${open ? styles.toggleOpen : ""}`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={open ? "Закрыть чат" : "Открыть чат с продавцом"}
        onClick={() => (open ? close() : setOpen(true))}
      >
        {open ? (
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path
              d="M6 6l12 12M18 6L6 18"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <path
              d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
          </svg>
        )}
        {mode === "handoff" && !open && (
          <span className={styles.dot} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
