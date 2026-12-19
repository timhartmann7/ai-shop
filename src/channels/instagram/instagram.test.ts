import { describe, expect, it } from "vitest";
import {
  scriptedModel,
  type ScriptedStep,
} from "@/agent/testing/scripted-model";
import { catalog } from "@/catalog";
import { testShop } from "@/checkout/testing/fake-stripe";
import { InstagramEventRepository } from "./event-repository";
import {
  ATTACHMENT_REPLY,
  handleInstagramVerify,
  handleInstagramWebhook,
  type InstagramDeps,
} from "./handler";
import { notifyCustomer, notifyOrderPaid } from "./notify";
import { cartText, publicPhotoUrl } from "./outgoing";
import {
  graphHost,
  sendApiBody,
  type InstagramSender,
  type OutgoingMessage,
} from "./send-api";
import { isValidSignature, signBody } from "./signature";
import {
  MAX_MESSAGE_BYTES,
  stripMarkdown,
  truncateUtf8,
  utf8Bytes,
} from "./text";
import { parseInstagramWebhook } from "./webhook-payload";

const SECRET = "test_app_secret";
const ACCOUNT = "17841400000000001";
const CUSTOMER = "1234567890123456";
const BASE = "https://shop.example.test";

/** Пример из документации Meta (webhooks/examples), с подставленными значениями. */
function messagePayload(
  mid: string,
  message: Record<string, unknown>,
  { echo = false } = {},
) {
  return {
    object: "instagram",
    entry: [
      {
        id: ACCOUNT,
        time: 1_766_000_000_000,
        messaging: [
          {
            sender: { id: echo ? ACCOUNT : CUSTOMER },
            recipient: { id: echo ? CUSTOMER : ACCOUNT },
            timestamp: 1_766_000_000_000,
            message: { mid, ...message, ...(echo ? { is_echo: true } : {}) },
          },
        ],
      },
    ],
  };
}

class RecordingSender implements InstagramSender {
  sent: { to: string; message: OutgoingMessage }[] = [];
  private counter = 0;
  async send(to: string, message: OutgoingMessage) {
    this.sent.push({ to, message });
    this.counter += 1;
    return { ok: true as const, messageId: `out-${this.counter}` };
  }
}

function setup(steps: ScriptedStep[] = [{ text: "Здравствуйте!" }]) {
  let now = new Date("2026-12-17T15:00:00Z");
  const shop = testShop({ now: () => now });
  const sender = new RecordingSender();
  const events = new InstagramEventRepository(shop.db, () => now);
  const tasks: Promise<void>[] = [];
  const model = scriptedModel(steps);
  const deps: InstagramDeps = {
    conversations: shop.conversations,
    events,
    catalog,
    cart: shop.cart,
    checkout: shop.checkout,
    model,
    sender,
    timezone: shop.timezone,
    baseUrl: BASE,
    verifyToken: "verify-me",
    appSecrets: [SECRET],
    schedule: (task) => {
      tasks.push(task());
    },
    now: () => now,
    knowledge: "БЛОК ЗНАНИЙ",
    onLog: () => {},
    echoDelayMs: 0,
  };
  async function deliver(payload: unknown) {
    const raw = JSON.stringify(payload);
    const response = handleInstagramWebhook(raw, signBody(raw, SECRET), deps);
    await Promise.all(tasks.splice(0));
    return response;
  }
  return {
    deps,
    shop,
    sender,
    events,
    model,
    deliver,
    advance(ms: number) {
      now = new Date(now.getTime() + ms);
    },
  };
}

