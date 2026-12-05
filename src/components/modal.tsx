"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import styles from "./modal.module.css";

type ModalProps = {
  /** id заголовка внутри окна: по нему экранный диктор называет окно. */
  labelledBy: string;
  children: ReactNode;
};

/**
 * Модальное окно поверх страницы на нативном <dialog>: браузер сам держит фокус внутри
 * и закрывает окно по Escape. Закрытие возвращает на предыдущий адрес, фокус — на карточку.
 */
export function Modal({ labelledBy, children }: ModalProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
    return () => opener?.focus();
  }, []);

  const close = () => dialogRef.current?.close();

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={labelledBy}
      className={styles.dialog}
      onClose={() => router.back()}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          close();
        }
      }}
    >
      <div className={styles.panel}>
        <button
          type="button"
          className={styles.close}
          onClick={close}
          aria-label="Закрыть"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path
              d="M6 6l12 12M18 6L6 18"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </button>
        {children}
      </div>
    </dialog>
  );
}
