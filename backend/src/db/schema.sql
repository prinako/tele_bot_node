-- Canonical PostgreSQL schema.
-- The backend applies this file on startup; statements must stay idempotent.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  telegram_id BIGINT NOT NULL UNIQUE,

  username TEXT,
  first_name TEXT,
  last_name TEXT,
  display_name TEXT,

  is_admin BOOLEAN NOT NULL DEFAULT FALSE,
  is_allowed BOOLEAN NOT NULL DEFAULT TRUE,

  last_seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS banks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  name TEXT NOT NULL UNIQUE,

  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 100,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pix_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  user_id UUID NOT NULL REFERENCES users(id)
    ON DELETE CASCADE,
  bank_id UUID NOT NULL REFERENCES banks(id)
    ON DELETE RESTRICT,

  pix TEXT NOT NULL,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT unique_pix_key UNIQUE (pix),
  CONSTRAINT unique_user_bank_pix UNIQUE (user_id, bank_id, pix)
);

CREATE TABLE IF NOT EXISTS agenda_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  created_by_user_id UUID NOT NULL REFERENCES users(id)
    ON DELETE CASCADE,

  chat_id BIGINT NOT NULL,
  message_thread_id BIGINT,
  topic_id BIGINT,

  due_date DATE NOT NULL,
  title TEXT NOT NULL,
  total_amount NUMERIC(12, 2) NOT NULL,
  description TEXT NOT NULL,

  pix_key_id UUID REFERENCES pix_keys(id)
    ON DELETE SET NULL,

  pix TEXT NOT NULL,
  bank TEXT NOT NULL,

  is_fully_paid BOOLEAN NOT NULL DEFAULT FALSE,
  fully_paid_at TIMESTAMPTZ,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS agenda_payment_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  agenda_payment_id UUID NOT NULL REFERENCES agenda_payments(id)
    ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id)
    ON DELETE CASCADE,

  is_responsible BOOLEAN NOT NULL DEFAULT TRUE,
  is_paid BOOLEAN NOT NULL DEFAULT FALSE,
  paid_at TIMESTAMPTZ,

  amount_share NUMERIC(12, 2),

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT unique_payment_user UNIQUE (agenda_payment_id, user_id)
);

-- Reminder delivery history (task 14, docs/codebase-analysis-tasks.md).
-- One row per bill per America/Belem calendar day. The bot claims the row
-- (INSERT ... ON CONFLICT DO NOTHING) before sending and deletes it again if
-- Telegram rejects the send, so reruns, restarts and startup catch-up never
-- send the same reminder twice. Rows go away with their bill (ON DELETE
-- CASCADE); the primary key's leading column indexes the foreign key.
CREATE TABLE IF NOT EXISTS agenda_reminder_deliveries (
  agenda_payment_id UUID NOT NULL REFERENCES agenda_payments(id)
    ON DELETE CASCADE,
  reminder_date DATE NOT NULL,
  days_left SMALLINT NOT NULL CHECK (days_left BETWEEN 0 AND 3),
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  PRIMARY KEY (agenda_payment_id, reminder_date)
);

CREATE TABLE IF NOT EXISTS bot_installations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  telegram_chat_id BIGINT NOT NULL UNIQUE,

  chat_type TEXT NOT NULL CHECK (
    chat_type IN ('private', 'group', 'supergroup', 'channel')
  ),
  title TEXT,
  username TEXT,

  added_by_telegram_user_id BIGINT,

  bot_status TEXT NOT NULL DEFAULT 'active',

  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bot_installation_topics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  bot_installation_id UUID NOT NULL REFERENCES bot_installations(id)
    ON DELETE CASCADE,

  message_thread_id BIGINT NOT NULL,
  name TEXT,

  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  is_active BOOLEAN NOT NULL DEFAULT TRUE,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT unique_bot_installation_topic UNIQUE (
    bot_installation_id,
    message_thread_id
  )
);

