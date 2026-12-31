// HackFusion 4.0 — Extension 05: Silent Citizens & Poor Connectivity Service
// Provides persistent PostgreSQL storage for:
//   1. Cross-device Complaint Drafts (never treated as official grievances)
//   2. Missing Citizen Response Requests with configurable 24h/48h/72h schedule
//   3. Exactly-once Reminder History via unique schedule_key + real email status
//   4. Urgent Escalation Alerts ("URGENT – CITIZEN RESPONSE PENDING")
//   5. Officer & Admin live monitoring aggregations (zero fake stats)
//
// Core invariant: Citizen silence NEVER counts as confirmation, agreement, or closure.

import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { EmailService, getAppBaseUrl } from './email-service';

export interface ResponsePolicy {
  first_reminder_hours: number;
  second_reminder_hours: number;
  human_attention_hours: number;
  urgent_first_reminder_hours: number;
  urgent_human_attention_hours: number;
  updated_at?: string;
}

export interface ComplaintDraftRow {
  id: string;
  draft_code: string;
  citizen_id: string;
  session_key: string;
  source: 'CHATBOT' | 'FORM';
  status: 'DRAFT' | 'SUBMITTED' | 'DELETED';
  description: string;
  category: string | null;
  department_id: string | null;
  department_name: string | null;
  location: string | null;
  ward: string | null;
  landmark: string | null;
  additional_info_json: string | null;
  attachment_refs_json: string | null;
  chat_context_json: string | null;
  submitted_complaint_id: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface ReminderLogRow {
  id: string;
  response_request_id: string;
  complaint_id: string;
  reminder_number: number;
  channel: string;
  message: string;
  delivery_status: string;
  schedule_key: string;
  sent_at: string;
}

export interface ResponseRequestView {
  id: string;
  complaint_id: string;
  complaint_token: string;
  complaint_status: string;
  complaint_priority: string;
  complaint_urgency: string;
  complaint_description: string;
  department_id: string;
  department_name: string | null;
  department_code: string | null;
  citizen_id: string;
  citizen_label: string;
  request_type: 'ADDITIONAL_INFO' | 'CONFIRMATION';
  requested_info: string;
  status: 'RESPONSE_PENDING' | 'REMINDER_SENT' | 'CITIZEN_RESPONDED' | 'HUMAN_ATTENTION_REQUIRED';
  requested_at: string;
  last_reminder_at: string | null;
  next_reminder_at: string | null;
  reminder_count: number;
  responded_at: string | null;
  citizen_response: string | null;
  human_attention_reason: string | null;
  is_urgent: boolean;
  alert_banner: string | null;
  hours_waiting: number;
  reminders: ReminderLogRow[];
}

const DEFAULT_POLICY: ResponsePolicy = {
  first_reminder_hours: Math.max(1, Number(process.env.EXT05_FIRST_REMINDER_HOURS) || 24),
  second_reminder_hours: Math.max(2, Number(process.env.EXT05_SECOND_REMINDER_HOURS) || 48),
  human_attention_hours: Math.max(3, Number(process.env.EXT05_HUMAN_ATTENTION_HOURS) || 72),
  urgent_first_reminder_hours: Math.max(1, Number(process.env.EXT05_URGENT_FIRST_REMINDER_HOURS) || 6),
  urgent_human_attention_hours: Math.max(2, Number(process.env.EXT05_URGENT_HUMAN_ATTENTION_HOURS) || 24),
};

let schemaReadyPromise: Promise<void> | null = null;

/**
 * Ensures Extension 05 tables exist in PostgreSQL matching prisma/schema.prisma 1:1.
 * Safe, idempotent, and runs once per process lifecycle.
 */
export async function ensureExt05Schema(): Promise<void> {
  if (schemaReadyPromise) return schemaReadyPromise;
  schemaReadyPromise = (async () => {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "complaint_drafts" (
        "id" TEXT PRIMARY KEY,
        "draft_code" TEXT NOT NULL UNIQUE,
        "citizen_id" TEXT NOT NULL,
        "session_key" TEXT NOT NULL,
        "source" TEXT NOT NULL DEFAULT 'CHATBOT',
        "status" TEXT NOT NULL DEFAULT 'DRAFT',
        "description" TEXT NOT NULL DEFAULT '',
        "category" TEXT,
        "department_id" TEXT,
        "department_name" TEXT,
        "location" TEXT,
        "ward" TEXT,
        "landmark" TEXT,
        "additional_info_json" TEXT,
        "attachment_refs_json" TEXT,
        "chat_context_json" TEXT,
        "submitted_complaint_id" TEXT,
        "version" INTEGER NOT NULL DEFAULT 1,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT "complaint_drafts_citizen_session_key" UNIQUE ("citizen_id", "session_key")
      )
    `);
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "complaint_drafts_citizen_status_idx" ON "complaint_drafts" ("citizen_id", "status", "updated_at")`
    );

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "citizen_response_requests" (
        "id" TEXT PRIMARY KEY,
        "complaint_id" TEXT NOT NULL,
        "citizen_id" TEXT NOT NULL,
        "request_type" TEXT NOT NULL DEFAULT 'ADDITIONAL_INFO',
        "requested_info" TEXT NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'RESPONSE_PENDING',
        "requested_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "last_reminder_at" TIMESTAMPTZ,
        "next_reminder_at" TIMESTAMPTZ,
        "reminder_count" INTEGER NOT NULL DEFAULT 0,
        "responded_at" TIMESTAMPTZ,
        "citizen_response" TEXT,
        "human_attention_reason" TEXT,
        "is_urgent" BOOLEAN NOT NULL DEFAULT FALSE,
        "created_by_id" TEXT,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "crr_citizen_status_idx" ON "citizen_response_requests" ("citizen_id", "status")`
    );
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "crr_complaint_status_idx" ON "citizen_response_requests" ("complaint_id", "status")`
    );
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "crr_status_next_idx" ON "citizen_response_requests" ("status", "next_reminder_at")`
    );

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "citizen_reminder_logs" (
        "id" TEXT PRIMARY KEY,
        "response_request_id" TEXT NOT NULL REFERENCES "citizen_response_requests"("id") ON DELETE CASCADE,
        "complaint_id" TEXT NOT NULL,
        "reminder_number" INTEGER NOT NULL,
        "channel" TEXT NOT NULL DEFAULT 'IN_APP',
        "message" TEXT NOT NULL,
        "delivery_status" TEXT NOT NULL DEFAULT 'SENT',
        "schedule_key" TEXT NOT NULL UNIQUE,
        "sent_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "crl_req_sent_idx" ON "citizen_reminder_logs" ("response_request_id", "sent_at")`
    );
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "crl_complaint_sent_idx" ON "citizen_reminder_logs" ("complaint_id", "sent_at")`
    );

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "response_reminder_policies" (
        "id" TEXT PRIMARY KEY DEFAULT 'default',
        "first_reminder_hours" INTEGER NOT NULL DEFAULT 24,
        "second_reminder_hours" INTEGER NOT NULL DEFAULT 48,
        "human_attention_hours" INTEGER NOT NULL DEFAULT 72,
        "urgent_first_reminder_hours" INTEGER NOT NULL DEFAULT 6,
        "urgent_human_attention_hours" INTEGER NOT NULL DEFAULT 24,
        "updated_by_id" TEXT,
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
  })().catch((err) => {
    schemaReadyPromise = null;
    throw err;
  });
  return schemaReadyPromise;
}

function iso(v: any): string {
  if (!v) return new Date().toISOString();
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function isoOrNull(v: any): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function mapDraftRow(r: any): ComplaintDraftRow {
  return {
    id: String(r.id),
    draft_code: String(r.draft_code),
    citizen_id: String(r.citizen_id),
    session_key: String(r.session_key),
    source: r.source === 'FORM' ? 'FORM' : 'CHATBOT',
    status: r.status === 'SUBMITTED' ? 'SUBMITTED' : r.status === 'DELETED' ? 'DELETED' : 'DRAFT',
    description: String(r.description || ''),
    category: r.category ? String(r.category) : null,
    department_id: r.department_id ? String(r.department_id) : null,
    department_name: r.department_name ? String(r.department_name) : null,
    location: r.location ? String(r.location) : null,
    ward: r.ward ? String(r.ward) : null,
    landmark: r.landmark ? String(r.landmark) : null,
    additional_info_json: r.additional_info_json ? String(r.additional_info_json) : null,
    attachment_refs_json: r.attachment_refs_json ? String(r.attachment_refs_json) : null,
    chat_context_json: r.chat_context_json ? String(r.chat_context_json) : null,
    submitted_complaint_id: r.submitted_complaint_id ? String(r.submitted_complaint_id) : null,
    version: Number(r.version || 1),
    created_at: iso(r.created_at),
    updated_at: iso(r.updated_at),
  };
}

function generateDraftCode(): string {
  const year = new Date().getFullYear();
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `DFT-${year}-${rand}`;
}

async function resolveSafeUserId(userId?: string | null, email?: string | null): Promise<string | null> {
  if (userId) {
    const byId = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (byId) return byId.id;
  }
  if (email) {
    const byEmail = await prisma.user.findFirst({
      where: { email: email.toLowerCase() },
      select: { id: true },
    });
    if (byEmail) return byEmail.id;
  }
  return null;
}

export function isUrgentPriority(priority?: string | null, urgency?: string | null): boolean {
  const p = String(priority || '').toUpperCase();
  const u = String(urgency || '').toUpperCase();
  return p === 'CRITICAL' || p === 'HIGH' || u === 'EMERGENCY' || u === 'HIGH';
}

// ============================================================================
// 1. CONFIGURABLE REMINDER POLICY
// ============================================================================

export async function getResponsePolicy(): Promise<ResponsePolicy> {
  await ensureExt05Schema();
  const rows = await prisma.$queryRaw<any[]>`
    SELECT * FROM "response_reminder_policies" WHERE "id" = 'default' LIMIT 1
  `;
  if (rows.length > 0) {
    const r = rows[0];
    return {
      first_reminder_hours: Number(r.first_reminder_hours),
      second_reminder_hours: Number(r.second_reminder_hours),
      human_attention_hours: Number(r.human_attention_hours),
      urgent_first_reminder_hours: Number(r.urgent_first_reminder_hours),
      urgent_human_attention_hours: Number(r.urgent_human_attention_hours),
      updated_at: iso(r.updated_at),
    };
  }
  await prisma.$executeRaw`
    INSERT INTO "response_reminder_policies" (
      "id", "first_reminder_hours", "second_reminder_hours", "human_attention_hours",
      "urgent_first_reminder_hours", "urgent_human_attention_hours", "updated_at"
    ) VALUES (
      'default',
      ${DEFAULT_POLICY.first_reminder_hours},
      ${DEFAULT_POLICY.second_reminder_hours},
      ${DEFAULT_POLICY.human_attention_hours},
      ${DEFAULT_POLICY.urgent_first_reminder_hours},
      ${DEFAULT_POLICY.urgent_human_attention_hours},
      NOW()
    ) ON CONFLICT ("id") DO NOTHING
  `;
  return { ...DEFAULT_POLICY };
}

export async function updateResponsePolicy(
  input: Partial<ResponsePolicy>,
  updatedByUserId?: string | null
): Promise<ResponsePolicy> {
  await ensureExt05Schema();
  const current = await getResponsePolicy();
  const first = Math.max(1, Math.min(720, Math.round(Number(input.first_reminder_hours ?? current.first_reminder_hours))));
  const second = Math.max(first + 1, Math.min(1080, Math.round(Number(input.second_reminder_hours ?? current.second_reminder_hours))));
  const human = Math.max(second + 1, Math.min(1440, Math.round(Number(input.human_attention_hours ?? current.human_attention_hours))));
  const urgentFirst = Math.max(1, Math.min(168, Math.round(Number(input.urgent_first_reminder_hours ?? current.urgent_first_reminder_hours))));
  const urgentHuman = Math.max(urgentFirst + 1, Math.min(336, Math.round(Number(input.urgent_human_attention_hours ?? current.urgent_human_attention_hours))));

  await prisma.$executeRaw`
    INSERT INTO "response_reminder_policies" (
      "id", "first_reminder_hours", "second_reminder_hours", "human_attention_hours",
      "urgent_first_reminder_hours", "urgent_human_attention_hours", "updated_by_id", "updated_at"
    ) VALUES (
      'default', ${first}, ${second}, ${human}, ${urgentFirst}, ${urgentHuman}, ${updatedByUserId || null}, NOW()
    )
    ON CONFLICT ("id") DO UPDATE SET
      "first_reminder_hours" = EXCLUDED."first_reminder_hours",
      "second_reminder_hours" = EXCLUDED."second_reminder_hours",
      "human_attention_hours" = EXCLUDED."human_attention_hours",
      "urgent_first_reminder_hours" = EXCLUDED."urgent_first_reminder_hours",
      "urgent_human_attention_hours" = EXCLUDED."urgent_human_attention_hours",
      "updated_by_id" = EXCLUDED."updated_by_id",
      "updated_at" = NOW()
  `;
  return getResponsePolicy();
}

// ============================================================================
// 2. PERSISTENT COMPLAINT DRAFTS (Cross-device, session-deduplicated)
// ============================================================================

export async function listCitizenDrafts(
  citizenId: string,
  statusFilter: 'DRAFT' | 'ALL' = 'DRAFT'
): Promise<ComplaintDraftRow[]> {
  await ensureExt05Schema();
  const rows =
    statusFilter === 'ALL'
      ? await prisma.$queryRaw<any[]>`
          SELECT * FROM "complaint_drafts"
          WHERE "citizen_id" = ${citizenId} AND "status" <> 'DELETED'
          ORDER BY "updated_at" DESC
          LIMIT 30
        `
      : await prisma.$queryRaw<any[]>`
          SELECT * FROM "complaint_drafts"
          WHERE "citizen_id" = ${citizenId} AND "status" = 'DRAFT'
          ORDER BY "updated_at" DESC
          LIMIT 30
        `;
  return rows.map(mapDraftRow);
}

export async function getCitizenDraft(
  citizenId: string,
  idOrCode: string
): Promise<ComplaintDraftRow | null> {
  await ensureExt05Schema();
  const key = idOrCode.trim();
  const rows = await prisma.$queryRaw<any[]>`
    SELECT * FROM "complaint_drafts"
    WHERE "citizen_id" = ${citizenId}
      AND ("id" = ${key} OR "draft_code" = ${key.toUpperCase()} OR "session_key" = ${key})
      AND "status" <> 'DELETED'
    LIMIT 1
  `;
  return rows.length > 0 ? mapDraftRow(rows[0]) : null;
}

export async function upsertComplaintDraft(params: {
  citizenId: string;
  sessionKey: string;
  source?: 'CHATBOT' | 'FORM';
  description?: string;
  category?: string | null;
  departmentId?: string | null;
  departmentName?: string | null;
  location?: string | null;
  ward?: string | null;
  landmark?: string | null;
  additionalInfo?: Record<string, any> | null;
  attachmentRefs?: Array<string | Record<string, any>> | null;
  chatContext?: any;
  expectedVersion?: number | null;
}): Promise<{ draft: ComplaintDraftRow; conflict?: boolean }> {
  await ensureExt05Schema();
  const sessionKey = params.sessionKey.trim().slice(0, 128);
  if (!sessionKey) throw new Error('sessionKey is required.');

  const source = params.source === 'FORM' ? 'FORM' : 'CHATBOT';
  const description = String(params.description || '').slice(0, 4000);
  const category = params.category ? String(params.category).slice(0, 120) : null;
  const departmentId = params.departmentId ? String(params.departmentId).slice(0, 120) : null;
  const departmentName = params.departmentName ? String(params.departmentName).slice(0, 160) : null;
  const location = params.location ? String(params.location).slice(0, 500) : null;
  const ward = params.ward ? String(params.ward).slice(0, 120) : null;
  const landmark = params.landmark ? String(params.landmark).slice(0, 240) : null;
  const additionalInfoJson =
    params.additionalInfo && typeof params.additionalInfo === 'object'
      ? JSON.stringify(params.additionalInfo).slice(0, 16000)
      : null;
  // Filter out giant raw base64 blobs from attachment refs — keep safe references only
  const safeAttachments = Array.isArray(params.attachmentRefs)
    ? params.attachmentRefs
        .map((item) => {
          if (typeof item === 'string') {
            return item.startsWith('data:') ? '[local-pending-image]' : item.slice(0, 500);
          }
          if (item && typeof item === 'object') {
            const url = typeof item.url === 'string' && !item.url.startsWith('data:') ? item.url.slice(0, 500) : '';
            return {
              id: typeof item.id === 'string' ? item.id.slice(0, 80) : undefined,
              url,
              fileName: typeof item.fileName === 'string' ? item.fileName.slice(0, 160) : 'attachment',
            };
          }
          return null;
        })
        .filter(Boolean)
        .slice(0, 10)
    : null;
  const attachmentRefsJson = safeAttachments ? JSON.stringify(safeAttachments).slice(0, 8000) : null;
  const chatContextJson =
    params.chatContext !== undefined && params.chatContext !== null
      ? JSON.stringify(params.chatContext).slice(0, 24000)
      : null;

  const existing = await prisma.$queryRaw<any[]>`
    SELECT * FROM "complaint_drafts"
    WHERE "citizen_id" = ${params.citizenId} AND "session_key" = ${sessionKey}
    LIMIT 1
  `;

  if (existing.length > 0) {
    const cur = existing[0];
    // Never overwrite a SUBMITTED draft back to DRAFT
    if (cur.status === 'SUBMITTED') {
      return { draft: mapDraftRow(cur) };
    }
    if (
      typeof params.expectedVersion === 'number' &&
      Number.isFinite(params.expectedVersion) &&
      Number(cur.version) !== params.expectedVersion &&
      cur.status === 'DRAFT'
    ) {
      return { draft: mapDraftRow(cur), conflict: true };
    }
    const updated = await prisma.$queryRaw<any[]>`
      UPDATE "complaint_drafts" SET
        "source" = ${source},
        "status" = 'DRAFT',
        "description" = ${description || String(cur.description || '')},
        "category" = COALESCE(${category}, "category"),
        "department_id" = COALESCE(${departmentId}, "department_id"),
        "department_name" = COALESCE(${departmentName}, "department_name"),
        "location" = COALESCE(${location}, "location"),
        "ward" = COALESCE(${ward}, "ward"),
        "landmark" = COALESCE(${landmark}, "landmark"),
        "additional_info_json" = COALESCE(${additionalInfoJson}, "additional_info_json"),
        "attachment_refs_json" = COALESCE(${attachmentRefsJson}, "attachment_refs_json"),
        "chat_context_json" = COALESCE(${chatContextJson}, "chat_context_json"),
        "version" = "version" + 1,
        "updated_at" = NOW()
      WHERE "id" = ${cur.id} AND "citizen_id" = ${params.citizenId}
      RETURNING *
    `;
    return { draft: mapDraftRow(updated[0]) };
  }

  const id = crypto.randomUUID();
  let draftCode = generateDraftCode();
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const inserted = await prisma.$queryRaw<any[]>`
        INSERT INTO "complaint_drafts" (
          "id", "draft_code", "citizen_id", "session_key", "source", "status",
          "description", "category", "department_id", "department_name", "location", "ward", "landmark",
          "additional_info_json", "attachment_refs_json", "chat_context_json", "version", "created_at", "updated_at"
        ) VALUES (
          ${id}, ${draftCode}, ${params.citizenId}, ${sessionKey}, ${source}, 'DRAFT',
          ${description}, ${category}, ${departmentId}, ${departmentName}, ${location}, ${ward}, ${landmark},
          ${additionalInfoJson}, ${attachmentRefsJson}, ${chatContextJson}, 1, NOW(), NOW()
        )
        ON CONFLICT ("citizen_id", "session_key") DO UPDATE SET
          "status" = CASE WHEN "complaint_drafts"."status" = 'SUBMITTED' THEN 'SUBMITTED' ELSE 'DRAFT' END,
          "description" = CASE WHEN "complaint_drafts"."status" = 'SUBMITTED' THEN "complaint_drafts"."description" ELSE EXCLUDED."description" END,
          "category" = CASE WHEN "complaint_drafts"."status" = 'SUBMITTED' THEN "complaint_drafts"."category" ELSE EXCLUDED."category" END,
          "department_id" = CASE WHEN "complaint_drafts"."status" = 'SUBMITTED' THEN "complaint_drafts"."department_id" ELSE EXCLUDED."department_id" END,
          "department_name" = CASE WHEN "complaint_drafts"."status" = 'SUBMITTED' THEN "complaint_drafts"."department_name" ELSE EXCLUDED."department_name" END,
          "location" = CASE WHEN "complaint_drafts"."status" = 'SUBMITTED' THEN "complaint_drafts"."location" ELSE EXCLUDED."location" END,
          "ward" = CASE WHEN "complaint_drafts"."status" = 'SUBMITTED' THEN "complaint_drafts"."ward" ELSE EXCLUDED."ward" END,
          "landmark" = CASE WHEN "complaint_drafts"."status" = 'SUBMITTED' THEN "complaint_drafts"."landmark" ELSE EXCLUDED."landmark" END,
          "additional_info_json" = CASE WHEN "complaint_drafts"."status" = 'SUBMITTED' THEN "complaint_drafts"."additional_info_json" ELSE EXCLUDED."additional_info_json" END,
          "attachment_refs_json" = CASE WHEN "complaint_drafts"."status" = 'SUBMITTED' THEN "complaint_drafts"."attachment_refs_json" ELSE EXCLUDED."attachment_refs_json" END,
          "chat_context_json" = CASE WHEN "complaint_drafts"."status" = 'SUBMITTED' THEN "complaint_drafts"."chat_context_json" ELSE EXCLUDED."chat_context_json" END,
          "version" = CASE WHEN "complaint_drafts"."status" = 'SUBMITTED' THEN "complaint_drafts"."version" ELSE "complaint_drafts"."version" + 1 END,
          "updated_at" = NOW()
        RETURNING *
      `;
      return { draft: mapDraftRow(inserted[0]) };
    } catch (err: any) {
      if (String(err?.message || '').includes('draft_code') && attempt < 4) {
        draftCode = generateDraftCode();
        continue;
      }
      throw err;
    }
  }
  throw new Error('Could not generate a unique draft ID.');
}

export async function deleteCitizenDraft(citizenId: string, idOrCode: string): Promise<boolean> {
  await ensureExt05Schema();
  const key = idOrCode.trim();
  const count = await prisma.$executeRaw`
    UPDATE "complaint_drafts"
    SET "status" = 'DELETED', "updated_at" = NOW()
    WHERE "citizen_id" = ${citizenId}
      AND ("id" = ${key} OR "draft_code" = ${key.toUpperCase()})
      AND "status" = 'DRAFT'
  `;
  return Number(count) > 0;
}

export async function markDraftSubmitted(
  citizenId: string,
  draftIdOrSessionKey: string | null | undefined,
  complaintId: string
): Promise<void> {
  if (!draftIdOrSessionKey) return;
  try {
    await ensureExt05Schema();
    const key = draftIdOrSessionKey.trim();
    if (!key) return;
    await prisma.$executeRaw`
      UPDATE "complaint_drafts"
      SET "status" = 'SUBMITTED',
          "submitted_complaint_id" = ${complaintId},
          "updated_at" = NOW()
      WHERE "citizen_id" = ${citizenId}
        AND ("id" = ${key} OR "draft_code" = ${key.toUpperCase()} OR "session_key" = ${key})
        AND "status" <> 'DELETED'
    `;
  } catch (err) {
    console.warn('[ext05] markDraftSubmitted notice:', err);
  }
}

// ============================================================================
// 3. MISSING CITIZEN RESPONSE REQUESTS & REMINDER ENGINE
// ============================================================================

async function hydrateResponseRequests(rows: any[], maskCitizenPii: boolean): Promise<ResponseRequestView[]> {
  if (rows.length === 0) return [];
  const reqIds = rows.map((r) => String(r.id));
  const compIds = Array.from(new Set(rows.map((r) => String(r.complaint_id))));

  const complaints = await prisma.complaint.findMany({
    where: { id: { in: compIds } },
    select: {
      id: true,
      complaint_id: true,
      status: true,
      priority: true,
      urgency: true,
      description: true,
      department_id: true,
      sensitive_flag: true,
      identity_protection_flag: true,
      department: { select: { name: true, code: true } },
      citizen: { select: { id: true, name: true } },
    },
  });
  const compMap = new Map(complaints.map((c) => [c.id, c]));

  const remRows = await prisma.$queryRawUnsafe<any[]>(
    `SELECT * FROM "citizen_reminder_logs" WHERE "response_request_id" = ANY($1::text[]) ORDER BY "sent_at" DESC`,
    reqIds
  );
  const remMap = new Map<string, ReminderLogRow[]>();
  for (const l of remRows) {
    const rid = String(l.response_request_id);
    if (!remMap.has(rid)) remMap.set(rid, []);
    remMap.get(rid)!.push({
      id: String(l.id),
      response_request_id: rid,
      complaint_id: String(l.complaint_id),
      reminder_number: Number(l.reminder_number),
      channel: String(l.channel),
      message: String(l.message),
      delivery_status: String(l.delivery_status),
      schedule_key: String(l.schedule_key),
      sent_at: iso(l.sent_at),
    });
  }

  const nowMs = Date.now();
  return rows.map((r) => {
    const c = compMap.get(String(r.complaint_id));
    const urgent = Boolean(r.is_urgent) || isUrgentPriority(c?.priority, c?.urgency);
    const reqAtMs = new Date(r.requested_at).getTime();
    const hoursWaiting = Math.max(0, Math.round((nowMs - reqAtMs) / 3600000));
    const status = String(r.status) as ResponseRequestView['status'];
    const isSensitive = Boolean(c?.sensitive_flag || c?.identity_protection_flag);
    const rawName = c?.citizen?.name || 'Citizen';
    const citizenLabel =
      maskCitizenPii || isSensitive
        ? `${rawName.slice(0, 1)}****`
        : rawName;

    const alertBanner =
      urgent && status !== 'CITIZEN_RESPONDED' && (status === 'HUMAN_ATTENTION_REQUIRED' || Number(r.reminder_count || 0) >= 1)
        ? 'URGENT – CITIZEN RESPONSE PENDING'
        : null;

    return {
      id: String(r.id),
      complaint_id: String(r.complaint_id),
      complaint_token: c?.complaint_id || String(r.complaint_id),
      complaint_status: c?.status || 'UNKNOWN',
      complaint_priority: c?.priority || 'MEDIUM',
      complaint_urgency: c?.urgency || 'MEDIUM',
      complaint_description: isSensitive && maskCitizenPii
        ? 'Restricted sensitive grievance (details protected).'
        : String(c?.description || '').slice(0, 220),
      department_id: c?.department_id || '',
      department_name: c?.department?.name || null,
      department_code: c?.department?.code || null,
      citizen_id: String(r.citizen_id),
      citizen_label: citizenLabel,
      request_type: r.request_type === 'CONFIRMATION' ? 'CONFIRMATION' : 'ADDITIONAL_INFO',
      requested_info: isSensitive && maskCitizenPii ? 'Additional verification requested (restricted).' : String(r.requested_info),
      status,
      requested_at: iso(r.requested_at),
      last_reminder_at: isoOrNull(r.last_reminder_at),
      next_reminder_at: isoOrNull(r.next_reminder_at),
      reminder_count: Number(r.reminder_count || 0),
      responded_at: isoOrNull(r.responded_at),
      citizen_response: r.citizen_response ? String(r.citizen_response) : null,
      human_attention_reason: r.human_attention_reason ? String(r.human_attention_reason) : null,
      is_urgent: urgent,
      alert_banner: alertBanner,
      hours_waiting: hoursWaiting,
      reminders: remMap.get(String(r.id)) || [],
    };
  });
}

export async function createResponseRequest(params: {
  complaintIdOrToken: string;
  requestedInfo: string;
  requestType?: 'ADDITIONAL_INFO' | 'CONFIRMATION';
  actorId?: string | null;
  actorEmail?: string | null;
  actorRole?: string;
}): Promise<ResponseRequestView> {
  await ensureExt05Schema();
  const key = params.complaintIdOrToken.trim();
  const requestedInfo = params.requestedInfo.trim().slice(0, 1200);
  if (requestedInfo.length < 5) {
    throw new Error('Please describe what information is needed from the citizen (at least 5 characters).');
  }

  const complaint = await prisma.complaint.findFirst({
    where: { OR: [{ id: key }, { complaint_id: key }, { complaint_id: key.toUpperCase() }] },
    include: { department: { select: { name: true, code: true } }, citizen: { select: { id: true, name: true, email: true } } },
  });
  if (!complaint) throw new Error('Complaint not found.');

  const policy = await getResponsePolicy();
  const urgent = isUrgentPriority(complaint.priority, complaint.urgency);
  const firstHours = urgent ? policy.urgent_first_reminder_hours : policy.first_reminder_hours;
  const now = new Date();
  const nextReminderAt = new Date(now.getTime() + firstHours * 3600000);
  const reqType = params.requestType === 'CONFIRMATION' ? 'CONFIRMATION' : 'ADDITIONAL_INFO';
  const safeActorId = await resolveSafeUserId(params.actorId, params.actorEmail);
  const id = crypto.randomUUID();

  const inserted = await prisma.$queryRaw<any[]>`
    INSERT INTO "citizen_response_requests" (
      "id", "complaint_id", "citizen_id", "request_type", "requested_info", "status",
      "requested_at", "next_reminder_at", "reminder_count", "is_urgent", "created_by_id",
      "created_at", "updated_at"
    ) VALUES (
      ${id}, ${complaint.id}, ${complaint.citizen_id}, ${reqType}, ${requestedInfo}, 'RESPONSE_PENDING',
      ${now}, ${nextReminderAt}, 0, ${urgent}, ${safeActorId}, NOW(), NOW()
    )
    RETURNING *
  `;

  // Update awaiting timestamp without ever closing or altering resolution state on CONFIRMATION
  const preserveResolution = ['RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'CLOSED'].includes(complaint.status);
  await prisma.complaint.update({
    where: { id: complaint.id },
    data: {
      awaiting_citizen_reply_since: complaint.awaiting_citizen_reply_since || now,
      ...(!preserveResolution && reqType === 'ADDITIONAL_INFO'
        ? { status: 'WAITING_FOR_CITIZEN_INFORMATION' }
        : {}),
    },
  });

  await prisma.complaintEvent.create({
    data: {
      complaint_id: complaint.id,
      event_type: 'CITIZEN_RESPONSE_REQUESTED',
      actor_id: safeActorId,
      actor_role: params.actorRole || 'FIELD_OFFICER',
      description: `${reqType === 'CONFIRMATION' ? 'Confirmation' : 'Additional information'} requested from citizen${urgent ? ' (URGENT priority)' : ''}: ${requestedInfo}`,
    },
  });

  await prisma.notification.create({
    data: {
      user_id: complaint.citizen_id,
      complaint_id: complaint.id,
      channel: 'IN_APP',
      title: `Action Needed · #${complaint.complaint_id}`,
      message: requestedInfo,
      is_read: false,
      delivery_status: 'DELIVERED',
    },
  });

  const hydrated = await hydrateResponseRequests(inserted, false);
  return hydrated[0];
}

