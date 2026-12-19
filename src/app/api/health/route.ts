import { getDb } from "@/db";

/** Health check для Docker: приложение отвечает и база открывается (миграции применены). */
export function GET() {
  try {
    getDb().prepare("SELECT 1").get();
    return Response.json({ ok: true });
  } catch (error) {
    console.error("[health] база недоступна", error);
    return Response.json({ ok: false }, { status: 503 });
  }
}
