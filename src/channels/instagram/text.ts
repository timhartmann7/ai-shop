/** Лимит Meta на текст одного сообщения в директ: 1000 байт UTF-8. */
export const MAX_MESSAGE_BYTES = 1000;

const encoder = new TextEncoder();

export function utf8Bytes(text: string): number {
  return encoder.encode(text).length;
}

/** Самый длинный префикс строки (по целым символам), который помещается в `maxBytes`. */
function fitBytes(text: string, maxBytes: number): string {
  let bytes = 0;
  let result = "";
  for (const char of text) {
    const size = utf8Bytes(char);
    if (bytes + size > maxBytes) {
      break;
    }
    bytes += size;
    result += char;
  }
  return result;
}

/**
 * Обрезает текст до `maxBytes` байт UTF-8 по границе предложения. Если в лимит не влезает ни одно предложение
 * целиком — по границе слова с «…», и только в крайнем случае по символу.
 */
export function truncateUtf8(
  text: string,
  maxBytes = MAX_MESSAGE_BYTES,
): string {
  const trimmed = text.trim();
  if (utf8Bytes(trimmed) <= maxBytes) {
    return trimmed;
  }
  const head = fitBytes(trimmed, maxBytes);
  const sentenceEnds = [...head.matchAll(/[.!?…](?=\s|$)/g)];
  const lastSentence = sentenceEnds.at(-1);
  if (lastSentence) {
    return head.slice(0, lastSentence.index + 1).trim();
  }
  const ellipsis = "…";
  const room = fitBytes(trimmed, maxBytes - utf8Bytes(ellipsis));
  const lastSpace = room.search(/\s\S*$/);
  const cut = lastSpace > 0 ? room.slice(0, lastSpace) : room;
  return `${cut.trimEnd()}${ellipsis}`;
}

/**
 * Директ Instagram не показывает markdown: убираем символы разметки, если модель всё же их написала.
 * Ссылки `[текст](url)` превращаются в «текст url».
 */
export function stripMarkdown(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((\S+?)\)/g, "$1 $2")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)\*(?!\w)/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[*+]\s+/gm, "— ");
}
