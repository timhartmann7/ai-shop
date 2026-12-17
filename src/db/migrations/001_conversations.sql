-- Разговоры с клиентами и их сообщения (слайс 2).

CREATE TABLE conversations (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('web', 'instagram')),
  -- cookie посетителя на сайте или IGSID в Instagram; уникален внутри канала
  external_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'handoff')),
  handoff_reason TEXT CHECK (handoff_reason IN ('return', 'complaint', 'human', 'other')),
  handoff_summary TEXT,
  handoff_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (channel, external_id)
);

CREATE INDEX conversations_status ON conversations (status, handoff_at);

CREATE TABLE messages (
  -- порядок сообщений в разговоре
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'manager')),
  -- части сообщения UI (UIMessage.parts) в JSON; text сохраняет порядок ключей для кэша промпта
  parts TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX messages_conversation ON messages (conversation_id, seq);
CREATE INDEX messages_role_time ON messages (conversation_id, role, created_at);