export async function recordCitizenResponse(params: {
  requestId: string;
  citizenId: string;
  responseText: string;
}): Promise<ResponseRequestView> {
  await ensureExt05Schema();
  const text = params.responseText.trim().slice(0, 2000);
  if (text.length < 2) {
    throw new Error('Please enter your response before submitting.');
  }

  const rows = await prisma.$queryRaw<any[]>`
    SELECT * FROM "citizen_response_requests" WHERE "id" = ${params.requestId} LIMIT 1
  `;
  if (rows.length === 0) throw new Error('Response request not found.');
  const reqRow = rows[0];
  if (String(reqRow.citizen_id) !== params.citizenId) {
    const err: any = new Error('Forbidden: this response request belongs to another citizen.');
    err.status = 403;
    throw err;
  }

  const updated = await prisma.$queryRaw<any[]>`
    UPDATE "citizen_response_requests"
    SET "status" = 'CITIZEN_RESPONDED',
        "citizen_response" = ${text},
        "responded_at" = NOW(),
        "next_reminder_at" = NULL,
        "updated_at" = NOW()
    WHERE "id" = ${params.requestId} AND "citizen_id" = ${params.citizenId}
    RETURNING *
  `;

  const complaint = await prisma.complaint.findUnique({
    where: { id: String(reqRow.complaint_id) },
    include: { assigned_officer: { select: { user_id: true } } },
  });
  if (complaint) {
    // Stop reminders when no other pending requests remain on this complaint
    const remaining = await prisma.$queryRaw<Array<{ cnt: number }>>`
      SELECT COUNT(*)::int AS cnt FROM "citizen_response_requests"
      WHERE "complaint_id" = ${complaint.id} AND "status" IN ('RESPONSE_PENDING', 'REMINDER_SENT')
    `;
    const noneLeft = Number(remaining[0]?.cnt || 0) === 0;
    await prisma.complaint.update({
      where: { id: complaint.id },
      data: {
        ...(noneLeft ? { awaiting_citizen_reply_since: null } : {}),
        ...(complaint.status === 'WAITING_FOR_CITIZEN_INFORMATION' && noneLeft
          ? { status: complaint.assigned_officer_id ? 'WORK_ASSIGNED' : 'TRIAGED' }
          : {}),
      },
    });

    await prisma.complaintEvent.create({
      data: {
        complaint_id: complaint.id,
        event_type: 'CITIZEN_RESPONDED',
        actor_id: params.citizenId,
        actor_role: 'CITIZEN',
        description: `Citizen provided requested information: ${text.slice(0, 300)}`,
      },
    });

    await prisma.auditLog.create({
      data: {
        user_id: params.citizenId,
        actor_type: 'HUMAN',
        complaint_id: complaint.id,
        action: 'CITIZEN_RESPONSE_SUBMITTED',
        entity_type: 'CitizenResponseRequest',
        entity_id: params.requestId,
        new_values: JSON.stringify({ requestType: reqRow.request_type, responseLength: text.length }),
      },
    });

    if (complaint.assigned_officer?.user_id) {
      await prisma.notification.create({
        data: {
          user_id: complaint.assigned_officer.user_id,
          complaint_id: complaint.id,
          channel: 'IN_APP',
          title: `Citizen Responded · #${complaint.complaint_id}`,
          message: `The citizen provided the requested details: "${text.slice(0, 160)}"`,
          is_read: false,
          delivery_status: 'DELIVERED',
        },
      });
    }
  }

  const hydrated = await hydrateResponseRequests(updated, false);
  return hydrated[0];
}

