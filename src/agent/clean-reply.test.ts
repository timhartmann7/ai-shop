import { describe, expect, it } from "vitest";
import { cleanReplyText } from "./clean-reply";

describe("cleanReplyText", () => {
  it("не трогает обычный ответ", () => {
    const text =
      "iPhone 17 бывает в лавандовом и белом цветах.\nПоказать фото?";
    expect(cleanReplyText(text)).toBe(text);
  });

  it("убирает рассуждения перед «Формируем ответ:»", () => {
    const text =
      "Условия для ответа:\n- Клиент спрашивает про самовывоз.\n- Правила: 1–3 предложения.\nФормируем ответ:\nСамовывоз бесплатный, заказ готов через 2 часа.";
    expect(cleanReplyText(text)).toBe(
      "Самовывоз бесплатный, заказ готов через 2 часа.",
    );
  });

  it("убирает ответ, повторённый дважды подряд", () => {
    const answer =
      "MagSafe Charger с кабелем 1 м стоит **$39**. Показать фото?";
    expect(
      cleanReplyText(
        `Служебная информация:\n- id: magsafe-charger\nФормируем ответ:\n${answer}${answer}`,
      ),
    ).toBe(answer);
  });

  it("не путает слово «ответ» внутри фразы с маркером", () => {
    const text = "Менеджер даст ответ: обычно в течение часа.";
    expect(cleanReplyText(text)).toBe(text);
  });
});
