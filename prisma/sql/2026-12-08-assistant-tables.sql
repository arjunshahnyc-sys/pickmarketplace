-- Shopping assistant tables (lib/assistant/counters.ts).
--
-- Run once against the production database BEFORE setting
-- ASSISTANT_ENABLED=1. It only adds two new tables; it reads and changes
-- nothing that exists. Safe to run twice. Until it has run, the assistant
-- answers "not available" (its counters fail closed) and the rest of the
-- site is unaffected.
--
-- The same shapes are declared in prisma/schema.prisma (AssistantCounter,
-- AssistantCache), so `prisma db push` would create them as well.

CREATE TABLE IF NOT EXISTS "AssistantCounter" (
  "key"       TEXT         NOT NULL,
  "bucket"    TEXT         NOT NULL,
  "count"     INTEGER      NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssistantCounter_pkey" PRIMARY KEY ("key", "bucket")
);
CREATE INDEX IF NOT EXISTS "AssistantCounter_updatedAt_idx" ON "AssistantCounter" ("updatedAt");

CREATE TABLE IF NOT EXISTS "AssistantCache" (
  "key"       TEXT         NOT NULL,
  "value"     JSONB        NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssistantCache_pkey" PRIMARY KEY ("key")
);
CREATE INDEX IF NOT EXISTS "AssistantCache_expiresAt_idx" ON "AssistantCache" ("expiresAt");
