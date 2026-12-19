import { APICallError } from "ai";
import { describe, expect, it } from "vitest";
import {
  failingModel,
  scriptedModel,
  silentModel,
} from "@/agent/testing/scripted-model";
import { catalog } from "@/catalog";
import { FakeStripe, testShop } from "@/checkout/testing/fake-stripe";
import type { LanguageModel } from "ai";
import {
  handleChatGet,
  handleChatPost,
  MAX_MESSAGE_LENGTH,
  type WebChatDeps,
} from "./chat-handler";

const VISITOR = "8f14e45f-ceea-4e7a-9b3c-2b6f0c1d2e3f";

function setup(
  model: LanguageModel = scriptedModel([{ text: "Здравствуйте." }]),
) {
  let now = new Date("2026-12-17T12:00:00Z");
  const shop = testShop({ now: () => now });
  const { conversations } = shop;
  const deps: WebChatDeps = {
    conversations,
    catalog,
    cart: shop.cart,
    checkout: shop.checkout,
    model,
    timezone: "America/New_York",
    now: () => now,
    knowledge: "БЛОК ЗНАНИЙ",
    onLog: () => {},
  };
  return {
    deps,
    conversations,
    shop,
    advance(ms: number) {
      now = new Date(now.getTime() + ms);
    },
  };
}

let counter = 0;
function body(text: string) {
  counter += 1;
  return {
    id: "site-chat",
    message: {
      id: `m${counter}`,
      role: "user",
      parts: [{ type: "text", text }],
    },
  };
}

/** Читает SSE-ответ useChat: склеенный текст и ошибки. */
async function readStream(response: Response) {
  const raw = await response.text();
  const chunks = raw
    .split("\n")
    .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
    .map((line) => JSON.parse(line.slice(6)) as Record<string, unknown>);
  // onEnd сохраняет ответ после конца стрима — даём ему отработать.
  await new Promise((resolve) => setTimeout(resolve, 10));
  return {
    text: chunks
      .filter((chunk) => chunk.type === "text-delta")
      .map((chunk) => chunk.delta)
      .join(""),
    errors: chunks
      .filter((chunk) => chunk.type === "error")
      .map((chunk) => chunk.errorText),
    chunks,
  };
}

