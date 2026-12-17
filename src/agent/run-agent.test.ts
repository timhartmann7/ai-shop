import { describe, expect, it } from "vitest";
import { catalog } from "@/catalog";
import { ConversationRepository } from "@/conversations/conversation-repository";
import { openDatabase } from "@/db/database";
import type { UIMessage } from "ai";
import {
  dynamicContext,
  formatTurnLog,
  HISTORY_LIMIT,
  runAgent,
  type AgentTurnLog,
} from "./run-agent";
import { scriptedModel, type ScriptedStep } from "./testing/scripted-model";
import { createAgentTools } from "./tools";

const KNOWLEDGE = "БЛОК ЗНАНИЙ ДЛЯ ТЕСТА";
const NOW = new Date("2026-12-17T20:30:00Z");

function userMessage(text: string, id = text): UIMessage {
  return { id, role: "user", parts: [{ type: "text", text }] };
}

async function turn(steps: ScriptedStep[], history: UIMessage[]) {
  const conversations = new ConversationRepository(openDatabase(":memory:"));
  const conversation = conversations.findOrCreate("web", "visitor");
  const model = scriptedModel(steps);
  const logs: AgentTurnLog[] = [];
  const result = await runAgent({
    model,
    tools: createAgentTools({
      catalog,
      conversations,
      conversationId: conversation.id,
    }),
    history,
    channel: "web",
    timezone: "America/New_York",
    now: NOW,
    knowledge: KNOWLEDGE,
    onLog: (log) => logs.push(log),
  });
  const text = await result.text;
  const steps_ = await result.steps;
  return {
    model,
    result,
    text,
    steps: steps_,
    logs,
    conversations,
    conversation,
  };
}

