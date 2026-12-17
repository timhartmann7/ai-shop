import { Fragment } from "react";

/** Простой markdown ответов агента: только **жирный**; переносы строк сохраняет CSS (white-space: pre-wrap). */
export function RichText({ text }: { text: string }) {
  return text
    .split(/(\*\*[^*\n]+\*\*)/g)
    .map((piece, index) =>
      piece.length > 4 && piece.startsWith("**") && piece.endsWith("**") ? (
        <strong key={index}>{piece.slice(2, -2)}</strong>
      ) : (
        <Fragment key={index}>{piece}</Fragment>
      ),
    );
}