export async function listCitizenResponseRequests(citizenId: string): Promise<ResponseRequestView[]> {
  await ensureExt05Schema();
  const rows = await prisma.$queryRaw<any[]>`
    SELECT * FROM "citizen_response_requests"
    WHERE "citizen_id" = ${citizenId}
    ORDER BY
      CASE WHEN "status" = 'HUMAN_ATTENTION_REQUIRED' THEN 0
           WHEN "status" = 'RESPONSE_PENDING' THEN 1
           WHEN "status" = 'REMINDER_SENT' THEN 2
           ELSE 3 END,
      "requested_at" DESC
    LIMIT 50
  `;
  return hydrateResponseRequests(rows, false);
}

/**
 * Processes due reminders according to configurable timings (24h / 48h / 72h defaults).
 * Uses unique schedule_key per (request, reminderNumber, channel) so every scheduled
 * reminder runs AT MOST ONCE — never spams continuously.
 * Silence NEVER resolves or confirms a grievance!
 */
export async function processPendingResponseReminders(options?: {
  complaintId?: string;
  requestId?: string;
  simulateOffsetHours?: number;
}): Promise<{
  checked: number;
  remindersSent: number;
  flaggedHumanAttention: number;
  urgentEscalations: number;
  policy: ResponsePolicy;
  details: Array<{
    requestId: string;
    complaintToken: string;
    action: string;
    reminderNumber?: number;
    emailStatus?: string;
    isUrgent: boolean;
  }>;
}> {
  await ensureExt05Schema();
  const policy = await getResponsePolicy();
  const offsetHours = Number(options?.simulateOffsetHours || 0);
  const effectiveNow = new Date(Date.now() + offsetHours * 3600000);

  let rows: any[] = [];
  if (options?.requestId) {
    rows = await prisma.$queryRaw<any[]>`
      SELECT * FROM "citizen_response_requests"
      WHERE "id" = ${options.requestId} AND "status" <> 'CITIZEN_RESPONDED'
    `;
  } else if (options?.complaintId) {
    rows = await prisma.$queryRaw<any[]>`
      SELECT * FROM "citizen_response_requests"
      WHERE "complaint_id" = ${options.complaintId} AND "status" <> 'CITIZEN_RESPONDED'
    `;
  } else {
    rows = await prisma.$queryRaw<any[]>`
      SELECT * FROM "citizen_response_requests"
      WHERE "status" IN ('RESPONSE_PENDING', 'REMINDER_SENT')
      ORDER BY "requested_at" ASC
      LIMIT 100
    `;
  }

  let remindersSent = 0;
  let flaggedHumanAttention = 0;
  let urgentEscalations = 0;
  const details: Array<{
    requestId: string;
    complaintToken: string;
    action: string;
    reminderNumber?: number;
    emailStatus?: string;
    isUrgent: boolean;
  }> = [];

  for (const r of rows) {
    if (String(r.status) === 'CITIZEN_RESPONDED') continue;
    const complaint = await prisma.complaint.findUnique({
      where: { id: String(r.complaint_id) },
      include: {
        citizen: { select: { id: true, name: true, email: true } },
        department: { select: { name: true, code: true } },
        assigned_officer: { select: { user_id: true } },
      },
    });
    if (!complaint) continue;

    const reqAt = new Date(r.requested_at);
    const hoursElapsed = Math.max(0, (effectiveNow.getTime() - reqAt.getTime()) / 3600000);
    const urgent = Boolean(r.is_urgent) || isUrgentPriority(complaint.priority, complaint.urgency);
    const curCount = Number(r.reminder_count || 0);
    const isSensitive = Boolean(complaint.sensitive_flag || complaint.identity_protection_flag);

    const h1 = urgent ? policy.urgent_first_reminder_hours : policy.first_reminder_hours;
    const h2 = urgent ? Math.round((policy.urgent_first_reminder_hours + policy.urgent_human_attention_hours) / 2) : policy.second_reminder_hours;
    const hHuman = urgent ? policy.urgent_human_attention_hours : policy.human_attention_hours;

    const insertReminderOnce = async (
      reminderNumber: number,
      channel: 'IN_APP' | 'EMAIL',
      message: string,
      deliveryStatus: string,
      scheduleKey: string
    ): Promise<boolean> => {
      const inserted = await prisma.$executeRaw`
        INSERT INTO "citizen_reminder_logs" (
          "id", "response_request_id", "complaint_id", "reminder_number",
          "channel", "message", "delivery_status", "schedule_key", "sent_at"
        ) VALUES (
          ${crypto.randomUUID()}, ${r.id}, ${complaint.id}, ${reminderNumber},
          ${channel}, ${message}, ${deliveryStatus}, ${scheduleKey}, NOW()
        )
        ON CONFLICT ("schedule_key") DO NOTHING
      `;
      return Number(inserted) > 0;
    };

    const sendCitizenReminder = async (reminderNumber: 1 | 2) => {
      const message =
        reminderNumber === 1
          ? 'Your grievance requires additional information. Please provide the requested details so that we can continue processing your complaint.'
          : 'This is a reminder that additional information is still pending for your grievance. Please respond when possible.';

      const inAppKey = `REQ:${r.id}:R${reminderNumber}:IN_APP`;
      const didInApp = await insertReminderOnce(reminderNumber, 'IN_APP', message, 'DELIVERED', inAppKey);
      if (!didInApp) return; // Already processed this exact scheduled reminder

      await prisma.notification.create({
        data: {
          user_id: complaint.citizen_id,
          complaint_id: complaint.id,
          channel: 'IN_APP',
          title: `Reminder #${reminderNumber}: Response Needed · #${complaint.complaint_id}`,
          message: `${message} Requested: ${String(r.requested_info).slice(0, 140)}`,
          is_read: false,
          delivery_status: 'DELIVERED',
        },
      });

      let emailStatus = 'SKIPPED';
      const citizenEmail = String(complaint.citizen?.email || '').trim().toLowerCase();
      if (!isSensitive && citizenEmail.includes('@') && !citizenEmail.endsWith('.local')) {
        const trackUrl = `${getAppBaseUrl()}/g/${encodeURIComponent(complaint.id)}`;
        const emailRes = await EmailService.sendTransactionalEmail({
          complaintId: complaint.id,
          complaintToken: complaint.complaint_id,
          recipientEmail: citizenEmail,
          recipientUserId: complaint.citizen?.id || null,
          recipientRole: 'CITIZEN',
          notificationType: 'FEEDBACK_REMINDER_CITIZEN',
          subject: `Reminder #${reminderNumber}: Action Needed on Grievance #${complaint.complaint_id}`,
          html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:20px;border:1px solid #e2e8f0;border-radius:10px;">
            <h2 style="margin:0 0 10px;color:#0f172a;">Reminder #${reminderNumber} · #${complaint.complaint_id}</h2>
            <p style="color:#334155;">${message}</p>
            <p style="color:#475569;background:#f8fafc;padding:12px;border-radius:8px;"><strong>Requested details:</strong> ${String(r.requested_info).replace(/</g, '&lt;')}</p>
            <p style="font-size:12px;color:#64748b;">Note: Silence is never treated as agreement or resolution.</p>
            <a href="${trackUrl}" style="display:inline-block;margin-top:10px;padding:10px 16px;background:#0f766e;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold;">Respond Now</a>
          </div>`,
          idempotencyKey: `EXT05_REQ_REM:${r.id}:R${reminderNumber}`,
        }).catch(() => ({ success: false, status: 'FAILED' as const }));
        emailStatus = emailRes.status || 'FAILED';
        await insertReminderOnce(
          reminderNumber,
          'EMAIL',
          message,
          emailStatus === 'SENT' || emailStatus === 'DELIVERED' ? 'DELIVERED' : emailStatus === 'SKIPPED_DUPLICATE' ? 'SKIPPED' : 'FAILED',
          `REQ:${r.id}:R${reminderNumber}:EMAIL`
        );
      }

      const nextHours = reminderNumber === 1 ? h2 : hHuman;
      const nextAt = new Date(reqAt.getTime() + nextHours * 3600000);
      await prisma.$executeRaw`
        UPDATE "citizen_response_requests"
        SET "status" = 'REMINDER_SENT',
            "reminder_count" = ${reminderNumber},
            "last_reminder_at" = ${effectiveNow},
            "next_reminder_at" = ${nextAt},
            "updated_at" = NOW()
        WHERE "id" = ${r.id}
      `;
      await prisma.complaint.update({
        where: { id: complaint.id },
        data: { reminder_count: reminderNumber, last_reminder_at: effectiveNow },
      });
      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'CITIZEN_REMINDER_SENT',
          actor_role: 'SYSTEM',
          description: `Extension 05 Reminder #${reminderNumber} sent (${Math.round(hoursElapsed)}h elapsed). Email status: ${emailStatus}. Silence never closes the case.`,
        },
      });

      remindersSent++;
      details.push({
        requestId: String(r.id),
        complaintToken: complaint.complaint_id,
        action: `REMINDER_${reminderNumber}_SENT`,
        reminderNumber,
        emailStatus,
        isUrgent: urgent,
      });

      // For URGENT complaints, immediately alert officer/supervisor on first missed response!
      if (urgent && reminderNumber === 1) {
        await triggerUrgentOfficerAlert(complaint, r, Math.round(hoursElapsed), reminderNumber);
        urgentEscalations++;
      }
    };

    const flagHumanAttention = async () => {
      const reason = urgent
        ? `URGENT – CITIZEN RESPONSE PENDING: No citizen reply after ${Math.round(hoursElapsed)}h and ${Math.max(curCount, 1)} reminder(s). Complaint preserved for immediate human follow-up (never auto-closed or auto-rejected).`
        : `Citizen did not respond after ${Math.round(hoursElapsed)}h and ${curCount} reminder(s). Silence never confirms resolution — routed for human attention.`;

      await prisma.$executeRaw`
        UPDATE "citizen_response_requests"
        SET "status" = 'HUMAN_ATTENTION_REQUIRED',
            "human_attention_reason" = ${reason},
            "next_reminder_at" = NULL,
            "updated_at" = NOW()
        WHERE "id" = ${r.id} AND "status" <> 'CITIZEN_RESPONDED'
      `;

      const existingReview = await prisma.humanReview.findFirst({
        where: {
          complaint_id: complaint.id,
          status: 'PENDING',
          review_reason: { contains: `EXT05_REQ:${r.id}` },
        },
      });
      if (!existingReview) {
        await prisma.humanReview.create({
          data: {
            complaint_id: complaint.id,
            review_reason: `[EXT05_REQ:${r.id}] ${reason}`.slice(0, 480),
            recommendation: urgent ? 'URGENT_FIELD_OR_CALL_FOLLOWUP' : 'HUMAN_FOLLOWUP_REQUIRED',
            status: 'PENDING',
          },
        });
      }

      const humanEventInserted = await insertReminderOnce(
        Math.max(curCount, 2) + 1,
        'IN_APP',
        reason,
        'DELIVERED',
        `REQ:${r.id}:HUMAN_ATTN`
      );
      if (humanEventInserted) {
        await prisma.complaintEvent.create({
          data: {
            complaint_id: complaint.id,
            event_type: urgent ? 'URGENT_CITIZEN_RESPONSE_PENDING' : 'HUMAN_ATTENTION_FLAGGED',
            actor_role: 'SYSTEM',
            description: reason,
          },
        });
        await triggerUrgentOfficerAlert(complaint, r, Math.round(hoursElapsed), curCount, !urgent);
        flaggedHumanAttention++;
        if (urgent) urgentEscalations++;
        details.push({
          requestId: String(r.id),
          complaintToken: complaint.complaint_id,
          action: urgent ? 'URGENT_HUMAN_ATTENTION' : 'HUMAN_ATTENTION_REQUIRED',
          isUrgent: urgent,
        });
      }
    };

    if (hoursElapsed >= hHuman && String(r.status) !== 'HUMAN_ATTENTION_REQUIRED') {
      if (curCount < 1) await sendCitizenReminder(1);
      if (curCount < 2 && hoursElapsed >= h2) await sendCitizenReminder(2);
      await flagHumanAttention();
    } else if (hoursElapsed >= h2 && curCount < 2) {
      if (curCount < 1) await sendCitizenReminder(1);
      await sendCitizenReminder(2);
    } else if (hoursElapsed >= h1 && curCount < 1) {
      await sendCitizenReminder(1);
    }
  }

  return {
    checked: rows.length,
    remindersSent,
    flaggedHumanAttention,
    urgentEscalations,
    policy,
    details,
  };
}

