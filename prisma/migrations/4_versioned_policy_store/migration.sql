-- Step 2 Part A: Immutable per-version policy storage (additive only, zero data deleted)
-- Keeps existing department_directory, grievance_category_master, and mock_grievance_history FKs intact.

ALTER TABLE "department_directory"
  ADD COLUMN IF NOT EXISTS "is_active_in_version" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "grievance_category_master"
  ADD COLUMN IF NOT EXISTS "is_active_in_version" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS "policy_department_versions" (
  "id" TEXT NOT NULL,
  "policy_version" TEXT NOT NULL,
  "department_id" TEXT NOT NULL,
  "department_name" TEXT NOT NULL,
  "service_scope" TEXT,
  "jurisdiction_type" TEXT,
  "jurisdiction_mapping" TEXT,
  "contact_email_demo" TEXT,
  "contact_channel" TEXT,
  "mock_webhook_id" TEXT,
  "is_real_contact" BOOLEAN NOT NULL DEFAULT false,
  "notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "policy_department_versions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "policy_department_versions_policy_version_department_id_key"
  ON "policy_department_versions"("policy_version", "department_id");
CREATE INDEX IF NOT EXISTS "policy_department_versions_policy_version_idx"
  ON "policy_department_versions"("policy_version");

CREATE TABLE IF NOT EXISTS "policy_category_versions" (
  "id" TEXT NOT NULL,
  "policy_version" TEXT NOT NULL,
  "category_id" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "subcategory" TEXT NOT NULL,
  "responsible_department_id" TEXT NOT NULL,
  "responsible_department" TEXT NOT NULL,
  "default_assignee" TEXT,
  "sla_days" INTEGER NOT NULL,
  "sensitive" BOOLEAN NOT NULL DEFAULT false,
  "identity_hiding" BOOLEAN NOT NULL DEFAULT false,
  "default_priority" TEXT NOT NULL DEFAULT 'MEDIUM',
  "auto_resolution_allowed" BOOLEAN NOT NULL DEFAULT false,
  "policy_note" TEXT,
  "required_fields" TEXT,
  "evidence_mode" TEXT,
  "escalation_hours" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "policy_category_versions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "policy_category_versions_policy_version_category_id_key"
  ON "policy_category_versions"("policy_version", "category_id");
CREATE INDEX IF NOT EXISTS "policy_category_versions_policy_version_idx"
  ON "policy_category_versions"("policy_version");

CREATE TABLE IF NOT EXISTS "policy_field_versions" (
  "id" TEXT NOT NULL,
  "policy_version" TEXT NOT NULL,
  "field_id" TEXT NOT NULL,
  "prompt" TEXT NOT NULL,
  "field_type" TEXT NOT NULL,
  "constraint" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "policy_field_versions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "policy_field_versions_policy_version_field_id_key"
  ON "policy_field_versions"("policy_version", "field_id");
CREATE INDEX IF NOT EXISTS "policy_field_versions_policy_version_idx"
  ON "policy_field_versions"("policy_version");

CREATE TABLE IF NOT EXISTS "policy_local_rule_versions" (
  "id" TEXT NOT NULL,
  "policy_version" TEXT NOT NULL,
  "category_id" TEXT NOT NULL,
  "taluka" TEXT NOT NULL,
  "department_id" TEXT NOT NULL,
  "sla_days" INTEGER NOT NULL,
  "require_review" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "policy_local_rule_versions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "policy_local_rule_versions_policy_version_category_id_taluka_key"
  ON "policy_local_rule_versions"("policy_version", "category_id", "taluka");
CREATE INDEX IF NOT EXISTS "policy_local_rule_versions_policy_version_idx"
  ON "policy_local_rule_versions"("policy_version");
CREATE INDEX IF NOT EXISTS "policy_local_rule_versions_policy_version_taluka_idx"
  ON "policy_local_rule_versions"("policy_version", "taluka");
