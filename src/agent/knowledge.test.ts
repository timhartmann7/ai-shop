import { describe, expect, it } from "vitest";
import { catalog } from "@/catalog";
import {
  buildKnowledgeBlock,
  KNOWLEDGE_MIN_TOKENS,
  knowledgeBlock,
  readKnowledgeSources,
} from "./knowledge";

describe("блок знаний", async () => {
  const products = await catalog.all();
  const block = buildKnowledgeBlock(products, readKnowledgeSources());

  it("детерминирован: два вызова дают одинаковые байты", async () => {
    const again = buildKnowledgeBlock(
      await catalog.all(),
      readKnowledgeSources(),
    );
    expect(again).toBe(block);
    expect(await knowledgeBlock()).toBe(block);
  });

  it("разделы идут в фиксированном порядке", () => {
    const order = [
      "ИНСТРУКЦИИ",
      "TONE OF VOICE",
      "КАТАЛОГ",
      "ДОСТАВКА",
      "АКЦИИ",
    ].map((title) => block.indexOf(`===== ${title} =====`));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("содержит файлы знаний дословно", () => {
    const sources = readKnowledgeSources();
    for (const text of Object.values(sources)) {
      expect(block).toContain(text.trim());
    }
  });

  it("содержит все товары с id, цветами и вариантами с ценой и наличием", () => {
    for (const product of products) {
      expect(block).toContain(`### ${product.name}\nid: ${product.id};`);
      for (const color of product.colors) {
        expect(block).toContain(`${color.name} — ${color.id}`);
      }
      for (const variant of product.variants) {
        expect(block).toContain(
          `- ${variant.sku} — ${variant.label} — ${variant.price.format()} — ${
            variant.inStock ? "в наличии" : "нет в наличии"
          }`,
        );
      }
    }
  });

  it("товары идут в порядке каталога", () => {
    const positions = products.map((product) =>
      block.indexOf(`### ${product.name}\n`),
    );
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("помечает варианты не в наличии", () => {
    expect(block).toContain("- iphone-duo-2tb — 2 ТБ —");
    expect(block).toMatch(
      /- iphone-duo-2tb — 2 ТБ — \$[\d\s ]+ — нет в наличии/,
    );
  });

  it("не содержит изменчивых данных, hex и английских названий цветов", () => {
    expect(block).not.toMatch(/\d{4}-\d{2}-\d{2}/); // даты ISO
    expect(block).not.toMatch(/\d{1,2}:\d{2}:\d{2}/); // время с секундами
    expect(block).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    ); // uuid
    expect(block).not.toMatch(/#[0-9a-f]{6}\b/i);
    expect(block).not.toContain("Space Black");
  });

  it("по оценке снизу больше порога кэша", () => {
    // Консервативная оценка: не больше 4 символов на токен (для кириллицы реально меньше,
    // точное число даёт `npm run knowledge:tokens`).
    expect(block.length / 4).toBeGreaterThan(KNOWLEDGE_MIN_TOKENS);
  });
});