async function triggerUrgentOfficerAlert(
  complaint: any,
  reqRow: any,
  hoursWaiting: number,
  reminderCount: number,
  isRoutineHumanFlag = false
) {
  const title = isRoutineHumanFlag
    ? `Human Attention Required · #${complaint.complaint_id}`
    : `URGENT – CITIZEN RESPONSE PENDING · #${complaint.complaint_id}`;
  const message = `${complaint.department?.name || 'Department'} (${complaint.priority}): No citizen reply for ${hoursWaiting}h (${reminderCount} reminder(s)). Requested: ${String(reqRow.requested_info).slice(0, 140)}. Do not auto-close or auto-reject.`;

  const targetUserIds = new Set<string>();
  if (complaint.assigned_officer?.user_id) {
    targetUserIds.add(complaint.assigned_officer.user_id);
  }
  const supervisors = await prisma.user.findMany({
    where: {
      OR: [
        { role: 'SENIOR_OFFICER' },
        { role: 'ADMIN' },
        { role: 'DEPARTMENT_SUPERVISOR', department_id: complaint.department_id },
      ],
    },
    select: { id: true },
    take: 10,
  });
  for (const s of supervisors) targetUserIds.add(s.id);

  for (const uid of targetUserIds) {
    await prisma.notification.create({
      data: {
        user_id: uid,
        complaint_id: complaint.id,
        channel: 'IN_APP',
        title,
        message,
        is_read: false,
        delivery_status: 'DELIVERED',
      },
    }).catch(() => {});
  }
}