-- Topic settings FKs: added after bot_installation_topics exists (circular reference).
ALTER TABLE bot_installations
  ADD COLUMN IF NOT EXISTS agenda_register_topic_id UUID
    REFERENCES bot_installation_topics(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS agenda_paid_topic_id UUID
    REFERENCES bot_installation_topics(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS bot_installation_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  bot_installation_id UUID NOT NULL REFERENCES bot_installations(id)
    ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id)
    ON DELETE CASCADE,

  telegram_chat_id BIGINT NOT NULL,
  telegram_user_id BIGINT NOT NULL,

  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  message_count INTEGER NOT NULL DEFAULT 1,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT unique_bot_installation_user UNIQUE (
    bot_installation_id,
    user_id
  )
);

CREATE INDEX IF NOT EXISTS idx_users_telegram_id
  ON users(telegram_id);

CREATE INDEX IF NOT EXISTS idx_banks_active_sort
  ON banks(is_active, sort_order, name);

CREATE INDEX IF NOT EXISTS idx_pix_keys_user_id
  ON pix_keys(user_id);

CREATE INDEX IF NOT EXISTS idx_pix_keys_bank_id
  ON pix_keys(bank_id);

CREATE INDEX IF NOT EXISTS idx_pix_keys_user_bank
  ON pix_keys(user_id, bank_id);

CREATE INDEX IF NOT EXISTS idx_agenda_payments_created_by
  ON agenda_payments(created_by_user_id);

CREATE INDEX IF NOT EXISTS idx_agenda_payments_fully_paid
  ON agenda_payments(is_fully_paid);

CREATE INDEX IF NOT EXISTS idx_agenda_payments_due_date
  ON agenda_payments(due_date);

CREATE INDEX IF NOT EXISTS idx_agenda_members_payment
  ON agenda_payment_members(agenda_payment_id);

CREATE INDEX IF NOT EXISTS idx_agenda_members_user
  ON agenda_payment_members(user_id);

CREATE INDEX IF NOT EXISTS idx_agenda_members_user_paid
  ON agenda_payment_members(user_id, is_paid);

CREATE INDEX IF NOT EXISTS idx_bot_installations_chat_id
  ON bot_installations(telegram_chat_id);

CREATE INDEX IF NOT EXISTS idx_bot_installations_chat_type
  ON bot_installations(chat_type);

CREATE INDEX IF NOT EXISTS idx_bot_installations_status
  ON bot_installations(bot_status);

CREATE INDEX IF NOT EXISTS idx_bot_installations_agenda_register_topic
  ON bot_installations(agenda_register_topic_id);

CREATE INDEX IF NOT EXISTS idx_bot_installations_agenda_paid_topic
  ON bot_installations(agenda_paid_topic_id);

CREATE INDEX IF NOT EXISTS idx_bot_installation_topics_installation
  ON bot_installation_topics(bot_installation_id);

CREATE INDEX IF NOT EXISTS idx_bot_installation_topics_thread
  ON bot_installation_topics(message_thread_id);

CREATE INDEX IF NOT EXISTS idx_bot_installation_users_installation
  ON bot_installation_users(bot_installation_id);

CREATE INDEX IF NOT EXISTS idx_bot_installation_users_user
  ON bot_installation_users(user_id);

CREATE INDEX IF NOT EXISTS idx_bot_installation_users_chat_user
  ON bot_installation_users(telegram_chat_id, telegram_user_id);

INSERT INTO banks (name, sort_order)
VALUES
  ('Bradesco', 10),
  ('Itau', 20),
  ('Santander', 30),
  ('Caixa', 40),
  ('Nubank', 50),
  ('Inter', 60),
  ('Banco do Brasil', 70),
  ('Next', 80),
  ('C6 Bank', 90),
  ('Picpay', 100),
  ('Neon', 110),
  ('Mercado Pago', 120),
  ('Pagseguro', 130),
  ('Banco Pan', 140)
ON CONFLICT (name)
DO NOTHING;
