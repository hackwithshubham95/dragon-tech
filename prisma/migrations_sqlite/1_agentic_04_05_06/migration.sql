-- JanSahayak AI - Agentic 04 (Duplicate Intelligence), 05 (Predictive SLA), 06 (Autonomous Execution) Migration

CREATE INDEX IF NOT EXISTS "complaints_department_id_status_created_at_idx" ON "complaints"("department_id", "status", "created_at");
CREATE INDEX IF NOT EXISTS "complaints_root_incident_id_idx" ON "complaints"("root_incident_id");
CREATE INDEX IF NOT EXISTS "complaints_sla_deadline_idx" ON "complaints"("sla_deadline");
CREATE INDEX IF NOT EXISTS "root_incidents_department_id_status_idx" ON "root_incidents"("department_id", "status");

-- 1. Agent 06 persistent execution log
CREATE TABLE IF NOT EXISTS "agent_tool_execution_logs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tool_name" TEXT NOT NULL,
    "action_type" TEXT NOT NULL DEFAULT 'AUTONOMOUS',
    "complaint_id" TEXT,
    "complaint_token" TEXT,
    "root_incident_id" TEXT,
    "actor_id" TEXT,
    "actor_role" TEXT,
    "status" TEXT NOT NULL,
    "idempotency_key" TEXT UNIQUE,
    "input_payload" TEXT,
    "output_payload" TEXT,
    "error_message" TEXT,
    "execution_time_ms" INTEGER NOT NULL DEFAULT 0,
    "is_simulated" BOOLEAN NOT NULL DEFAULT true,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "agent_tool_execution_logs_tool_name_created_at_idx" ON "agent_tool_execution_logs"("tool_name", "created_at");
CREATE INDEX IF NOT EXISTS "agent_tool_execution_logs_complaint_id_idx" ON "agent_tool_execution_logs"("complaint_id");
CREATE INDEX IF NOT EXISTS "agent_tool_execution_logs_status_idx" ON "agent_tool_execution_logs"("status");

-- 2. Agent 05 persistent proactive SLA risk alerts
CREATE TABLE IF NOT EXISTS "sla_risk_alerts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "complaint_id" TEXT NOT NULL,
    "complaint_token" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    "risk_level" TEXT NOT NULL,
    "risk_score" REAL NOT NULL,
    "progress_pct" REAL NOT NULL,
    "predicted_breach" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT NOT NULL,
    "recommended_action" TEXT NOT NULL,
    "alert_key" TEXT NOT NULL UNIQUE,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "acknowledged_by_id" TEXT,
    "acknowledged_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sla_risk_alerts_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "sla_risk_alerts_department_id_status_idx" ON "sla_risk_alerts"("department_id", "status");
CREATE INDEX IF NOT EXISTS "sla_risk_alerts_risk_level_created_at_idx" ON "sla_risk_alerts"("risk_level", "created_at");

-- 3. Agent 05 monitoring runs
CREATE TABLE IF NOT EXISTS "monitoring_runs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "trigger_type" TEXT NOT NULL DEFAULT 'MANUAL',
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "scanned_count" INTEGER NOT NULL DEFAULT 0,
    "high_risk_count" INTEGER NOT NULL DEFAULT 0,
    "predicted_breach_count" INTEGER NOT NULL DEFAULT 0,
    "breached_count" INTEGER NOT NULL DEFAULT 0,
    "alerts_created" INTEGER NOT NULL DEFAULT 0,
    "recurring_patterns_found" INTEGER NOT NULL DEFAULT 0,
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "started_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" DATETIME
);

CREATE INDEX IF NOT EXISTS "monitoring_runs_started_at_idx" ON "monitoring_runs"("started_at");

-- 4. Agent 04 duplicate candidate reviews
CREATE TABLE IF NOT EXISTS "duplicate_candidate_reviews" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "source_complaint_id" TEXT NOT NULL,
    "candidate_complaint_id" TEXT NOT NULL,
    "root_incident_id" TEXT,
    "similarity_score" REAL NOT NULL,
    "confidence_band" TEXT NOT NULL,
    "factor_breakdown_json" TEXT,
    "explanation" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
    "reviewed_by_id" TEXT,
    "review_notes" TEXT,
    "reviewed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "duplicate_candidate_reviews_source_complaint_id_fkey" FOREIGN KEY ("source_complaint_id") REFERENCES "complaints" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "duplicate_candidate_reviews_candidate_complaint_id_fkey" FOREIGN KEY ("candidate_complaint_id") REFERENCES "complaints" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "duplicate_candidate_reviews_source_complaint_id_candidate_complaint_id_key" ON "duplicate_candidate_reviews"("source_complaint_id", "candidate_complaint_id");
CREATE INDEX IF NOT EXISTS "duplicate_candidate_reviews_status_created_at_idx" ON "duplicate_candidate_reviews"("status", "created_at");
