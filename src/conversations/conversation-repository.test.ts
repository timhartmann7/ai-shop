import { describe, expect, it } from "vitest";
import { openDatabase } from "@/db/database";
import { ConversationRepository } from "./conversation-repository";
import { toAgentMessages, toClientMessages } from "./ui-messages";

function repository(start = new Date("2026-12-17T12:00:00Z")) {
  let now = start;
  const repo = new ConversationRepository(openDatabase(":memory:"), () => now);
  return {
    repo,
    advance(ms: number) {
      now = new Date(now.getTime() + ms);
    },
  };
}

const text = (value: string) => [{ type: "text" as const, text: value }];

describe("ConversationRepository", () => {
  it("находит тот же разговор по каналу и внешнему id", () => {
    const { repo } = repository();
    const first = repo.findOrCreate("web", "visitor-1");
    expect(repo.findOrCreate("web", "visitor-1").id).toBe(first.id);
    expect(repo.findOrCreate("instagram", "visitor-1").id).not.toBe(first.id);
    expect(first.status).toBe("active");
  });

  it("хранит сообщения по порядку и отдаёт последние N", () => {
    const { repo } = repository();
    const { id } = repo.findOrCreate("web", "v");
    for (let i = 1; i <= 5; i++) {
      repo.appendMessage(id, {
        role: i % 2 ? "user" : "assistant",
        parts: text(`m${i}`),
      });
    }
    expect(repo.messages(id).map((m) => m.parts)).toEqual(
      [1, 2, 3, 4, 5].map((i) => text(`m${i}`)),
    );
    expect(repo.messages(id, 2).map((m) => m.parts)).toEqual([
      text("m4"),
      text("m5"),
    ]);
  });

  it("передаёт разговор менеджеру и возвращает агенту", () => {
    const { repo } = repository();
    const { id } = repo.findOrCreate("web", "v");
    repo.handOff(id, "return", "Хочет вернуть iPhone");
    expect(repo.byId(id)).toMatchObject({
      status: "handoff",
      handoffReason: "return",
      handoffSummary: "Хочет вернуть iPhone",
    });
    expect(repo.listHandoffs().map((c) => c.id)).toEqual([id]);

    repo.returnToAgent(id);
    expect(repo.byId(id)?.status).toBe("active");
    expect(repo.listHandoffs()).toEqual([]);
  });

  it("считает сообщения клиента в окне времени", () => {
    const { repo, advance } = repository();
    const { id } = repo.findOrCreate("web", "v");
    const windowStart = new Date("2026-12-17T12:00:00Z");
    advance(1);
    repo.appendMessage(id, { role: "user", parts: text("1") });
    repo.appendMessage(id, { role: "assistant", parts: text("ответ") });
    advance(1);
    repo.appendMessage(id, { role: "user", parts: text("2") });
    expect(repo.countUserMessagesSince(id, windowStart)).toBe(2);
    expect(
      repo.countUserMessagesSince(id, new Date("2026-12-17T13:00:00Z")),
    ).toBe(0);
  });

  it("не даёт сохранить сообщение с повторным id", () => {
    const { repo } = repository();
    const { id } = repo.findOrCreate("web", "v");
    repo.appendMessage(id, { id: "same", role: "user", parts: text("1") });
    expect(() =>
      repo.appendMessage(id, { id: "same", role: "user", parts: text("2") }),
    ).toThrow();
  });
});

describe("сообщения для клиента и для модели", () => {
  const stored = [
    {
      id: "1",
      role: "user" as const,
      parts: text("Хочу вернуть"),
      createdAt: "",
    },
    {
      id: "2",
      role: "manager" as const,
      parts: text("Здравствуйте!"),
      createdAt: "",
    },
  ];

  it("клиент видит ответ менеджера как сообщение с пометкой автора", () => {
    expect(toClientMessages(stored)[1]).toEqual({
      id: "2",
      role: "assistant",
      parts: text("Здравствуйте!"),
      metadata: { author: "manager" },
    });
  });

  it("модель видит ответ менеджера с пометкой в тексте", () => {
    expect(toAgentMessages(stored)[1]).toEqual({
      id: "2",
      role: "assistant",
      parts: text("[Ответ менеджера магазина] Здравствуйте!"),
    });
  });
});
