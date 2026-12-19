import { readFileSync } from "node:fs";
import { join } from "node:path";
import { catalog } from "@/catalog";
import { CATEGORY_NAMES } from "@/domain/category";
import type { Product } from "@/domain/product";

/** Текстовые источники блока знаний (кроме каталога, который собирается из `catalog`). */
export type KnowledgeSources = {
  instructions: string;
  toneOfVoice: string;
  delivery: string;
  discounts: string;
};

/** Минимальный размер блока в токенах: меньше — неявный кэш Gemini 3.x Flash не включается. */
export const KNOWLEDGE_MIN_TOKENS = 4096;

/**
 * Файлы знаний от корня проекта. Пути записаны целиком, без переменных: так сборщик Next.js видит, какие файлы
 * нужны серверу, и не тащит в сборку весь проект.
 */
export function readKnowledgeSources(): KnowledgeSources {
  const utf8 = "utf8";
  return {
    instructions: readFileSync(
      join(process.cwd(), "src", "agent", "instructions.md"),
      utf8,
    ),
    toneOfVoice: readFileSync(
      join(process.cwd(), "data", "tone-of-voice.md"),
      utf8,
    ),
    delivery: readFileSync(join(process.cwd(), "data", "delivery.md"), utf8),
    discounts: readFileSync(join(process.cwd(), "data", "discounts.md"), utf8),
  };
}

function productText(product: Product): string {
  const lines = [
    `### ${product.name}`,
    `id: ${product.id}; раздел: ${CATEGORY_NAMES[product.category]} (${product.category})`,
    `Кратко: ${product.tagline}`,
    `Описание: ${product.description}`,
    "Характеристики:",
    ...product.specs.map((spec) => `- ${spec.label}: ${spec.value}`),
    `Цвета (название — id): ${product.colors
      .map((color) => `${color.name} — ${color.id}`)
      .join("; ")}`,
    "Варианты (sku — вариант — цена — наличие):",
    ...product.variants.map(
      (variant) =>
        `- ${variant.sku} — ${variant.label} — ${variant.price.format()} — ${
          variant.inStock ? "в наличии" : "нет в наличии"
        }`,
    ),
  ];
  return lines.join("\n");
}

/** Каталог текстом: товары в порядке catalog.json, без hex и английских названий цветов. */
function catalogText(products: readonly Product[]): string {
  return [
    `Всего товаров: ${products.length}. Цены в долларах США, без скидок оператора. Позиция для покупки — sku варианта и id цвета.`,
    ...products.map(productText),
  ].join("\n\n");
}

/**
 * Памятка главных правил в самом конце блока: слабая модель (Flash-Lite) лучше держит то, что стоит ближе к вопросу
 * клиента, чем правила в начале длинного блока. Обычный текст, а не чек-лист: чек-лист модель начинала
 * «заполнять» прямо в ответе клиенту.
 */
const REMINDER = `Отвечая клиенту, пиши сразу готовый ответ — без рассуждений, плана, разбора условий и служебных пометок, даже если в истории разговора такие есть. Ответ — 1–3 предложения одним абзацем; список — только если клиент просил перечислить; не больше одного вопроса. Цены и наличие называй только по каталогу, а цену, которую придумал клиент, не повторяй. Идентификаторы товаров, цветов и sku клиенту не показывай: только русские названия, без скобок. Если варианта нет в наличии, сразу назови ближайший доступный вариант с ценой. Итог корзины и суммы к оплате называй только из результата инструментов корзины, ссылку на оплату не пиши никогда — её показывает кнопка. Оплачен ли заказ, смотри только в служебном сообщении о заказах клиента, а не в истории разговора. На вопросы о цене, наличии, доставке и акциях отвечай сам; менеджеру передавай разговор только при возврате или обмене, жалобе, просьбе позвать человека или студенческой скидке.`;

function section(title: string, body: string): string {
  return `===== ${title} =====\n\n${body.trim()}`;
}

/**
 * Блок знаний — неизменяемая часть запроса к модели. Одинаковый байт в байт для всех клиентов и каналов,
 * поэтому провайдер его кэширует. Ни дат, ни id клиента, ни канала здесь быть не должно.
 * Порядок разделов фиксирован (docs/knowledge.md): инструкции, tone of voice, каталог, доставка, акции.
 */
export function buildKnowledgeBlock(
  products: readonly Product[],
  sources: KnowledgeSources,
): string {
  return [
    section("ИНСТРУКЦИИ", sources.instructions),
    section("TONE OF VOICE", sources.toneOfVoice),
    section("КАТАЛОГ", catalogText(products)),
    section("ДОСТАВКА", sources.delivery),
    section("АКЦИИ", sources.discounts),
    section("ПАМЯТКА", REMINDER),
  ].join("\n\n");
}

let cached: Promise<string> | undefined;

/**
 * Блок знаний из настоящих файлов. В production собирается один раз при первом запросе и дальше
 * переиспользуется; в `next dev` — на каждый запрос, чтобы правки инструкций и data/*.md подхватывались сразу.
 */
export function knowledgeBlock(): Promise<string> {
  if (process.env.NODE_ENV === "development") {
    cached = undefined;
  }
  cached ??= catalog
    .all()
    .then((products) => buildKnowledgeBlock(products, readKnowledgeSources()))
    .catch((error: unknown) => {
      cached = undefined;
      throw error;
    });
  return cached;
}