describe("подпись вебхука", () => {
  const raw = JSON.stringify(messagePayload("m1", { text: "привет" }));

  it("верная подпись принимается", () => {
    expect(isValidSignature(raw, signBody(raw, SECRET), [SECRET])).toBe(true);
  });

  it("подходит любой из двух секретов", () => {
    expect(
      isValidSignature(raw, signBody(raw, SECRET), ["other", SECRET]),
    ).toBe(true);
  });

  it("неверная, чужая или отсутствующая подпись отклоняется", () => {
    expect(isValidSignature(raw, signBody(raw, "wrong"), [SECRET])).toBe(false);
    expect(isValidSignature(`${raw} `, signBody(raw, SECRET), [SECRET])).toBe(
      false,
    );
    expect(isValidSignature(raw, null, [SECRET])).toBe(false);
    expect(isValidSignature(raw, "sha256=abc", [SECRET])).toBe(false);
  });

  it("вебхук с неверной подписью → 401, агент не запускается", async () => {
    const { deps, model, shop } = setup();
    const raw = JSON.stringify(messagePayload("m1", { text: "привет" }));
    const response = handleInstagramWebhook(raw, signBody(raw, "wrong"), deps);
    expect(response.status).toBe(401);
    expect(model.doStreamCalls).toHaveLength(0);
    expect(shop.conversations.find("instagram", CUSTOMER)).toBeUndefined();
  });

  it("без секрета → 500", () => {
    const { deps } = setup();
    const response = handleInstagramWebhook("{}", null, {
      ...deps,
      appSecrets: [],
    });
    expect(response.status).toBe(500);
  });
});

describe("проверка адреса вебхука", () => {
  const url = (token: string) =>
    new URL(
      `${BASE}/api/instagram/webhook?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=1158201444`,
    );

  it("верный токен → hub.challenge как есть", async () => {
    const response = handleInstagramVerify(url("verify-me"), "verify-me");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("1158201444");
  });

  it("неверный токен → 403", () => {
    expect(handleInstagramVerify(url("nope"), "verify-me").status).toBe(403);
  });

  it("токен не настроен → 500", () => {
    expect(handleInstagramVerify(url("verify-me"), undefined).status).toBe(500);
  });
});

describe("разбор вебхука", () => {
  it("входящий текст, эхо и вложение", () => {
    expect(
      parseInstagramWebhook(messagePayload("m1", { text: "есть Air?" })),
    ).toEqual([
      {
        kind: "text",
        mid: "m1",
        customerId: CUSTOMER,
        accountId: ACCOUNT,
        text: "есть Air?",
        timestamp: 1_766_000_000_000,
      },
    ]);
    expect(
      parseInstagramWebhook(
        messagePayload("m2", { text: "ответ" }, { echo: true }),
      )[0],
    ).toMatchObject({ kind: "echo", customerId: CUSTOMER, accountId: ACCOUNT });
    expect(
      parseInstagramWebhook(
        messagePayload("m3", {
          attachments: [{ type: "image", payload: { url: "https://x" } }],
        }),
      )[0],
    ).toMatchObject({ kind: "attachment" });
  });

  it("форма-массив из документации тоже разбирается", () => {
    const events = parseInstagramWebhook([
      messagePayload("m1", { text: "привет" }),
    ]);
    expect(events).toHaveLength(1);
  });

  it("прочтения, реакции, удалённые и чужие объекты пропускаются", () => {
    const seen = {
      object: "instagram",
      entry: [
        {
          id: ACCOUNT,
          time: 1,
          messaging: [
            {
              sender: { id: CUSTOMER },
              recipient: { id: ACCOUNT },
              timestamp: 1,
              read: { mid: "m1" },
            },
            {
              sender: { id: CUSTOMER },
              recipient: { id: ACCOUNT },
              timestamp: 1,
              reaction: { mid: "m1", action: "react", reaction: "love" },
            },
          ],
        },
      ],
    };
    expect(parseInstagramWebhook(seen)).toEqual([]);
    expect(
      parseInstagramWebhook(messagePayload("m1", { is_deleted: true })),
    ).toEqual([]);
    expect(
      parseInstagramWebhook({
        ...messagePayload("m1", { text: "x" }),
        object: "page",
      }),
    ).toEqual([]);
    expect(parseInstagramWebhook("мусор")).toEqual([]);
  });
});

