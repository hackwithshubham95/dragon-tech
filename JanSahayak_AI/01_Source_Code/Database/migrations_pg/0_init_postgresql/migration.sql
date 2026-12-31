-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "role" TEXT NOT NULL DEFAULT 'CITIZEN',
    "password_hash" TEXT,
    "department_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "departments" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "contact_email" TEXT NOT NULL,
    "officer_name" TEXT,
    "officer_email" TEXT,
    "verified_at" TIMESTAMP(3),
    "verification_token_hash" TEXT,
    "token_expires_at" TIMESTAMP(3),
    "updated_by" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "department_zones" (
    "id" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "zone_code" TEXT NOT NULL,
    "boundary_geojson" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "department_zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "officers" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    "designation" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "badge_no" TEXT NOT NULL,
    "configured_email" TEXT,
    "verified_at" TIMESTAMP(3),
    "verification_token_hash" TEXT,
    "token_expires_at" TIMESTAMP(3),
    "updated_by" TEXT,
    "is_available" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "officers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "complaint_categories" (
    "id" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "default_priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "default_sla_hours" INTEGER NOT NULL DEFAULT 48,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "complaint_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sla_rules" (
    "id" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    "category_id" TEXT,
    "priority" TEXT NOT NULL,
    "resolution_time_hours" INTEGER NOT NULL,
    "escalation_time_hours" INTEGER NOT NULL,
    "reminder_interval_hours" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sla_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_rules" (
    "id" TEXT NOT NULL,
    "rule_name" TEXT NOT NULL,
    "department_id" TEXT,
    "condition_expression" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "policy_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "complaints" (
    "id" TEXT NOT NULL,
    "complaint_id" TEXT NOT NULL,
    "citizen_id" TEXT NOT NULL,
    "original_text" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'mr',
    "category" TEXT NOT NULL,
    "subcategory" TEXT,
    "description" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "urgency" TEXT NOT NULL DEFAULT 'MEDIUM',
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "department_id" TEXT NOT NULL,
    "zone_id" TEXT,
    "assigned_officer_id" TEXT,
    "sensitive_flag" BOOLEAN NOT NULL DEFAULT false,
    "identity_protection_flag" BOOLEAN NOT NULL DEFAULT false,
    "needs_officer" BOOLEAN NOT NULL DEFAULT false,
    "content_fingerprint" TEXT,
    "legacy_upvote_offset" INTEGER NOT NULL DEFAULT 0,
    "confidence_score" DOUBLE PRECISION,
    "reopen_count" INTEGER NOT NULL DEFAULT 0,
    "affected_population" TEXT,
    "ai_extracted_json" TEXT,
    "auto_resolve_verdict_json" TEXT,
    "sla_deadline" TIMESTAMP(3) NOT NULL,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "root_incident_id" TEXT,

    CONSTRAINT "complaints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "complaint_events" (
    "id" TEXT NOT NULL,
    "complaint_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "actor_id" TEXT,
    "actor_role" TEXT,
    "payload_json" TEXT,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "complaint_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "complaint_assignments" (
    "id" TEXT NOT NULL,
    "complaint_id" TEXT NOT NULL,
    "assigned_to_user_id" TEXT NOT NULL,
    "assigned_by_user_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "complaint_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "complaint_evidence" (
    "id" TEXT NOT NULL,
    "complaint_id" TEXT NOT NULL,
    "file_url" TEXT NOT NULL,
    "file_type" TEXT NOT NULL,
    "caption" TEXT,
    "uploaded_by_id" TEXT,
    "is_internal" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "complaint_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "complaint_status_history" (
    "id" TEXT NOT NULL,
    "complaint_id" TEXT NOT NULL,
    "from_status" TEXT NOT NULL,
    "to_status" TEXT NOT NULL,
    "changed_by_id" TEXT,
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "complaint_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "complaint_relations" (
    "id" TEXT NOT NULL,
    "parent_complaint_id" TEXT NOT NULL,
    "related_complaint_id" TEXT NOT NULL,
    "relation_type" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "complaint_relations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "root_incidents" (
    "id" TEXT NOT NULL,
    "incident_code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    "zone_id" TEXT,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "root_incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_reports" (
    "id" TEXT NOT NULL,
    "complaint_id" TEXT NOT NULL,
    "inspector_id" TEXT NOT NULL,
    "inspection_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "findings" TEXT NOT NULL,
    "estimated_cost" DOUBLE PRECISION,
    "recommended_action" TEXT NOT NULL,
    "location_verified" BOOLEAN NOT NULL DEFAULT true,
    "problem_confirmed" BOOLEAN NOT NULL DEFAULT true,
    "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
    "required_work" TEXT,
    "materials_required" TEXT,
    "notes" TEXT,
    "is_verified" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inspection_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_orders" (
    "id" TEXT NOT NULL,
    "complaint_id" TEXT NOT NULL,
    "order_code" TEXT NOT NULL,
    "contractor_or_crew" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "scheduled_start" TIMESTAMP(3),
    "scheduled_end" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resolution_reports" (
    "id" TEXT NOT NULL,
    "complaint_id" TEXT NOT NULL,
    "resolved_by_id" TEXT NOT NULL,
    "actions_taken" TEXT NOT NULL,
    "materials_used" TEXT,
    "completion_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "citizen_signoff" BOOLEAN NOT NULL DEFAULT false,
    "verification_notes" TEXT,
    "is_verified" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "resolution_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approvals" (
    "id" TEXT NOT NULL,
    "complaint_id" TEXT NOT NULL,
    "approver_id" TEXT NOT NULL,
    "approval_type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "comments" TEXT,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "human_reviews" (
    "id" TEXT NOT NULL,
    "complaint_id" TEXT NOT NULL,
    "reviewer_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "review_reason" TEXT NOT NULL,
    "findings" TEXT,
    "recommendation" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "human_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "complaint_id" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'IN_APP',
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "delivery_status" TEXT NOT NULL DEFAULT 'DELIVERED',
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "actor_type" TEXT,
    "agent_name" TEXT,
    "model_name" TEXT,
    "confidence" DOUBLE PRECISION,
    "reasoning" TEXT,
    "complaint_id" TEXT,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "ip_address" TEXT,
    "old_values" TEXT,
    "new_values" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "model_versions" (
    "id" TEXT NOT NULL,
    "model_name" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "accuracy_benchmark" DOUBLE PRECISION,
    "deployed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "model_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_versions" (
    "id" TEXT NOT NULL,
    "policy_name" TEXT NOT NULL,
    "version_number" TEXT NOT NULL,
    "rules_content" TEXT NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effective_to" TIMESTAMP(3),
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "department_directory" (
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
    "data_origin" TEXT NOT NULL DEFAULT 'SYNTHETIC_DEMO',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "department_directory_pkey" PRIMARY KEY ("department_id")
);

-- CreateTable
CREATE TABLE "grievance_category_master" (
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
    "data_origin" TEXT NOT NULL DEFAULT 'SYNTHETIC_DEMO',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "grievance_category_master_pkey" PRIMARY KEY ("category_id")
);

-- CreateTable
CREATE TABLE "mock_grievance_history" (
    "grievance_id" TEXT NOT NULL,
    "complaint_text" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "subcategory" TEXT,
    "department_id" TEXT NOT NULL,
    "broad_location_taluka" TEXT,
    "broad_location_locality" TEXT,
    "submission_date" TIMESTAMP(3),
    "resolution_date" TIMESTAMP(3),
    "status" TEXT NOT NULL,
    "resolution_text" TEXT,
    "citizen_feedback" TEXT,
    "priority" TEXT,
    "sla_days" INTEGER,
    "sensitive" BOOLEAN NOT NULL DEFAULT false,
    "identity_hiding" BOOLEAN NOT NULL DEFAULT false,
    "resolution_actor" TEXT,
    "ai_auto_closed" BOOLEAN NOT NULL DEFAULT false,
    "data_origin" TEXT NOT NULL DEFAULT 'SYNTHETIC_DEMO',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mock_grievance_history_pkey" PRIMARY KEY ("grievance_id")
);

-- CreateTable
CREATE TABLE "agent_tool_execution_logs" (
    "id" TEXT NOT NULL,
    "tool_name" TEXT NOT NULL,
    "action_type" TEXT NOT NULL DEFAULT 'AUTONOMOUS',
    "complaint_id" TEXT,
    "complaint_token" TEXT,
    "root_incident_id" TEXT,
    "actor_id" TEXT,
    "actor_role" TEXT,
    "status" TEXT NOT NULL,
    "idempotency_key" TEXT,
    "input_payload" TEXT,
    "output_payload" TEXT,
    "error_message" TEXT,
    "execution_time_ms" INTEGER NOT NULL DEFAULT 0,
    "is_simulated" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_tool_execution_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sla_risk_alerts" (
    "id" TEXT NOT NULL,
    "complaint_id" TEXT NOT NULL,
    "complaint_token" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    "risk_level" TEXT NOT NULL,
    "risk_score" DOUBLE PRECISION NOT NULL,
    "progress_pct" DOUBLE PRECISION NOT NULL,
    "predicted_breach" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT NOT NULL,
    "recommended_action" TEXT NOT NULL,
    "alert_key" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "acknowledged_by_id" TEXT,
    "acknowledged_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sla_risk_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "monitoring_runs" (
    "id" TEXT NOT NULL,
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
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "monitoring_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "duplicate_candidate_reviews" (
    "id" TEXT NOT NULL,
    "source_complaint_id" TEXT NOT NULL,
    "candidate_complaint_id" TEXT NOT NULL,
    "root_incident_id" TEXT,
    "similarity_score" DOUBLE PRECISION NOT NULL,
    "confidence_band" TEXT NOT NULL,
    "factor_breakdown_json" TEXT,
    "explanation" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
    "reviewed_by_id" TEXT,
    "review_notes" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "duplicate_candidate_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "text_embeddings" (
    "id" TEXT NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "model_name" TEXT NOT NULL,
    "dimensions" INTEGER NOT NULL,
    "vector_json" TEXT NOT NULL,
    "masked_text" TEXT NOT NULL,
    "text_hash" TEXT NOT NULL,
    "category_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "text_embeddings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_notification_logs" (
    "id" TEXT NOT NULL,
    "complaint_id" TEXT,
    "complaint_token" TEXT,
    "recipient_user_id" TEXT,
    "recipient_email" TEXT NOT NULL,
    "cc" TEXT,
    "recipient_role" TEXT,
    "notification_type" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "html_preview" TEXT,
    "provider" TEXT NOT NULL,
    "provider_message_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "idempotency_key" TEXT NOT NULL,
    "attempt_count" INTEGER NOT NULL DEFAULT 1,
    "error_message" TEXT,
    "sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_notification_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sla_escalation_tiers" (
    "id" SERIAL NOT NULL,
    "tier" INTEGER NOT NULL,
    "threshold_pct" INTEGER NOT NULL,
    "action_label" TEXT NOT NULL,
    "notify_role" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sla_escalation_tiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" SERIAL NOT NULL,
    "name_en" TEXT NOT NULL,
    "name_mr" TEXT NOT NULL,
    "holiday_date" TEXT NOT NULL,
    "pauses_sla" BOOLEAN NOT NULL DEFAULT true,
    "kind" TEXT NOT NULL DEFAULT 'public',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_governance_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "confidence_threshold" DOUBLE PRECISION NOT NULL DEFAULT 0.85,
    "auto_close_enabled" BOOLEAN NOT NULL DEFAULT false,
    "auto_triage_enabled" BOOLEAN NOT NULL DEFAULT true,
    "rag_citations_required" BOOLEAN NOT NULL DEFAULT true,
    "fallback_role" TEXT NOT NULL DEFAULT 'desk_operator',
    "updated_by" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_governance_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rag_documents" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "doc_type" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "pages" INTEGER NOT NULL DEFAULT 1,
    "chunks" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'uploaded',
    "file_url" TEXT,
    "uploaded_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "indexed_at" TIMESTAMP(3),

    CONSTRAINT "rag_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_keywords" (
    "id" SERIAL NOT NULL,
    "keyword" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "blocks_auto_close" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_keywords_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_beats" (
    "id" SERIAL NOT NULL,
    "staff_id" TEXT NOT NULL,
    "staff_name" TEXT NOT NULL,
    "ward_id" TEXT NOT NULL,
    "beat_note" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_beats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_handovers" (
    "id" SERIAL NOT NULL,
    "staff_id" TEXT NOT NULL,
    "staff_name" TEXT NOT NULL,
    "delegate_id" TEXT NOT NULL,
    "delegate_name" TEXT NOT NULL,
    "from_date" TEXT NOT NULL,
    "to_date" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "pending_count" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_handovers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vendor_quotes" (
    "id" SERIAL NOT NULL,
    "grievance_id" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "gst_pct" DOUBLE PRECISION NOT NULL DEFAULT 18,
    "validity_days" INTEGER NOT NULL DEFAULT 30,
    "remarks" TEXT NOT NULL,
    "shortlisted" BOOLEAN NOT NULL DEFAULT false,
    "legacy_key" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendor_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenditure_records" (
    "id" SERIAL NOT NULL,
    "grievance_id" TEXT NOT NULL,
    "approved_amount" DOUBLE PRECISION NOT NULL,
    "actual_amount" DOUBLE PRECISION NOT NULL,
    "bill_no" TEXT NOT NULL DEFAULT '',
    "vendor" TEXT NOT NULL,
    "paid_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacy_key" TEXT,

    CONSTRAINT "expenditure_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "citizen_feedbacks" (
    "id" SERIAL NOT NULL,
    "grievance_id" TEXT NOT NULL,
    "complaint_id" TEXT,
    "citizen_user_id" TEXT,
    "citizen_name" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT NOT NULL,
    "reopened" BOOLEAN NOT NULL DEFAULT false,
    "legacy_key" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "citizen_feedbacks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal_announcements" (
    "id" SERIAL NOT NULL,
    "title_en" TEXT NOT NULL,
    "title_mr" TEXT NOT NULL,
    "title_hi" TEXT NOT NULL,
    "body_en" TEXT NOT NULL,
    "body_mr" TEXT NOT NULL,
    "body_hi" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "ward_id" TEXT,
    "legacy_key" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "complaint_upvotes" (
    "id" TEXT NOT NULL,
    "complaint_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "complaint_upvotes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "roles_name_key" ON "roles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "user_roles_user_id_role_id_key" ON "user_roles"("user_id", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "departments_code_key" ON "departments"("code");

-- CreateIndex
CREATE UNIQUE INDEX "officers_user_id_key" ON "officers"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "officers_employee_id_key" ON "officers"("employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "complaint_categories_slug_key" ON "complaint_categories"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "complaints_complaint_id_key" ON "complaints"("complaint_id");

-- CreateIndex
CREATE UNIQUE INDEX "complaints_content_fingerprint_key" ON "complaints"("content_fingerprint");

-- CreateIndex
CREATE INDEX "complaints_department_id_status_created_at_idx" ON "complaints"("department_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "complaints_root_incident_id_idx" ON "complaints"("root_incident_id");

-- CreateIndex
CREATE INDEX "complaints_sla_deadline_idx" ON "complaints"("sla_deadline");

-- CreateIndex
CREATE UNIQUE INDEX "root_incidents_incident_code_key" ON "root_incidents"("incident_code");

-- CreateIndex
CREATE INDEX "root_incidents_department_id_status_idx" ON "root_incidents"("department_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "work_orders_order_code_key" ON "work_orders"("order_code");

-- CreateIndex
CREATE INDEX "audit_logs_actor_type_created_at_idx" ON "audit_logs"("actor_type", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_complaint_id_created_at_idx" ON "audit_logs"("complaint_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "agent_tool_execution_logs_idempotency_key_key" ON "agent_tool_execution_logs"("idempotency_key");

-- CreateIndex
CREATE INDEX "agent_tool_execution_logs_tool_name_created_at_idx" ON "agent_tool_execution_logs"("tool_name", "created_at");

-- CreateIndex
CREATE INDEX "agent_tool_execution_logs_complaint_id_idx" ON "agent_tool_execution_logs"("complaint_id");

-- CreateIndex
CREATE INDEX "agent_tool_execution_logs_status_idx" ON "agent_tool_execution_logs"("status");

-- CreateIndex
CREATE UNIQUE INDEX "sla_risk_alerts_alert_key_key" ON "sla_risk_alerts"("alert_key");

-- CreateIndex
CREATE INDEX "sla_risk_alerts_department_id_status_idx" ON "sla_risk_alerts"("department_id", "status");

-- CreateIndex
CREATE INDEX "sla_risk_alerts_risk_level_created_at_idx" ON "sla_risk_alerts"("risk_level", "created_at");

-- CreateIndex
CREATE INDEX "monitoring_runs_started_at_idx" ON "monitoring_runs"("started_at");

-- CreateIndex
CREATE INDEX "duplicate_candidate_reviews_status_created_at_idx" ON "duplicate_candidate_reviews"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "duplicate_candidate_reviews_source_complaint_id_candidate_c_key" ON "duplicate_candidate_reviews"("source_complaint_id", "candidate_complaint_id");

-- CreateIndex
CREATE INDEX "text_embeddings_source_type_model_name_idx" ON "text_embeddings"("source_type", "model_name");

-- CreateIndex
CREATE UNIQUE INDEX "text_embeddings_source_type_source_id_model_name_key" ON "text_embeddings"("source_type", "source_id", "model_name");

-- CreateIndex
CREATE UNIQUE INDEX "email_notification_logs_idempotency_key_key" ON "email_notification_logs"("idempotency_key");

-- CreateIndex
CREATE INDEX "email_notification_logs_status_created_at_idx" ON "email_notification_logs"("status", "created_at");

-- CreateIndex
CREATE INDEX "email_notification_logs_complaint_id_created_at_idx" ON "email_notification_logs"("complaint_id", "created_at");

-- CreateIndex
CREATE INDEX "email_notification_logs_recipient_user_id_created_at_idx" ON "email_notification_logs"("recipient_user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "sla_escalation_tiers_tier_key" ON "sla_escalation_tiers"("tier");

-- CreateIndex
CREATE UNIQUE INDEX "holidays_holiday_date_name_en_key" ON "holidays"("holiday_date", "name_en");

-- CreateIndex
CREATE UNIQUE INDEX "rag_documents_title_version_key" ON "rag_documents"("title", "version");

-- CreateIndex
CREATE UNIQUE INDEX "policy_keywords_keyword_key" ON "policy_keywords"("keyword");

-- CreateIndex
CREATE UNIQUE INDEX "staff_beats_staff_id_ward_id_key" ON "staff_beats"("staff_id", "ward_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_handovers_staff_id_delegate_id_from_date_to_date_key" ON "staff_handovers"("staff_id", "delegate_id", "from_date", "to_date");

-- CreateIndex
CREATE UNIQUE INDEX "vendor_quotes_legacy_key_key" ON "vendor_quotes"("legacy_key");

-- CreateIndex
CREATE INDEX "vendor_quotes_grievance_id_idx" ON "vendor_quotes"("grievance_id");

-- CreateIndex
CREATE UNIQUE INDEX "expenditure_records_legacy_key_key" ON "expenditure_records"("legacy_key");

-- CreateIndex
CREATE INDEX "expenditure_records_grievance_id_idx" ON "expenditure_records"("grievance_id");

-- CreateIndex
CREATE UNIQUE INDEX "citizen_feedbacks_legacy_key_key" ON "citizen_feedbacks"("legacy_key");

-- CreateIndex
CREATE INDEX "citizen_feedbacks_grievance_id_created_at_idx" ON "citizen_feedbacks"("grievance_id", "created_at");

-- CreateIndex
CREATE INDEX "citizen_feedbacks_complaint_id_idx" ON "citizen_feedbacks"("complaint_id");

-- CreateIndex
CREATE UNIQUE INDEX "portal_announcements_legacy_key_key" ON "portal_announcements"("legacy_key");

-- CreateIndex
CREATE INDEX "complaint_upvotes_complaint_id_idx" ON "complaint_upvotes"("complaint_id");

-- CreateIndex
CREATE UNIQUE INDEX "complaint_upvotes_complaint_id_user_id_key" ON "complaint_upvotes"("complaint_id", "user_id");

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "department_zones" ADD CONSTRAINT "department_zones_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "officers" ADD CONSTRAINT "officers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "officers" ADD CONSTRAINT "officers_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaint_categories" ADD CONSTRAINT "complaint_categories_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sla_rules" ADD CONSTRAINT "sla_rules_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sla_rules" ADD CONSTRAINT "sla_rules_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "complaint_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_rules" ADD CONSTRAINT "policy_rules_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_citizen_id_fkey" FOREIGN KEY ("citizen_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "department_zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_assigned_officer_id_fkey" FOREIGN KEY ("assigned_officer_id") REFERENCES "officers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_root_incident_id_fkey" FOREIGN KEY ("root_incident_id") REFERENCES "root_incidents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaint_events" ADD CONSTRAINT "complaint_events_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaint_assignments" ADD CONSTRAINT "complaint_assignments_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaint_assignments" ADD CONSTRAINT "complaint_assignments_assigned_to_user_id_fkey" FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaint_assignments" ADD CONSTRAINT "complaint_assignments_assigned_by_user_id_fkey" FOREIGN KEY ("assigned_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaint_evidence" ADD CONSTRAINT "complaint_evidence_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaint_status_history" ADD CONSTRAINT "complaint_status_history_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaint_status_history" ADD CONSTRAINT "complaint_status_history_changed_by_id_fkey" FOREIGN KEY ("changed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaint_relations" ADD CONSTRAINT "complaint_relations_parent_complaint_id_fkey" FOREIGN KEY ("parent_complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaint_relations" ADD CONSTRAINT "complaint_relations_related_complaint_id_fkey" FOREIGN KEY ("related_complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "root_incidents" ADD CONSTRAINT "root_incidents_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "root_incidents" ADD CONSTRAINT "root_incidents_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "department_zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_reports" ADD CONSTRAINT "inspection_reports_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_reports" ADD CONSTRAINT "inspection_reports_inspector_id_fkey" FOREIGN KEY ("inspector_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resolution_reports" ADD CONSTRAINT "resolution_reports_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resolution_reports" ADD CONSTRAINT "resolution_reports_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_approver_id_fkey" FOREIGN KEY ("approver_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "human_reviews" ADD CONSTRAINT "human_reviews_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "human_reviews" ADD CONSTRAINT "human_reviews_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grievance_category_master" ADD CONSTRAINT "grievance_category_master_responsible_department_id_fkey" FOREIGN KEY ("responsible_department_id") REFERENCES "department_directory"("department_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mock_grievance_history" ADD CONSTRAINT "mock_grievance_history_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "grievance_category_master"("category_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mock_grievance_history" ADD CONSTRAINT "mock_grievance_history_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "department_directory"("department_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sla_risk_alerts" ADD CONSTRAINT "sla_risk_alerts_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duplicate_candidate_reviews" ADD CONSTRAINT "duplicate_candidate_reviews_source_complaint_id_fkey" FOREIGN KEY ("source_complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duplicate_candidate_reviews" ADD CONSTRAINT "duplicate_candidate_reviews_candidate_complaint_id_fkey" FOREIGN KEY ("candidate_complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_notification_logs" ADD CONSTRAINT "email_notification_logs_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_notification_logs" ADD CONSTRAINT "email_notification_logs_recipient_user_id_fkey" FOREIGN KEY ("recipient_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "citizen_feedbacks" ADD CONSTRAINT "citizen_feedbacks_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaint_upvotes" ADD CONSTRAINT "complaint_upvotes_complaint_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaint_upvotes" ADD CONSTRAINT "complaint_upvotes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

