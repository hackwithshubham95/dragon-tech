-- Step 2 Part B: Additive columns for deadline/review tracking, policy content hash, and single active work order per case.
-- Leaves all existing rows, V5 work orders, and complaints intact.

ALTER TABLE "complaints"
  ADD COLUMN IF NOT EXISTS "previous_deadline" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "review_reason" TEXT;

ALTER TABLE "policy_snapshots"
  ADD COLUMN IF NOT EXISTS "content_hash" TEXT;

ALTER TABLE "work_orders"
  ADD COLUMN IF NOT EXISTS "action_key" TEXT,
  ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "superseded_by_id" TEXT,
  ADD COLUMN IF NOT EXISTS "superseded_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "superseded_reason" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "work_orders_action_key_key"
  ON "work_orders"("action_key");
CREATE INDEX IF NOT EXISTS "work_orders_complaint_id_is_active_idx"
  ON "work_orders"("complaint_id", "is_active");