describe("текст для директа", () => {
  it("короткий текст не меняется", () => {
    expect(truncateUtf8("Есть в голубом.")).toBe("Есть в голубом.");
  });

  it("кириллица обрезается до 1000 байт по концу предложения", () => {
    const sentence = "Этот iPhone Air есть в голубом цвете на складе. ";
    const long = sentence.repeat(40);
    expect(utf8Bytes(long)).toBeGreaterThan(MAX_MESSAGE_BYTES);
    const cut = truncateUtf8(long);
    expect(utf8Bytes(cut)).toBeLessThanOrEqual(MAX_MESSAGE_BYTES);
    expect(cut.endsWith(".")).toBe(true);
    expect(long.startsWith(cut)).toBe(true);
  });

  it("без концов предложений — по слову с многоточием", () => {
    const cut = truncateUtf8("слово ".repeat(300));
    expect(utf8Bytes(cut)).toBeLessThanOrEqual(MAX_MESSAGE_BYTES);
    expect(cut.endsWith("слово…")).toBe(true);
  });

  it("markdown убирается", () => {
    expect(stripMarkdown("**iPhone Air** — *$999*, `256 ГБ`")).toBe(
      "iPhone Air — $999, 256 ГБ",
    );
    expect(stripMarkdown("[Открыть](https://a.b/c)")).toBe(
      "Открыть https://a.b/c",
    );
  });
});

describe("Send API", () => {
  it("хост по виду токена", () => {
    expect(graphHost("IGAAxyz")).toBe("graph.instagram.com");
    expect(graphHost("EAAxyz")).toBe("graph.facebook.com");
    expect(graphHost("EAA", "https://graph.instagram.com/")).toBe(
      "graph.instagram.com",
    );
  });

  it("generic template с кнопкой «Оплатить»", () => {
    const body = sendApiBody(CUSTOMER, {
      type: "payment",
      title: "Заказ ORC-000001",
      subtitle: "К оплате $999",
      imageUrl: `${BASE}/api/instagram/photo/iphone-air/sky-blue`,
      url: "https://checkout.stripe.com/c/pay/cs_test_1",
      buttonTitle: "Оплатить",
    });
    expect(body).toEqual({
      recipient: { id: CUSTOMER },
      message: {
        attachment: {
          type: "template",
          payload: {
            template_type: "generic",
            elements: [
              {
                title: "Заказ ORC-000001",
                subtitle: "К оплате $999",
                image_url: `${BASE}/api/instagram/photo/iphone-air/sky-blue`,
                default_action: {
                  type: "web_url",
                  url: "https://checkout.stripe.com/c/pay/cs_test_1",
                },
                buttons: [
                  {
                    type: "web_url",
                    url: "https://checkout.stripe.com/c/pay/cs_test_1",
                    title: "Оплатить",
                  },
                ],
              },
            ],
          },
        },
      },
    });
  });

  it("фото — вложение-картинка в JPEG через наш адрес", () => {
    expect(publicPhotoUrl(BASE, "/products/iphone-air/sky-blue.webp")).toBe(
      `${BASE}/api/instagram/photo/iphone-air/sky-blue`,
    );
    expect(
      sendApiBody(CUSTOMER, { type: "image", url: "https://x/y" }),
    ).toEqual({
      recipient: { id: CUSTOMER },
      message: {
        attachment: { type: "image", payload: { url: "https://x/y" } },
      },
    });
  });
});

