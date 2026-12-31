-- Additive migration for per-account-email real-time chatbot history sync
CREATE TABLE IF NOT EXISTS "chat_conversations" (
  "id" TEXT NOT NULL,
  "account_email" TEXT NOT NULL,
  "user_id" TEXT,
  "messages_json" TEXT NOT NULL,
  "session_created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "chat_conversations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "chat_conversations_account_email_key" ON "chat_conversations"("account_email");
CREATE INDEX IF NOT EXISTS "chat_conversations_user_id_idx" ON "chat_conversations"("user_id");
CREATE INDEX IF NOT EXISTS "chat_conversations_updated_at_idx" ON "chat_conversations"("updated_at");