describe("POST /api/chat", () => {
  it("стримит ответ агента и сохраняет оба сообщения", async () => {
    const { deps, conversations } = setup(
      scriptedModel([{ text: "iPhone 18 Pro 512 ГБ стоит **$1 399**." }]),
    );
    const response = await handleChatPost(
      VISITOR,
      body("Сколько стоит iPhone 18 Pro на 512 ГБ?"),
      deps,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const { text } = await readStream(response);
    expect(text).toBe("iPhone 18 Pro 512 ГБ стоит **$1 399**.");

    const state = handleChatGet(VISITOR, deps);
    expect(state.status).toBe("active");
    expect(state.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(conversations.find("web", VISITOR)).toBeDefined();
  });

  it("сохраняет только ответ, без «рассуждений вслух» модели", async () => {
    const { deps } = setup(
      scriptedModel([
        {
          text: "Условия:\n- Клиент спрашивает про самовывоз.\nФормируем ответ:\nСамовывоз бесплатный.",
        },
      ]),
    );
    await readStream(
      await handleChatPost(VISITOR, body("Самовывоз есть?"), deps),
    );
    const [, answer] = handleChatGet(VISITOR, deps).messages;
    expect(answer!.parts.filter((part) => part.type === "text")).toEqual([
      expect.objectContaining({ type: "text", text: "Самовывоз бесплатный." }),
    ]);
  });

  it("сохраняет карточку фото в истории", async () => {
    const { deps } = setup(
      scriptedModel([
        {
          toolCalls: [
            {
              toolName: "show_product_photo",
              input: { productId: "macbook-air-13", colorId: "sky-blue" },
            },
          ],
        },
        { text: "Вот он." },
      ]),
    );
    await readStream(await handleChatPost(VISITOR, body("Покажи"), deps));
    const [, answer] = handleChatGet(VISITOR, deps).messages;
    const photo = answer!.parts.find(
      (part) => part.type === "tool-show_product_photo",
    );
    expect(photo).toMatchObject({
      state: "output-available",
      output: { ok: true, imageUrl: "/products/macbook-air-13/sky-blue.webp" },
    });
  });

  it("после передачи менеджеру не вызывает агента и сохраняет сообщение клиента", async () => {
    const model = scriptedModel([
      {
        toolCalls: [
          {
            toolName: "handoff_to_manager",
            input: { reason: "return", summary: "Хочет вернуть телефон" },
          },
        ],
      },
      { text: "Передаю разговор менеджеру, он ответит здесь же." },
    ]);
    const { deps } = setup(model);
    const first = await readStream(
      await handleChatPost(VISITOR, body("Хочу вернуть телефон"), deps),
    );
    expect(first.text).toBe("Передаю разговор менеджеру, он ответит здесь же.");
    expect(handleChatGet(VISITOR, deps).status).toBe("handoff");
    const callsBefore = model.doStreamCalls.length;

    const second = await handleChatPost(VISITOR, body("Алло, вы тут?"), deps);
    expect(second.status).toBe(202);
    expect(await second.json()).toEqual({ status: "handoff" });
    expect(model.doStreamCalls.length).toBe(callsBefore);
    const state = handleChatGet(VISITOR, deps);
    expect(state.messages.at(-1)).toMatchObject({
      role: "user",
      parts: [{ type: "text", text: "Алло, вы тут?" }],
    });
  });

  it("после возврата агенту снова отвечает и видит ответ менеджера", async () => {
    const model = scriptedModel([{ text: "Чем ещё помочь?" }]);
    const { deps, conversations } = setup(model);
    const conversation = conversations.findOrCreate("web", VISITOR);
    conversations.handOff(conversation.id, "human", "Просит человека");
    conversations.appendMessage(conversation.id, {
      role: "manager",
      parts: [{ type: "text", text: "Вопрос решён." }],
    });
    conversations.returnToAgent(conversation.id);

    const { text } = await readStream(
      await handleChatPost(VISITOR, body("Спасибо"), deps),
    );
    expect(text).toBe("Чем ещё помочь?");
    expect(JSON.stringify(model.doStreamCalls[0]!.prompt)).toContain(
      "[Ответ менеджера магазина] Вопрос решён.",
    );
    const messages = handleChatGet(VISITOR, deps).messages;
    expect(messages[0]).toMatchObject({ metadata: { author: "manager" } });
  });

  it(`отклоняет сообщение длиннее ${MAX_MESSAGE_LENGTH} символов`, async () => {
    const { deps } = setup();
    const tooLong = await handleChatPost(
      VISITOR,
      body("а".repeat(MAX_MESSAGE_LENGTH + 1)),
      deps,
    );
    expect(tooLong.status).toBe(400);
    expect((await tooLong.json()).error).toContain("1000 символов");
    expect(handleChatGet(VISITOR, deps).messages).toEqual([]);

    const exact = await handleChatPost(
      VISITOR,
      body("а".repeat(MAX_MESSAGE_LENGTH)),
      deps,
    );
    expect(exact.status).toBe(200);
  });

  it("отклоняет пустое и битое сообщение", async () => {
    const { deps } = setup();
    expect((await handleChatPost(VISITOR, body("   "), deps)).status).toBe(400);
    expect(
      (await handleChatPost(VISITOR, { message: "hi" }, deps)).status,
    ).toBe(400);
    expect(
      (
        await handleChatPost(
          VISITOR,
          {
            message: {
              id: "x",
              role: "assistant",
              parts: [{ type: "text", text: "hi" }],
            },
          },
          deps,
        )
      ).status,
    ).toBe(400);
  });

  it("пропускает 20 сообщений в минуту и отклоняет 21-е", async () => {
    const { deps, advance } = setup();
    for (let i = 0; i < 20; i++) {
      const response = await handleChatPost(VISITOR, body(`вопрос ${i}`), deps);
      expect(response.status).toBe(200);
      await readStream(response);
      advance(1000);
    }
    const limited = await handleChatPost(VISITOR, body("ещё"), deps);
    expect(limited.status).toBe(429);
    expect((await limited.json()).error).toContain("20 в минуту");

    advance(60_000);
    expect(
      (await handleChatPost(VISITOR, body("теперь можно"), deps)).status,
    ).toBe(200);
  });

  it("лимит считается отдельно для каждого посетителя", async () => {
    const { deps } = setup();
    for (let i = 0; i < 20; i++) {
      await readStream(
        await handleChatPost(VISITOR, body(`вопрос ${i}`), deps),
      );
    }
    expect((await handleChatPost(VISITOR, body("ещё"), deps)).status).toBe(429);
    const other = "0b8c6a3e-1f2d-4c5b-8a9e-7d6c5b4a3f2e";
    expect((await handleChatPost(other, body("привет"), deps)).status).toBe(
      200,
    );
  });

  it("при исчерпанном лимите ключа отдаёт клиенту понятную ошибку", async () => {
    const { deps } = setup(
      failingModel(
        new APICallError({
          message: "Resource has been exhausted",
          url: "https://example.test",
          requestBodyValues: {},
          statusCode: 429,
          isRetryable: false,
        }),
      ),
    );
    const response = await handleChatPost(VISITOR, body("Привет"), deps);
    const { errors } = await readStream(response);
    expect(errors).toEqual([
      "Продавец сейчас перегружен: исчерпан лимит запросов к ИИ. Попробуйте через минуту.",
    ]);
  });

  it("при перегрузке провайдера (503) говорит, что сервис перегружен", async () => {
    const { deps } = setup(
      failingModel(
        new APICallError({
          message: "This model is currently experiencing high demand.",
          url: "https://example.test",
          requestBodyValues: {},
          statusCode: 503,
          isRetryable: false,
        }),
      ),
    );
    const { errors } = await readStream(
      await handleChatPost(VISITOR, body("Привет"), deps),
    );
    expect(errors).toEqual([
      "Сервис ИИ сейчас перегружен. Попробуйте ещё раз через минуту.",
    ]);
  });

  it("при сбое модели отдаёт общую понятную ошибку и не сохраняет пустой ответ", async () => {
    const { deps } = setup(failingModel(new Error("socket hang up")));
    const { errors } = await readStream(
      await handleChatPost(VISITOR, body("Привет"), deps),
    );
    expect(errors).toEqual([
      "Не получилось ответить: сервис ИИ сейчас недоступен. Попробуйте ещё раз через минуту.",
    ]);
    expect(handleChatGet(VISITOR, deps).messages.map((m) => m.role)).toEqual([
      "user",
    ]);
  });
});

describe("POST /api/chat: зависшая модель", () => {
  it("по таймауту отдаёт понятную ошибку, а не пустой ответ", async () => {
    const { deps } = setup(silentModel());
    deps.timeout = { totalMs: 300, firstChunkMs: 100 };
    const { errors } = await readStream(
      await handleChatPost(VISITOR, body("Привет"), deps),
    );
    expect(errors).toEqual([
      "Продавец не успел ответить: сервис ИИ отвечает слишком долго. Попробуйте ещё раз.",
    ]);
  });
});

describe("GET /api/chat", () => {
  it("без cookie отдаёт пустую историю", () => {
    const { deps } = setup();
    expect(handleChatGet(undefined, deps)).toEqual({
      status: "active",
      messages: [],
    });
  });
});

describe("корзина и оплата в чате", () => {
  it("агент кладёт товар инструментом: позиция в базе, результат в истории для панели", async () => {
    const { deps, shop, conversations } = setup(
      scriptedModel([
        {
          toolCalls: [
            {
              toolName: "add_to_cart",
              input: {
                sku: "iphone-18-pro-256gb",
                colorId: "black",
                quantity: 1,
              },
            },
          ],
        },
        { text: "Положил iPhone 18 Pro в корзину." },
      ]),
    );
    await readStream(
      await handleChatPost(
        VISITOR,
        body("Добавь iPhone 18 Pro 256 ГБ чёрный"),
        deps,
      ),
    );
    const conversation = conversations.find("web", VISITOR)!;
    expect(shop.carts.get(conversation.id).items).toEqual([
      { sku: "iphone-18-pro-256gb", colorId: "black", quantity: 1 },
    ]);
    const [, answer] = handleChatGet(VISITOR, deps).messages;
    expect(
      answer!.parts.find((part) => part.type === "tool-add_to_cart"),
    ).toMatchObject({ state: "output-available", output: { ok: true } });
  });

  it("ссылка на оплату — в результате для кнопки, но не в запросе к модели", async () => {
    const model = scriptedModel([
      { toolCalls: [{ toolName: "create_checkout_link", input: {} }] },
      { text: "Заказ ORC-000001 — нажмите «Оплатить»." },
    ]);
    const { deps, shop, conversations } = setup(model);
    const { id } = conversations.findOrCreate("web", VISITOR);
    await shop.cart.add(id, {
      sku: "iphone-17-256gb",
      colorId: "sage",
      quantity: 1,
    });
    await shop.cart.setDelivery(id, "pickup");
    await readStream(
      await handleChatPost(VISITOR, body("Давайте оплату"), deps),
    );

    const [, answer] = handleChatGet(VISITOR, deps).messages;
    expect(
      answer!.parts.find((part) => part.type === "tool-create_checkout_link"),
    ).toMatchObject({
      output: { ok: true, url: expect.stringContaining("checkout.stripe.com") },
    });
    expect(JSON.stringify(model.doStreamCalls[1]!.prompt)).not.toContain(
      "checkout.stripe.com",
    );
  });

  it("в динамическом сообщении — корзина и статус заказа; оплату видно и без вебхука", async () => {
    const model = scriptedModel([{ text: "Да, заказ оплачен." }]);
    const { deps, shop, conversations } = setup(model);
    const { id } = conversations.findOrCreate("web", VISITOR);
    await shop.cart.add(id, {
      sku: "iphone-17-256gb",
      colorId: "sage",
      quantity: 1,
    });
    await shop.cart.setDelivery(id, "pickup");
    await shop.checkout.createLink(id);

    await readStream(
      await handleChatPost(VISITOR, body("Сколько выходит?"), deps),
    );
    const before = model.doStreamCalls[0]!.prompt[1]!;
    expect(JSON.stringify(before)).toContain("ORC-000001 — НЕ оплачен");
    expect(JSON.stringify(before)).toContain("Корзина клиента сейчас: 1 шт.");

    // клиент оплатил, вебхука нет (stripe listen не запущен), страницу успеха не открыл
    const order = shop.orders.latest(id)!;
    (shop.stripe as FakeStripe).pay(order.stripeSessionId!);
    await readStream(
      await handleChatPost(VISITOR, body("Мой заказ оплачен?"), deps),
    );
    const after = JSON.stringify(model.doStreamCalls[1]!.prompt[1]);
    expect(after).toContain("ORC-000001 — ОПЛАЧЕН");
    expect(after).toContain("Корзина клиента сейчас пуста.");
    expect(shop.orders.byId(order.id)!.status).toBe("paid");
  });
});