describe("разговор в директе", () => {
  it("текст клиента → ответ агента без markdown, разговор instagram + IGSID", async () => {
    const { deliver, sender, shop, model } = setup([
      { text: "**Да**, iPhone Air есть в голубом." },
    ]);
    const response = await deliver(
      messagePayload("m1", { text: "есть iPhone Air в голубом?" }),
    );
    expect(response.status).toBe(200);
    expect(sender.sent).toEqual([
      {
        to: CUSTOMER,
        message: { type: "text", text: "Да, iPhone Air есть в голубом." },
      },
    ]);
    const conversation = shop.conversations.find("instagram", CUSTOMER)!;
    expect(
      shop.conversations.messages(conversation.id).map((m) => m.role),
    ).toEqual(["user", "assistant"]);
    expect(JSON.stringify(model.doStreamCalls[0]!.prompt)).toContain(
      "директ Instagram",
    );
  });

  it("повтор того же вебхука не порождает второй ответ", async () => {
    const { deliver, sender, model } = setup();
    const payload = messagePayload("m1", { text: "привет" });
    await deliver(payload);
    await deliver(payload);
    expect(sender.sent).toHaveLength(1);
    expect(model.doStreamCalls).toHaveLength(1);
  });

  it("эхо нашего ответа не будит агента и не пишется менеджером", async () => {
    const { deliver, sender, shop, model } = setup();
    await deliver(messagePayload("m1", { text: "привет" }));
    await deliver(
      messagePayload("out-1", { text: "Здравствуйте!" }, { echo: true }),
    );
    expect(model.doStreamCalls).toHaveLength(1);
    expect(sender.sent).toHaveLength(1);
    const conversation = shop.conversations.find("instagram", CUSTOMER)!;
    expect(
      shop.conversations.messages(conversation.id).map((m) => m.role),
    ).toEqual(["user", "assistant"]);
  });

  it("менеджер ответил из приложения Instagram: эхо сохраняется как ответ менеджера, агент молчит", async () => {
    const { deliver, shop, model } = setup();
    await deliver(messagePayload("m1", { text: "привет" }));
    const echo = messagePayload(
      "manual-1",
      { text: "Это Анна из магазина" },
      { echo: true },
    );
    await deliver(echo);
    await deliver(echo);
    expect(model.doStreamCalls).toHaveLength(1);
    const conversation = shop.conversations.find("instagram", CUSTOMER)!;
    expect(
      shop.conversations.messages(conversation.id).map((m) => m.role),
    ).toEqual(["user", "assistant", "manager"]);
  });

  it("вложение без текста → просьба написать текстом, без хода агента", async () => {
    const { deliver, sender, model } = setup();
    await deliver(
      messagePayload("m1", {
        attachments: [{ type: "image", payload: { url: "https://x" } }],
      }),
    );
    expect(model.doStreamCalls).toHaveLength(0);
    expect(sender.sent[0]!.message).toEqual({
      type: "text",
      text: ATTACHMENT_REPLY,
    });
  });

  it("«покажи его» → фото-вложение через JPEG-адрес", async () => {
    const { deliver, sender } = setup([
      {
        toolCalls: [
          {
            toolName: "show_product_photo",
            input: { productId: "iphone-air", colorId: "sky-blue" },
          },
        ],
      },
      { text: "Вот iPhone Air в голубом." },
    ]);
    await deliver(messagePayload("m1", { text: "покажи его" }));
    expect(sender.sent.map((item) => item.message)).toEqual([
      { type: "text", text: "Вот iPhone Air в голубом." },
      { type: "image", url: `${BASE}/api/instagram/photo/iphone-air/sky-blue` },
    ]);
  });

  it("«беру» → ответ, корзина текстом с итогом из расчёта и карточка «Оплатить»", async () => {
    const product = (await catalog.all()).find(
      (item) => item.id === "iphone-air",
    )!;
    const variant =
      product.variants.find((item) => item.inStock) ?? product.variants[0]!;
    const { deliver, sender, shop } = setup([
      {
        toolCalls: [
          {
            toolName: "add_to_cart",
            input: { sku: variant.sku, colorId: "sky-blue", quantity: 1 },
          },
          { toolName: "set_delivery", input: { method: "pickup" } },
        ],
      },
      { toolCalls: [{ toolName: "create_checkout_link", input: {} }] },
      { text: "Готово, вот ссылка на оплату." },
    ]);
    await deliver(messagePayload("m1", { text: "беру, самовывоз" }));
    const messages = sender.sent.map((item) => item.message);
    expect(messages.map((m) => m.type)).toEqual(["text", "text", "payment"]);
    const conversation = shop.conversations.find("instagram", CUSTOMER)!;
    const pricing = await shop.cart.view(conversation.id);
    expect(messages[1]).toEqual({ type: "text", text: cartText(pricing) });
    expect(cartText(pricing)).toContain("Итого:");
    expect(messages[2]).toMatchObject({
      type: "payment",
      buttonTitle: "Оплатить",
      imageUrl: `${BASE}/api/instagram/photo/iphone-air/sky-blue`,
    });
  });

  it("разговор у менеджера: агент молчит", async () => {
    const { deliver, sender, shop, model } = setup();
    const conversation = shop.conversations.findOrCreate("instagram", CUSTOMER);
    shop.conversations.handOff(conversation.id, "human", "Просит человека");
    await deliver(messagePayload("m1", { text: "ау?" }));
    expect(model.doStreamCalls).toHaveLength(0);
    expect(sender.sent).toHaveLength(0);
    expect(shop.conversations.messages(conversation.id)).toHaveLength(1);
  });

  it("корзина Instagram отдельно от корзины сайта", async () => {
    const { deliver, shop } = setup([{ text: "Ок." }]);
    await deliver(messagePayload("m1", { text: "привет" }));
    const ig = shop.conversations.find("instagram", CUSTOMER)!;
    const web = shop.conversations.findOrCreate("web", CUSTOMER);
    expect(ig.id).not.toBe(web.id);
  });
});

