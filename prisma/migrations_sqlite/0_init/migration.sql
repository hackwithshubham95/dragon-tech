-- JanSahayak AI - Initial Database Migration Schema (PostgreSQL & SQLite compatible)
-- Covers all 25 tables for Maharashtra Municipal Grievance Redressal

-- 1. users
CREATE TABLE IF NOT EXISTS "users" (
    "id" TEXT PRIMARY KEY,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL UNIQUE,
    "phone" TEXT,
    "role" TEXT NOT NULL DEFAULT 'CITIZEN',
    "password_hash" TEXT,
    "department_id" TEXT,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. roles
CREATE TABLE IF NOT EXISTS "roles" (
    "id" TEXT PRIMARY KEY,
    "name" TEXT NOT NULL UNIQUE,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 3. user_roles
CREATE TABLE IF NOT EXISTS "user_roles" (
    "id" TEXT PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "role_id" TEXT NOT NULL,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
    FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE
);

-- 4. departments
CREATE TABLE IF NOT EXISTS "departments" (
    "id" TEXT PRIMARY KEY,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL UNIQUE,
    "description" TEXT NOT NULL,
    "contact_email" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 5. department_zones
CREATE TABLE IF NOT EXISTS "department_zones" (
    "id" TEXT PRIMARY KEY,
    "department_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "zone_code" TEXT NOT NULL,
    "boundary_geojson" TEXT,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE
);

-- 6. officers
CREATE TABLE IF NOT EXISTS "officers" (
    "id" TEXT PRIMARY KEY,
    "user_id" TEXT NOT NULL UNIQUE,
    "department_id" TEXT NOT NULL,
    "designation" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL UNIQUE,
    "phone" TEXT NOT NULL,
    "badge_no" TEXT NOT NULL,
    "is_available" BOOLEAN NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
    FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE
);

-- 7. complaint_categories
CREATE TABLE IF NOT EXISTS "complaint_categories" (
    "id" TEXT PRIMARY KEY,
    "department_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL UNIQUE,
    "description" TEXT NOT NULL,
    "default_priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "default_sla_hours" INTEGER NOT NULL DEFAULT 48,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE
);

-- 8. sla_rules
CREATE TABLE IF NOT EXISTS "sla_rules" (
    "id" TEXT PRIMARY KEY,
    "department_id" TEXT NOT NULL,
    "category_id" TEXT,
    "priority" TEXT NOT NULL,
    "resolution_time_hours" INTEGER NOT NULL,
    "escalation_time_hours" INTEGER NOT NULL,
    "reminder_interval_hours" INTEGER NOT NULL,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE,
    FOREIGN KEY ("category_id") REFERENCES "complaint_categories"("id") ON DELETE SET NULL
);

-- 9. policy_rules
CREATE TABLE IF NOT EXISTS "policy_rules" (
    "id" TEXT PRIMARY KEY,
    "rule_name" TEXT NOT NULL,
    "department_id" TEXT,
    "condition_expression" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL
);

-- 10. complaints
CREATE TABLE IF NOT EXISTS "complaints" (
    "id" TEXT PRIMARY KEY,
    "complaint_id" TEXT NOT NULL UNIQUE,
    "citizen_id" TEXT NOT NULL,
    "original_text" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'mr',
    "category" TEXT NOT NULL,
    "subcategory" TEXT,
    "description" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "latitude" REAL,
    "longitude" REAL,
    "urgency" TEXT NOT NULL DEFAULT 'MEDIUM',
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "department_id" TEXT NOT NULL,
    "zone_id" TEXT,
    "assigned_officer_id" TEXT,
    "sensitive_flag" BOOLEAN NOT NULL DEFAULT 0,
    "identity_protection_flag" BOOLEAN NOT NULL DEFAULT 0,
    "confidence_score" REAL,
    "sla_deadline" TIMESTAMP NOT NULL,
    "created_by" TEXT,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("citizen_id") REFERENCES "users"("id"),
    FOREIGN KEY ("department_id") REFERENCES "departments"("id"),
    FOREIGN KEY ("zone_id") REFERENCES "department_zones"("id") ON DELETE SET NULL,
    FOREIGN KEY ("assigned_officer_id") REFERENCES "officers"("id") ON DELETE SET NULL
);

-- 11. complaint_events
CREATE TABLE IF NOT EXISTS "complaint_events" (
    "id" TEXT PRIMARY KEY,
    "complaint_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "actor_id" TEXT,
    "actor_role" TEXT,
    "payload_json" TEXT,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE
);

-- 12. complaint_assignments
CREATE TABLE IF NOT EXISTS "complaint_assignments" (
    "id" TEXT PRIMARY KEY,
    "complaint_id" TEXT NOT NULL,
    "assigned_to_user_id" TEXT NOT NULL,
    "assigned_by_user_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE,
    FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id"),
    FOREIGN KEY ("assigned_by_user_id") REFERENCES "users"("id")
);

-- 13. complaint_evidence
CREATE TABLE IF NOT EXISTS "complaint_evidence" (
    "id" TEXT PRIMARY KEY,
    "complaint_id" TEXT NOT NULL,
    "file_url" TEXT NOT NULL,
    "file_type" TEXT NOT NULL,
    "caption" TEXT,
    "uploaded_by_id" TEXT,
    "is_internal" BOOLEAN NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE
);

-- 14. complaint_status_history
CREATE TABLE IF NOT EXISTS "complaint_status_history" (
    "id" TEXT PRIMARY KEY,
    "complaint_id" TEXT NOT NULL,
    "from_status" TEXT NOT NULL,
    "to_status" TEXT NOT NULL,
    "changed_by_id" TEXT,
    "remarks" TEXT,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE,
    FOREIGN KEY ("changed_by_id") REFERENCES "users"("id") ON DELETE SET NULL
);

-- 15. complaint_relations
CREATE TABLE IF NOT EXISTS "complaint_relations" (
    "id" TEXT PRIMARY KEY,
    "parent_complaint_id" TEXT NOT NULL,
    "related_complaint_id" TEXT NOT NULL,
    "relation_type" TEXT NOT NULL,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("parent_complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE,
    FOREIGN KEY ("related_complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE
);

-- 16. root_incidents
CREATE TABLE IF NOT EXISTS "root_incidents" (
    "id" TEXT PRIMARY KEY,
    "incident_code" TEXT NOT NULL UNIQUE,
    "title" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    "zone_id" TEXT,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE,
    FOREIGN KEY ("zone_id") REFERENCES "department_zones"("id") ON DELETE SET NULL
);

-- 17. inspection_reports
CREATE TABLE IF NOT EXISTS "inspection_reports" (
    "id" TEXT PRIMARY KEY,
    "complaint_id" TEXT NOT NULL,
    "inspector_id" TEXT NOT NULL,
    "inspection_date" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "findings" TEXT NOT NULL,
    "estimated_cost" REAL,
    "recommended_action" TEXT NOT NULL,
    "is_verified" BOOLEAN NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE,
    FOREIGN KEY ("inspector_id") REFERENCES "users"("id")
);

-- 18. work_orders
CREATE TABLE IF NOT EXISTS "work_orders" (
    "id" TEXT PRIMARY KEY,
    "complaint_id" TEXT NOT NULL,
    "order_code" TEXT NOT NULL UNIQUE,
    "contractor_or_crew" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "scheduled_start" TIMESTAMP,
    "scheduled_end" TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE
);

-- 19. resolution_reports
CREATE TABLE IF NOT EXISTS "resolution_reports" (
    "id" TEXT PRIMARY KEY,
    "complaint_id" TEXT NOT NULL,
    "resolved_by_id" TEXT NOT NULL,
    "actions_taken" TEXT NOT NULL,
    "materials_used" TEXT,
    "completion_date" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "citizen_signoff" BOOLEAN NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE,
    FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id")
);

-- 20. approvals
CREATE TABLE IF NOT EXISTS "approvals" (
    "id" TEXT PRIMARY KEY,
    "complaint_id" TEXT NOT NULL,
    "approver_id" TEXT NOT NULL,
    "approval_type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "comments" TEXT,
    "approved_at" TIMESTAMP,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE,
    FOREIGN KEY ("approver_id") REFERENCES "users"("id")
);

-- 21. human_reviews
CREATE TABLE IF NOT EXISTS "human_reviews" (
    "id" TEXT PRIMARY KEY,
    "complaint_id" TEXT NOT NULL,
    "reviewer_id" TEXT NOT NULL,
    "review_reason" TEXT NOT NULL,
    "findings" TEXT,
    "recommendation" TEXT,
    "reviewed_at" TIMESTAMP,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE CASCADE,
    FOREIGN KEY ("reviewer_id") REFERENCES "users"("id")
);

-- 22. notifications
CREATE TABLE IF NOT EXISTS "notifications" (
    "id" TEXT PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "complaint_id" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'IN_APP',
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "is_read" BOOLEAN NOT NULL DEFAULT 0,
    "sent_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
    FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id") ON DELETE SET NULL
);

-- 23. audit_logs
CREATE TABLE IF NOT EXISTS "audit_logs" (
    "id" TEXT PRIMARY KEY,
    "user_id" TEXT,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "ip_address" TEXT,
    "old_values" TEXT,
    "new_values" TEXT,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL
);

-- 24. model_versions
CREATE TABLE IF NOT EXISTS "model_versions" (
    "id" TEXT PRIMARY KEY,
    "model_name" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "accuracy_benchmark" REAL,
    "deployed_at" TIMESTAMP,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 25. policy_versions
CREATE TABLE IF NOT EXISTS "policy_versions" (
    "id" TEXT PRIMARY KEY,
    "policy_name" TEXT NOT NULL,
    "version_number" TEXT NOT NULL,
    "rules_content" TEXT NOT NULL,
    "effective_from" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effective_to" TIMESTAMP,
    "is_current" BOOLEAN NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

