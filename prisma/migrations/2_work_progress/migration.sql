-- Additive migration for 8-Stage Work Progress Tracking
CREATE TABLE IF NOT EXISTS "complaint_work_cycles" (
  "id" TEXT NOT NULL,
  "complaint_id" TEXT NOT NULL,
  "cycle_number" INTEGER NOT NULL DEFAULT 1,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closed_at" TIMESTAMP(3),
  "reopen_reason" TEXT,
  "reopened_by" TEXT,
  CONSTRAINT "complaint_work_cycles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "complaint_work_cycles_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "complaint_work_cycles_complaint_id_cycle_number_key" ON "complaint_work_cycles"("complaint_id", "cycle_number");
CREATE INDEX IF NOT EXISTS "complaint_work_cycles_complaint_id_is_active_idx" ON "complaint_work_cycles"("complaint_id", "is_active");

CREATE TABLE IF NOT EXISTS "complaint_stage_states" (
  "id" TEXT NOT NULL,
  "complaint_id" TEXT NOT NULL,
  "cycle_number" INTEGER NOT NULL DEFAULT 1,
  "stage_number" INTEGER NOT NULL,
  "stage_key" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "responsible_officer_id" TEXT,
  "responsible_name" TEXT,
  "started_at" TIMESTAMP(3),
  "completed_at" TIMESTAMP(3),
  "remarks" TEXT,
  "approval_amount" DOUBLE PRECISION,
  "approval_reference" TEXT,
  "approver_id" TEXT,
  "approver_name" TEXT,
  "approval_decision" TEXT,
  "not_required_reason" TEXT,
  "is_historical_untracked" BOOLEAN NOT NULL DEFAULT false,
  "version" INTEGER NOT NULL DEFAULT 1,
  "updated_by_id" TEXT,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "complaint_stage_states_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "complaint_stage_states_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "complaint_stage_states_complaint_id_cycle_number_stage_number_key" ON "complaint_stage_states"("complaint_id", "cycle_number", "stage_number");
CREATE INDEX IF NOT EXISTS "complaint_stage_states_complaint_id_cycle_number_idx" ON "complaint_stage_states"("complaint_id", "cycle_number");

CREATE TABLE IF NOT EXISTS "complaint_stage_history" (
  "id" TEXT NOT NULL,
  "complaint_id" TEXT NOT NULL,
  "cycle_number" INTEGER NOT NULL DEFAULT 1,
  "stage_number" INTEGER NOT NULL,
  "from_status" TEXT,
  "to_status" TEXT NOT NULL,
  "actor_id" TEXT,
  "actor_name" TEXT,
  "actor_role" TEXT,
  "remark" TEXT,
  "reason" TEXT,
  "is_internal" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "complaint_stage_history_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "complaint_stage_history_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "complaint_stage_history_complaint_id_cycle_number_stage_number_created_at_idx" ON "complaint_stage_history"("complaint_id", "cycle_number", "stage_number", "created_at");
