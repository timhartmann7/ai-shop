import { describe, expect, it } from "vitest";
import { catalog } from "@/catalog";
import { ConversationRepository } from "@/conversations/conversation-repository";
import { openDatabase } from "@/db/database";
import { createAgentTools } from ".";

function setup() {
  const conversations = new ConversationRepository(openDatabase(":memory:"));
  const conversation = conversations.findOrCreate("web", "visitor");
  const tools = createAgentTools({
    catalog,
    conversations,
    conversationId: conversation.id,
  });
  return { tools, conversations, conversationId: conversation.id };
}

const options = { toolCallId: "call-1", messages: [], context: {} };

describe("show_product_photo", () => {
  it("возвращает фото, название, цвет и цену из каталога", async () => {
    const { tools } = setup();
    const result = await tools.show_product_photo.execute!(
      { productId: "macbook-air-13", colorId: "sky-blue" },
      options,
    );
    const product = (await catalog.all()).find(
      (p) => p.id === "macbook-air-13",
    )!;
    expect(result).toEqual({
      ok: true,
      productId: "macbook-air-13",
      name: product.name,
      colorId: "sky-blue",
      colorName: "Небесно-голубой",
      imageUrl: "/products/macbook-air-13/sky-blue.webp",
      href: "/product/macbook-air-13",
      price: product.startingPrice().format(),
      priceFrom: true,
      inStock: true,
    });
  });

  it("у товара с одной ценой не пишет «от»", async () => {
    const { tools } = setup();
    const result = await tools.show_product_photo.execute!(
      { productId: "usb-c-20w-power-adapter", colorId: "white" },
      options,
    );
    expect(result).toMatchObject({ ok: true, priceFrom: false });
  });

  it("на неизвестный товар отвечает ошибкой", async () => {
    const { tools } = setup();
    const result = await tools.show_product_photo.execute!(
      { productId: "iphone-99", colorId: "black" },
      options,
    );
    expect(result).toEqual({
      ok: false,
      error: "В каталоге нет товара с id «iphone-99».",
    });
  });

  it("на неизвестный цвет отвечает ошибкой и списком цветов", async () => {
    const { tools } = setup();
    const result = await tools.show_product_photo.execute!(
      { productId: "iphone-duo", colorId: "gold" },
      options,
    );
    expect(result).toMatchObject({
      ok: false,
      availableColors: [
        { id: "night-sky", name: "Ночное небо" },
        { id: "star-white", name: "Звёздный белый" },
      ],
    });
  });

  it("схема не принимает вход без colorId", async () => {
    const { tools } = setup();
    const schema = tools.show_product_photo.inputSchema as unknown as {
      safeParse(value: unknown): { success: boolean };
    };
    expect(schema.safeParse({ productId: "iphone-17" }).success).toBe(false);
  });
});

describe("handoff_to_manager", () => {
  it("переводит разговор в handoff с причиной и описанием", async () => {
    const { tools, conversations, conversationId } = setup();
    const result = await tools.handoff_to_manager.execute!(
      { reason: "return", summary: "Хочет вернуть телефон" },
      options,
    );
    expect(result).toEqual({
      ok: true,
      replyToCustomer: "Передаю разговор менеджеру, он ответит здесь же.",
    });
    expect(conversations.byId(conversationId)).toMatchObject({
      status: "handoff",
      handoffReason: "return",
      handoffSummary: "Хочет вернуть телефон",
    });
  });

  it("схема принимает только известные причины", () => {
    const { tools } = setup();
    const schema = tools.handoff_to_manager.inputSchema as unknown as {
      safeParse(value: unknown): { success: boolean };
    };
    expect(schema.safeParse({ reason: "refund", summary: "x" }).success).toBe(
      false,
    );
    expect(schema.safeParse({ reason: "human", summary: "" }).success).toBe(
      false,
    );
    expect(
      schema.safeParse({ reason: "human", summary: "Просит человека" }).success,
    ).toBe(true);
  });
});
