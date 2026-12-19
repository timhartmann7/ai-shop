import type { Db } from "@/db";

/** Обработанные сообщения директа (`instagram_events`): входящие для дедупликации, исходящие — чтобы узнать эхо. */
export class InstagramEventRepository {
  constructor(
    private readonly db: Db,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Занимает id входящего сообщения. `false` — его уже обрабатывали (Meta прислала вебхук повторно,
   * или два одинаковых запроса пришли одновременно): второй раз не отвечаем.
   */
  claimIncoming(mid: string): boolean {
    return this.insert(mid, "in");
  }

  /** Запоминает id сообщения, которое отправил магазин через Send API. */
  recordOutgoing(mid: string): void {
    this.insert(mid, "out");
  }

  /** Эхо этого сообщения — наш собственный ответ (а не менеджер из приложения Instagram). */
  isOwnMessage(mid: string): boolean {
    return (
      this.db
        .prepare<[string], { found: number }>(
          "SELECT 1 AS found FROM instagram_events WHERE message_mid = ? AND direction = 'out'",
        )
        .get(mid) !== undefined
    );
  }

  /** Эхо уже записано в разговор — для повторной доставки того же эха. */
  claimEcho(mid: string): boolean {
    return this.insert(`echo:${mid}`, "in");
  }

  private insert(mid: string, direction: "in" | "out"): boolean {
    const result = this.db
      .prepare(
        `INSERT INTO instagram_events (message_mid, direction, processed_at) VALUES (?, ?, ?)
         ON CONFLICT (message_mid) DO NOTHING`,
      )
      .run(mid, direction, this.now().toISOString());
    return result.changes === 1;
  }
}