describe("runAgent", () => {
  it("кладёт блок знаний первым системным сообщением с кэшем на 1 час, динамику — вторым", async () => {
    const { model } = await turn(
      [{ text: "Здравствуйте." }],
      [userMessage("Привет")],
    );
    const prompt = model.doStreamCalls[0]!.prompt;
    expect(prompt[0]).toEqual({
      role: "system",
      content: KNOWLEDGE,
      providerOptions: {
        anthropic: { cacheControl: { type: "ephemeral", ttl: "1h" } },
      },
    });
    expect(prompt[1]).toMatchObject({ role: "system" });
    expect(prompt[1]!.content).toBe(
      dynamicContext(NOW, "America/New_York", "web"),
    );
    expect(prompt[2]).toMatchObject({ role: "user" });
  });

  it("передаёт модели только последние 20 сообщений", async () => {
    const history = Array.from({ length: 25 }, (_, i) =>
      i % 2 === 0
        ? userMessage(`вопрос ${i}`)
        : ({
            id: `a${i}`,
            role: "assistant",
            parts: [{ type: "text", text: `ответ ${i}` }],
          } satisfies UIMessage),
    );
    const { model } = await turn([{ text: "Ок." }], history);
    const conversation = model.doStreamCalls[0]!.prompt.filter(
      (message) => message.role !== "system",
    );
    expect(conversation).toHaveLength(HISTORY_LIMIT);
    expect(JSON.stringify(conversation[0])).toContain("ответ 5");
  });

  it("стримит текст по частям и логирует токены и кэш", async () => {
    const { result, logs } = await turn(
      [{ text: "iPhone 18 Pro 512 ГБ стоит $1 399.", cacheRead: 4800 }],
      [userMessage("Сколько стоит iPhone 18 Pro на 512 ГБ?")],
    );
    const deltas: string[] = [];
    for await (const part of result.stream) {
      if (part.type === "text-delta") deltas.push(part.text);
    }
    expect(deltas.length).toBeGreaterThan(1);
    expect(deltas.join("")).toBe("iPhone 18 Pro 512 ГБ стоит $1 399.");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      model: "mock-provider/mock-model-id",
      steps: 1,
      inputTokens: 5000,
      cacheReadTokens: 4800,
    });
    expect(formatTurnLog(logs[0]!)).toMatch(
      /^\[agent\] model=mock-provider\/mock-model-id steps=1 input=5000 cacheRead=4800 cacheWrite=— output=20 ms=\d+$/,
    );
  });

  it("выполняет show_product_photo и отдаёт модели цену из каталога", async () => {
    const { steps, model, text } = await turn(
      [
        {
          toolCalls: [
            {
              toolName: "show_product_photo",
              input: { productId: "macbook-air-13", colorId: "sky-blue" },
            },
          ],
        },
        { text: "Вот MacBook Air 13″ в небесно-голубом." },
      ],
      [userMessage("Покажи MacBook Air 13 в голубом")],
    );
    expect(steps).toHaveLength(2);
    const product = (await catalog.all()).find(
      (p) => p.id === "macbook-air-13",
    )!;
    expect(steps[0]!.toolResults[0]?.output).toMatchObject({
      ok: true,
      colorName: "Небесно-голубой",
      price: product.startingPrice().format(),
    });
    expect(JSON.stringify(model.doStreamCalls[1]!.prompt)).toContain(
      "Небесно-голубой",
    );
    expect(text).toBe("Вот MacBook Air 13″ в небесно-голубом.");
  });

  it("после handoff_to_manager ставит статус handoff и запрещает новые вызовы инструментов", async () => {
    const { conversations, conversation, model, text } = await turn(
      [
        {
          toolCalls: [
            {
              toolName: "handoff_to_manager",
              input: { reason: "return", summary: "Хочет вернуть телефон" },
            },
          ],
        },
        { text: "Передаю разговор менеджеру, он ответит здесь же." },
      ],
      [userMessage("Хочу вернуть телефон")],
    );
    expect(conversations.byId(conversation.id)).toMatchObject({
      status: "handoff",
      handoffReason: "return",
    });
    expect(model.doStreamCalls[1]!.toolChoice).toEqual({ type: "none" });
    expect(text).toBe("Передаю разговор менеджеру, он ответит здесь же.");
  });

  it("если агент пообещал передать менеджеру без инструмента, разговор передаёт код", async () => {
    const { conversations, conversation } = await turn(
      [{ text: "Понимаю. Передаю разговор менеджеру — он ответит здесь же." }],
      [userMessage("Хочу вернуть заказ")],
    );
    expect(conversations.byId(conversation.id)).toMatchObject({
      status: "handoff",
      handoffReason: "other",
      handoffSummary:
        "Агент пообещал передать разговор менеджеру: Хочу вернуть заказ",
    });
  });

  it("обычный ответ без обещания разговор не передаёт", async () => {
    const { conversations, conversation } = await turn(
      [{ text: "Менеджер магазина работает по будням, а я отвечу сейчас." }],
      [userMessage("Кто мне ответит?")],
    );
    expect(conversations.byId(conversation.id)?.status).toBe("active");
  });

  it("останавливается не позже чем через 5 шагов", async () => {
    const looping: ScriptedStep = {
      toolCalls: [
        {
          toolName: "show_product_photo",
          input: { productId: "iphone-17", colorId: "white" },
        },
      ],
    };
    const { steps } = await turn([looping], [userMessage("Покажи всё")]);
    expect(steps).toHaveLength(5);
  });
});

describe("dynamicContext", () => {
  it("называет дату и время в часовом поясе магазина и канал", () => {
    const text = dynamicContext(NOW, "America/New_York", "web");
    expect(text).toContain("17 декабря 2026");
    expect(text).toContain("15:30");
    expect(text).toContain("чат на сайте");
    expect(text).toContain("Памятка перед ответом");
  });

  it("зависит от часового пояса", () => {
    expect(dynamicContext(NOW, "Europe/Moscow", "instagram")).toContain(
      "23:30",
    );
  });
});