// ============================================================================
// 4. OFFICER & ADMIN MONITORING QUERIES (100% Real Database Stats)
// ============================================================================

export async function getStaffResponseMonitoring(params: {
  role: string;
  departmentId?: string | null;
  filter?: string;
}): Promise<ResponseRequestView[]> {
  await ensureExt05Schema();
  const rows = await prisma.$queryRaw<any[]>`
    SELECT * FROM "citizen_response_requests"
    ORDER BY
      CASE WHEN "is_urgent" = TRUE AND "status" <> 'CITIZEN_RESPONDED' THEN 0
           WHEN "status" = 'HUMAN_ATTENTION_REQUIRED' THEN 1
           WHEN "status" = 'RESPONSE_PENDING' THEN 2
           WHEN "status" = 'REMINDER_SENT' THEN 3
           ELSE 4 END,
      "requested_at" DESC
    LIMIT 150
  `;
  const hydrated = await hydrateResponseRequests(rows, true);
  const scoped =
    (params.role === 'FIELD_OFFICER' || params.role === 'DEPARTMENT_SUPERVISOR') && params.departmentId
      ? hydrated.filter((h) => h.department_id === params.departmentId)
      : hydrated;

  const f = (params.filter || 'ALL').toUpperCase();
  if (f === 'RESPONSE_PENDING') return scoped.filter((h) => h.status === 'RESPONSE_PENDING');
  if (f === 'REMINDER_SENT') return scoped.filter((h) => h.status === 'REMINDER_SENT');
  if (f === 'HUMAN_ATTENTION_REQUIRED') return scoped.filter((h) => h.status === 'HUMAN_ATTENTION_REQUIRED');
  if (f === 'URGENT') return scoped.filter((h) => h.is_urgent && h.status !== 'CITIZEN_RESPONDED');
  return scoped;
}

