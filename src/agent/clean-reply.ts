/** Маркеры, после которых слабая модель пишет сам ответ, если перед ним вывела рассуждения. */
const ANSWER_MARKER =
  /(?:^|\n)[ \t]*(?:формируем ответ|итоговый ответ|ответ клиенту)[ \t]*:[ \t]*/gi;

/**
 * Страховка от «рассуждений вслух»: Flash-Lite иногда пишет разбор условий, затем «Формируем ответ:» и сам ответ,
 * бывает — дважды подряд. Оставляем только ответ клиенту. Обычный ответ не меняется.
 */
export function cleanReplyText(text: string): string {
  const markers = [...text.matchAll(ANSWER_MARKER)];
  const last = markers.at(-1);
  let reply = last ? text.slice(last.index + last[0].length) : text;
  reply = reply.trim();
  const repeated = reply.match(/^([\s\S]{20,}?)\s*\1$/);
  return repeated ? repeated[1]!.trim() : reply;
}