describe("сообщения не в ответ клиенту", () => {
  it("ответ менеджера уходит в директ, пока открыто окно 24 часа", async () => {
    const { deliver, sender, shop, events, advance, deps } = setup();
    await deliver(messagePayload("m1", { text: "привет" }));
    const conversation = shop.conversations.find("instagram", CUSTOMER)!;
    const notify = { ...deps, events, now: deps.now };
    expect(
      await notifyCustomer(conversation.id, "**Да**, поможем", notify),
    ).toBe("sent");
    expect(sender.sent.at(-1)!.message).toEqual({
      type: "text",
      text: "Да, поможем",
    });
    advance(25 * 60 * 60 * 1000);
    expect(await notifyCustomer(conversation.id, "Ещё раз", notify)).toBe(
      "window-closed",
    );
  });

  it("сайту ничего не уходит", async () => {
    const { shop, deps } = setup();
    const web = shop.conversations.findOrCreate("web", "visitor");
    expect(await notifyCustomer(web.id, "текст", deps)).toBe("not-instagram");
  });

  it("оплата заказа из директа → подтверждение с номером заказа", async () => {
    const { deliver, sender, shop, deps } = setup();
    await deliver(messagePayload("m1", { text: "привет" }));
    const conversation = shop.conversations.find("instagram", CUSTOMER)!;
    const order = {
      id: 1,
      number: "ORC-000001",
      conversationId: conversation.id,
      stripeSessionId: "cs_1",
      checkoutUrl: "https://checkout",
      snapshot: { delivery: { method: "pickup" } },
      amountCents: 99_900,
      currency: "usd",
      status: "paid",
      createdAt: "2026-12-17T15:00:00Z",
      paidAt: "2026-12-17T15:05:00Z",
    } as unknown as Parameters<typeof notifyOrderPaid>[0];
    expect(await notifyOrderPaid(order, deps)).toBe("sent");
    const text = (sender.sent.at(-1)!.message as { text: string }).text;
    expect(text).toContain("ORC-000001");
    expect(text).toContain("выдаче");
  });
});