export async function getAdminExt05Stats() {
  await ensureExt05Schema();
  const [draftRows, reqRows, remRows, policy] = await Promise.all([
    prisma.$queryRaw<Array<{ cnt: number }>>`SELECT COUNT(*)::int AS cnt FROM "complaint_drafts" WHERE "status" = 'DRAFT'`,
    prisma.$queryRaw<any[]>`SELECT "status", "is_urgent", "reminder_count" FROM "citizen_response_requests"`,
    prisma.$queryRaw<Array<{ cnt: number }>>`SELECT COUNT(*)::int AS cnt FROM "citizen_reminder_logs" WHERE "delivery_status" IN ('SENT', 'DELIVERED')`,
    getResponsePolicy(),
  ]);

  let awaitingResponses = 0;
  let remindersSentStatus = 0;
  let humanAttention = 0;
  let urgentHumanAttention = 0;
  let repeatedMissing = 0;

  for (const r of reqRows) {
    const st = String(r.status);
    if (st === 'RESPONSE_PENDING' || st === 'REMINDER_SENT') awaitingResponses++;
    if (st === 'REMINDER_SENT') remindersSentStatus++;
    if (st === 'HUMAN_ATTENTION_REQUIRED') humanAttention++;
    if (Boolean(r.is_urgent) && st !== 'CITIZEN_RESPONDED' && (st === 'HUMAN_ATTENTION_REQUIRED' || Number(r.reminder_count || 0) >= 1)) {
      urgentHumanAttention++;
    }
    if (Number(r.reminder_count || 0) >= 2 && st !== 'CITIZEN_RESPONDED') repeatedMissing++;
  }

  return {
    unfinishedDrafts: Number(draftRows[0]?.cnt || 0),
    awaitingCitizenResponses: awaitingResponses,
    reminderSentCases: remindersSentStatus,
    humanAttentionCases: humanAttention,
    urgentCasesRequiringAttention: urgentHumanAttention,
    totalRemindersSent: Number(remRows[0]?.cnt || 0),
    repeatedMissingResponses: repeatedMissing,
    policy,
  };
}
