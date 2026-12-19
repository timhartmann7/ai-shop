-- Instagram (слайс 4): id сообщений директа, которые уже обработаны.
-- Входящие — чтобы повтор вебхука не породил второй ответ; исходящие (наши ответы) — чтобы их эхо не записалось
-- в разговор как ответ менеджера.
CREATE TABLE instagram_events (
  message_mid TEXT PRIMARY KEY,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  processed_at TEXT NOT NULL
);
