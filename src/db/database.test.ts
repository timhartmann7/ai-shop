import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "./database";

describe("openDatabase", () => {
  it("создаёт таблицы разговоров, корзины и заказов в базе в памяти", () => {
    const db = openDatabase(":memory:");
    const tables = db
      .prepare<[], { name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
      )
      .all()
      .map((row) => row.name);
    expect(tables).toEqual(
      expect.arrayContaining([
        "conversations",
        "messages",
        "schema_migrations",
        "carts",
        "cart_items",
        "orders",
        "stripe_events",
      ]),
    );
  });

  it("применяет каждую миграцию один раз, повторное открытие файла не падает", () => {
    const dir = mkdtempSync(join(tmpdir(), "orchard-db-"));
    try {
      const path = join(dir, "nested", "test.db");
      openDatabase(path).close();
      const db = openDatabase(path);
      const applied = db
        .prepare<[], { name: string }>("SELECT name FROM schema_migrations")
        .all();
      expect(applied.map((row) => row.name)).toEqual([
        "001_conversations.sql",
        "002_cart_checkout.sql",
        "003_instagram.sql",
      ]);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("проверяет значения статуса и роли на уровне базы", () => {
    const db = openDatabase(":memory:");
    expect(() =>
      db
        .prepare(
          "INSERT INTO conversations (id, channel, external_id, status, created_at, updated_at) VALUES ('1', 'web', 'x', 'closed', '', '')",
        )
        .run(),
    ).toThrow(/CHECK constraint/);
  });
});
