// JanSahayak AI - Read-Only Neon Live Excel Snapshot Exporter
// Flow: website <-> Neon PostgreSQL (single source of truth) -> in-memory .xlsx snapshot.
// Never overwrites JanSahayak_AI_Master_Template.xlsx; never reads SQLite/JSON/CSV/mock fallbacks.
// Stops with HTTP 503 if DATABASE_URL is not a Neon PostgreSQL host (*.neon.tech).

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs-hardened';
import { prisma, isPostgresProvider } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';
import {
  DATA_TYPES_SHEET_NAME,
  EXCEL_COLUMNS,
  EXCEL_HEADERS,
  MASTER_SHEET_NAME,
  neutralizeFormulaCellText,
  type ExcelStatus,
} from './schema';

export const EXPORT_DATA_ORIGIN = 'NEON_LIVE_EXPORT';
export const REDACTED_SENSITIVE = '[REDACTED - SENSITIVE]';
export const REDACTED_IDENTITY = '[REDACTED - IDENTITY PROTECTED]';
export const REDACTED_UNLINKED = '[REDACTED - UNLINKED]';
export const EXPORT_TIMEZONE = 'Asia/Kolkata';

const BATCH_SIZE = 500;
const EXCEL_MAX_CELL_TEXT = 32000;
const TEMPLATE_FILE_NAME = 'JanSahayak_AI_Master_Template.xlsx';

// Only department codes with a strictly unique 1:1 mapping in fk-resolver.ts MASTER_DEPT_TO_CODE
// + CATEGORY_ID_DEPT_OVERRIDE are mapped automatically when original_department_id is not stored.
// PWD (D001,D008,D012,D019), SWM (D003,D014), SAN (D004 + C008/D003), GENERAL (11 codes) stay blank unless stored.
const UNAMBIGUOUS_DEPT_CODE_TO_D: Record<string, string> = {
  WTR: 'D002',
  ELE: 'D005',
};

// Deterministic exact label -> GrievanceCategoryMaster category_id mapping
// for legacy seed labels and UI category slugs (never fuzzy guesses 'other' or 'corruption & bribery').
const CATEGORY_LABEL_TO_MASTER_ID: Record<string, string> = {
  'road damage or pothole': 'C001',
  road: 'C001',
  'water pipeline leakage': 'C003',
  'no water supply': 'C004',
  water: 'C004',
  'garbage not collected': 'C006',
  garbage_collection: 'C006',
  garbage: 'C006',
  'illegal garbage dumping': 'C007',
  'overflowing garbage bin': 'C007',
  'drain blockage': 'C008',
  'wastewater overflow': 'C008',
  drainage: 'C008',
  'streetlight not working': 'C009',
  streetlight: 'C009',
  'dangerous or leaning electrical pole': 'C010',
  health: 'C011',
  property_tax: 'C013',
  encroachment: 'C016',
  garden: 'C016',
  stray: 'C024',
};

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1F4E78' },
};

const HEADER_FONT: Partial<ExcelJS.Font> = {
  name: 'Arial',
  bold: true,
  color: { argb: 'FFFFFFFF' },
};

export class NonNeonDatabaseError extends Error {
  status = 503;
  constructor(message = 'Live Excel export requires an active Neon PostgreSQL database connection.') {
    super(message);
    this.name = 'NonNeonDatabaseError';
  }
}

export class ForbiddenExportError extends Error {
  status = 403;
  constructor(message = 'Live Excel export is restricted to authenticated ADMIN users.') {
    super(message);
    this.name = 'ForbiddenExportError';
  }
}

export function assertNeonDatabase(): void {
  if (!isPostgresProvider()) {
    throw new NonNeonDatabaseError('Live Excel export blocked: DATABASE_URL is not PostgreSQL (Neon required).');
  }
  const raw = (process.env.DATABASE_URL || '').trim();
  let hostname = '';
  try {
    hostname = new URL(raw).hostname.toLowerCase();
  } catch {
    throw new NonNeonDatabaseError('Live Excel export blocked: DATABASE_URL is invalid.');
  }
  if (!hostname.endsWith('.neon.tech')) {
    throw new NonNeonDatabaseError('Live Excel export blocked: active database host is not Neon PostgreSQL.');
  }
}

function safeJsonParse(raw: string | null | undefined): Record<string, any> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, any>) : null;
  } catch {
    return null;
  }
}

function getIstParts(value: Date | string | null | undefined): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: EXPORT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const map: Record<string, number> = {};
  for (const part of fmt.formatToParts(d)) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour,
    minute: map.minute,
    second: map.second,
  };
}

function toIstExcelDate(value: Date | string | null | undefined): Date | null {
  const p = getIstParts(value);
  if (!p) return null;
  return new Date(Date.UTC(p.year, p.month - 1, p.day));
}

function formatIstTimestamp(value: Date | string | null | undefined): string {
  const p = getIstParts(value);
  if (!p) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(p.day)}-${pad(p.month)}-${p.year} ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)} IST`;
}

function formatFilenameTimestamp(value: Date): string {
  const p = getIstParts(value)!;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}${pad(p.month)}${pad(p.day)}-${pad(p.hour)}${pad(p.minute)}-IST`;
}

function safeTextCell(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value);
  if (s === '') return null;
  return neutralizeFormulaCellText(s);
}

function mapPrismaStatusToExcel(status: string): ExcelStatus | '' {
  switch (String(status || '').toUpperCase()) {
    case 'DRAFT':
    case 'REGISTERED':
    case 'WAITING_FOR_CITIZEN_INFORMATION':
      return 'Submitted';
    case 'TRIAGED':
    case 'ASSIGNED':
    case 'INSPECTION_PENDING':
    case 'ACTION_PLANNED':
    case 'APPROVAL_PENDING':
    case 'WORK_ASSIGNED':
    case 'VERIFICATION_PENDING':
    case 'HUMAN_REVIEW_REQUIRED':
    case 'ESCALATED':
    case 'WAITING_FOR_EXTERNAL_AGENCY':
    case 'DUPLICATE_RELATED':
    case 'REOPENED':
      return 'In Progress';
    case 'RESOLUTION_REPORTED':
    case 'CITIZEN_NOTIFIED':
      return 'Resolved';
    case 'CLOSED':
    case 'CANCELLED_WITH_REASON':
      return 'Closed';
    default:
      return '';
  }
}

async function fetchAllBatched<T extends { id: string | number }>(
  delegate: { findMany: (args: any) => Promise<T[]> },
  args: { select: any; orderBy: any; where?: any },
  batchSize = BATCH_SIZE
): Promise<T[]> {
  const out: T[] = [];
  let cursorId: string | number | null = null;
  for (;;) {
    const query: any = {
      select: args.select,
      orderBy: args.orderBy,
      take: batchSize,
      ...(args.where ? { where: args.where } : {}),
      ...(cursorId !== null ? { cursor: { id: cursorId }, skip: 1 } : {}),
    };
    const chunk = await delegate.findMany(query);
    if (chunk.length === 0) break;
    out.push(...chunk);
    cursorId = chunk[chunk.length - 1].id;
    if (chunk.length < batchSize) break;
  }
  return out;
}

function compactMasterValidations(ws: ExcelJS.Worksheet, lastDataRow: number): void {
  const endRow = Math.max(5000, lastDataRow);
  const dv = (ws as any).dataValidations;
  // Clear expanded per-cell map created by ExcelJS on load; rewrite original 10 compact range rules.
  dv.model = {};

  const dateRule = {
    type: 'date',
    allowBlank: true,
    operator: 'greaterThan',
    formulae: [new Date(Date.UTC(2000, 0, 1))],
    showInputMessage: false,
    showErrorMessage: true,
    error: 'Enter a valid value: DD-MM-YYYY',
  };
  const priorityRule = {
    type: 'list',
    allowBlank: true,
    formulae: ['"LOW,MEDIUM,HIGH,CRITICAL"'],
    showInputMessage: false,
    showErrorMessage: true,
    error: 'Enter a valid value: LOW / MEDIUM / HIGH / CRITICAL',
  };
  const wholeRule = {
    type: 'whole',
    allowBlank: true,
    operator: 'greaterThanOrEqual',
    formulae: [0],
    showInputMessage: false,
    showErrorMessage: true,
    error: 'Enter a valid value: 0 or more',
  };
  const boolRule = {
    type: 'list',
    allowBlank: true,
    formulae: ['"TRUE,FALSE"'],
    showInputMessage: false,
    showErrorMessage: true,
    error: 'Enter a valid value: TRUE / FALSE',
  };

  dv.add(`B2:B${endRow}`, dateRule);
  dv.add(`M2:M${endRow}`, priorityRule);
  dv.add(`N2:N${endRow}`, priorityRule);
  dv.add(`O2:O${endRow}`, wholeRule);
  dv.add(`P2:P${endRow}`, boolRule);
  dv.add(`Q2:Q${endRow}`, boolRule);
  dv.add(`R2:R${endRow}`, boolRule);
  dv.add(`T2:T${endRow}`, dateRule);
  dv.add(`W2:W${endRow}`, boolRule);
  dv.add(`AE2:AE${endRow}`, boolRule);
}

interface ExtraSheetColumn {
  header: string;
  key: string;
  width: number;
  wrap?: boolean;
}

function colNumberToLetter(colNum: number): string {
  let n = colNum;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function addStyledSheet(
  wb: ExcelJS.Workbook,
  name: string,
  columns: ExtraSheetColumn[],
  rows: Array<Record<string, unknown>>
): void {
  const ws = wb.addWorksheet(name, {
    views: [{ state: 'frozen', xSplit: 0, ySplit: 1, topLeftCell: 'A2', activeCell: 'A1' }],
  });
  ws.columns = columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
    style: { numFmt: '@' },
  }));

  const headerRow = ws.getRow(1);
  columns.forEach((c, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = c.header;
    cell.font = HEADER_FONT;
    cell.fill = HEADER_FILL;
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
  headerRow.height = 24;
  headerRow.commit();

  for (let i = 0; i < rows.length; i++) {
    const r = ws.getRow(i + 2);
    const data = rows[i];
    columns.forEach((c, idx) => {
      const cell = r.getCell(idx + 1);
      const raw = data[c.key];
      if (raw === null || raw === undefined || raw === '') {
        cell.value = null;
      } else if (typeof raw === 'number' && Number.isFinite(raw)) {
        cell.value = raw;
        cell.numFmt = Number.isInteger(raw) ? '0' : '0.00';
      } else {
        cell.value = neutralizeFormulaCellText(String(raw));
        cell.numFmt = '@';
      }
      if (c.wrap) {
        cell.alignment = { vertical: 'top', wrapText: true };
      }
    });
    r.commit();
  }

  const lastCol = colNumberToLetter(columns.length);
  ws.autoFilter = `A1:${lastCol}1`;
}

export interface LiveExcelSnapshotResult {
  buffer: Buffer;
  fileName: string;
  exportId: string;
  exportedAtIso: string;
  rowCounts: Record<string, number>;
}

export async function generateLiveExcelSnapshot(
  adminUser: { id: string; name: string; role: string }
): Promise<LiveExcelSnapshotResult> {
  if (!adminUser || adminUser.role !== 'ADMIN') {
    throw new ForbiddenExportError();
  }
  assertNeonDatabase();

  const templatePath = path.join(process.cwd(), TEMPLATE_FILE_NAME);
  if (!fs.existsSync(templatePath)) {
    throw new Error(`Base Excel template '${TEMPLATE_FILE_NAME}' not found on server.`);
  }
  const templateBytes = fs.readFileSync(templatePath);

  const exportNow = new Date();
  const exportId = `EXP-${formatFilenameTimestamp(exportNow)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  // 1. Consistent read-only snapshot transaction across all exported tables (batched, no join multiplication)
  // Cast isolationLevel so this module also type-checks when the SQLite test Prisma client is active;
  // assertNeonDatabase() above guarantees runtime execution only on Neon PostgreSQL.
  const txOpts: { timeout: number; isolationLevel: any } = {
    isolationLevel: 'RepeatableRead',
    timeout: 60000,
  };
  const snapshot = await prisma.$transaction(
    async (rawTx: any) => {
      const tx: any = rawTx;
      // Enforce read-only MVCC transaction on PostgreSQL/Neon
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');

      const [
        departments,
        zones,
        officers,
        users,
        categoryMasters,
        departmentDirectories,
        complaints,
        resolutionReports,
        assignments,
        statusHistories,
        approvals,
        inspections,
        humanReviews,
        feedbacks,
        upvotes,
        evidenceRows,
        escalationEvents,
        workOrders,
        policyActivationLogs,
        activePolicySnapshot,
        intakeFollowupEvents,
      ] = await Promise.all([
        tx.department.findMany({
          select: {
            id: true,
            code: true,
            name: true,
            description: true,
            is_active: true,
            officer_name: true,
            verified_at: true,
            created_at: true,
            updated_at: true,
          },
          orderBy: { code: 'asc' },
        }),
        tx.departmentZone.findMany({
          select: { id: true, zone_code: true },
          orderBy: { zone_code: 'asc' },
        }),
        tx.officer.findMany({
          select: {
            id: true,
            user_id: true,
            department_id: true,
            designation: true,
            employee_id: true,
            badge_no: true,
            is_available: true,
            verified_at: true,
            created_at: true,
            updated_at: true,
          },
          orderBy: { employee_id: 'asc' },
        }),
        fetchAllBatched(tx.user, {
          select: { id: true, name: true, email: true, phone: true, role: true },
          orderBy: [{ id: 'asc' }],
        }),
        tx.grievanceCategoryMaster.findMany({
          orderBy: { category_id: 'asc' },
        }),
        tx.departmentDirectory.findMany({
          orderBy: { department_id: 'asc' },
        }),
        fetchAllBatched(tx.complaint, {
          select: {
            id: true,
            complaint_id: true,
            citizen_id: true,
            original_text: true,
            language: true,
            category: true,
            subcategory: true,
            description: true,
            location: true,
            latitude: true,
            longitude: true,
            affected_population: true,
            created_by: true,
            root_incident_id: true,
            urgency: true,
            priority: true,
            status: true,
            department_id: true,
            zone_id: true,
            assigned_officer_id: true,
            sensitive_flag: true,
            identity_protection_flag: true,
            needs_officer: true,
            legacy_upvote_offset: true,
            confidence_score: true,
            reopen_count: true,
            ai_extracted_json: true,
            auto_resolve_verdict_json: true,
            sla_deadline: true,
            taluka: true,
            category_master_id: true,
            master_department_id: true,
            master_department_name: true,
            policy_version: true,
            effective_sla_days: true,
            previous_deadline: true,
            review_reason: true,
            answers_json: true,
            missing_fields_json: true,
            evidence_mode: true,
            escalation_level: true,
            escalation_deadline: true,
            human_intervention_required: true,
            awaiting_citizen_reply_since: true,
            created_at: true,
            updated_at: true,
          },
          orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        }),
        fetchAllBatched(tx.resolutionReport, {
          select: {
            id: true,
            complaint_id: true,
            actions_taken: true,
            completion_date: true,
            is_verified: true,
            created_at: true,
          },
          orderBy: [{ completion_date: 'asc' }, { id: 'asc' }],
        }),
        fetchAllBatched(tx.complaintAssignment, {
          select: {
            id: true,
            complaint_id: true,
            assigned_to_user_id: true,
            assigned_by_user_id: true,
            role: true,
            notes: true,
            created_at: true,
            updated_at: true,
          },
          orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        }),
        fetchAllBatched(tx.complaintStatusHistory, {
          select: {
            id: true,
            complaint_id: true,
            from_status: true,
            to_status: true,
            changed_by_id: true,
            remarks: true,
            created_at: true,
          },
          orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        }),
        fetchAllBatched(tx.approval, {
          select: {
            id: true,
            complaint_id: true,
            approver_id: true,
            approval_type: true,
            status: true,
            comments: true,
            approved_at: true,
            created_at: true,
          },
          orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        }),
        fetchAllBatched(tx.inspectionReport, {
          select: {
            id: true,
            complaint_id: true,
            inspector_id: true,
            inspection_date: true,
            findings: true,
            estimated_cost: true,
            recommended_action: true,
            location_verified: true,
            problem_confirmed: true,
            severity: true,
            required_work: true,
            materials_required: true,
            notes: true,
            is_verified: true,
            created_at: true,
            updated_at: true,
          },
          orderBy: [{ inspection_date: 'asc' }, { id: 'asc' }],
        }),
        fetchAllBatched(tx.humanReview, {
          select: {
            id: true,
            complaint_id: true,
            reviewer_id: true,
            status: true,
            review_reason: true,
            findings: true,
            recommendation: true,
            reviewed_at: true,
            created_at: true,
          },
          orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        }),
        fetchAllBatched(tx.citizenFeedback, {
          select: {
            id: true,
            grievance_id: true,
            complaint_id: true,
            citizen_name: true,
            rating: true,
            comment: true,
            reopened: true,
            created_at: true,
          },
          orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        }),
        fetchAllBatched(tx.complaintUpvote, {
          select: {
            id: true,
            complaint_id: true,
            user_id: true,
            created_at: true,
          },
          orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        }),
        fetchAllBatched(tx.complaintEvidence, {
          select: {
            id: true,
            complaint_id: true,
            file_url: true,
            file_type: true,
            caption: true,
            uploaded_by_id: true,
            is_internal: true,
            created_at: true,
          },
          orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        }),
        fetchAllBatched(tx.complaintEscalationEvent, {
          select: {
            id: true,
            complaint_id: true,
            trigger_key: true,
            trigger_type: true,
            from_level: true,
            to_level: true,
            new_owner_role: true,
            new_owner_name: true,
            previous_deadline: true,
            new_deadline: true,
            escalation_hours_used: true,
            reason: true,
            simulated_now: true,
            created_at: true,
          },
          orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        }),
        fetchAllBatched(tx.workOrder, {
          select: {
            id: true,
            complaint_id: true,
            order_code: true,
            contractor_or_crew: true,
            description: true,
            scheduled_start: true,
            scheduled_end: true,
            status: true,
            idempotency_key: true,
            action_key: true,
            policy_version_tag: true,
            is_active: true,
            superseded_by_id: true,
            superseded_at: true,
            superseded_reason: true,
            created_at: true,
            updated_at: true,
          },
          orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        }),
        fetchAllBatched(tx.policyActivationLog, {
          select: {
            id: true,
            attempted_version: true,
            source_label: true,
            status: true,
            errors_json: true,
            affected_open_cases: true,
            created_work_orders: true,
            skipped_work_orders: true,
            actor_name: true,
            summary: true,
            created_at: true,
          },
          orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        }),
        tx.policySnapshot.findFirst({
          where: { is_active: true },
          orderBy: { activated_at: 'desc' },
          select: { version_label: true },
        }),
        tx.complaintEvent.findMany({
          where: { event_type: 'INTAKE_FOLLOWUP_REQUESTED' },
          select: { complaint_id: true },
        }),
      ]);

      return {
        departments,
        zones,
        officers,
        users,
        categoryMasters,
        departmentDirectories,
        complaints,
        resolutionReports,
        assignments,
        statusHistories,
        approvals,
        inspections,
        humanReviews,
        feedbacks,
        upvotes,
        evidenceRows,
        escalationEvents,
        workOrders,
        policyActivationLogs,
        activePolicySnapshot,
        intakeFollowupEvents,
      };
    },
    txOpts
  );

  // 2. Build deterministic in-memory lookup maps (zero N+1 queries)
  const deptById = new Map<string, any>(snapshot.departments.map((d: any) => [d.id, d]));
  const zoneById = new Map<string, any>(snapshot.zones.map((z: any) => [z.id, z]));
  const userById = new Map<string, any>(snapshot.users.map((u: any) => [u.id, u]));
  const catMasterById = new Map<string, any>(
    snapshot.categoryMasters.map((c: any) => [c.category_id.toUpperCase(), c])
  );
  const deptDirById = new Map<string, any>(
    snapshot.departmentDirectories.map((d: any) => [d.department_id.toUpperCase(), d])
  );

  // Only match subcategory when strictly unique across GrievanceCategoryMaster
  const subcatCounts = new Map<string, string[]>();
  for (const cm of snapshot.categoryMasters) {
    const k = cm.subcategory.trim().toLowerCase();
    if (!k) continue;
    const list = subcatCounts.get(k) || [];
    list.push(cm.category_id);
    subcatCounts.set(k, list);
  }
  const uniqueSubcatToId = new Map<string, string>();
  for (const [k, ids] of Array.from(subcatCounts.entries())) {
    if (ids.length === 1) uniqueSubcatToId.set(k, ids[0]);
  }

  // Known talukas derived strictly from DepartmentDirectory.jurisdiction_mapping in Neon
  const knownTalukas = new Map<string, string>();
  for (const dd of snapshot.departmentDirectories) {
    const raw = String(dd.jurisdiction_mapping || '');
    const afterColon = raw.includes(':') ? raw.slice(raw.indexOf(':') + 1) : raw;
    for (const part of afterColon.split(';')) {
      const cleaned = part.trim();
      if (cleaned) knownTalukas.set(cleaned.toLowerCase(), cleaned);
    }
  }

  // Latest ResolutionReport per complaint (ordered ASC so later entries overwrite earlier)
  const latestResByComplaintId = new Map<string, any>();
  for (const r of snapshot.resolutionReports as any[]) {
    latestResByComplaintId.set(r.complaint_id, r);
  }

  // Upvote count per complaint
  const upvoteCountByComplaintId = new Map<string, number>();
  for (const u of snapshot.upvotes as any[]) {
    upvoteCountByComplaintId.set(u.complaint_id, (upvoteCountByComplaintId.get(u.complaint_id) || 0) + 1);
  }

  // Latest linked feedback per complaint
  const latestFbByComplaintId = new Map<string, any>();
  for (const f of snapshot.feedbacks as any[]) {
    if (f.complaint_id) latestFbByComplaintId.set(f.complaint_id, f);
  }

  // Follow-up events count per complaint
  const followupCountByComplaintId = new Map<string, number>();
  for (const ev of (snapshot.intakeFollowupEvents || []) as any[]) {
    followupCountByComplaintId.set(ev.complaint_id, (followupCountByComplaintId.get(ev.complaint_id) || 0) + 1);
  }

  // Strict approved privacy policy (Step 1):
  // - Mask ALL sensitive and identity-protected rows (whole free-text, names, categories, locations, child rows)
  //   on EVERY Excel sheet, including for ADMIN.
  // - Remove ALL citizen names, phones, and emails from EVERY export (including normal rows).
  // - Mask unlinked feedback rows with [REDACTED - UNLINKED].
  // - Never export passwords, password_hash, verification tokens, token hashes, or API keys.
  const isSyntheticInvalidEmail = (val: string | null | undefined): boolean =>
    Boolean(val && /\.invalid\s*$/i.test(String(val).trim()));

  const resolveCategoryIdForComplaint = (c: any, meta: Record<string, any> | null): string => {
    const firstClassCatId = String(c.category_master_id || '').trim().toUpperCase();
    if (firstClassCatId && catMasterById.has(firstClassCatId)) return firstClassCatId;
    const storedCatId = String(meta?.original_category_id || '').trim().toUpperCase();
    if (storedCatId && catMasterById.has(storedCatId)) return storedCatId;
    if (c.subcategory) {
      const subHit = uniqueSubcatToId.get(c.subcategory.trim().toLowerCase());
      if (subHit) return subHit;
    }
    if (c.category) {
      const labelHit = CATEGORY_LABEL_TO_MASTER_ID[String(c.category).trim().toLowerCase()];
      if (labelHit && catMasterById.has(labelHit)) return labelHit;
    }
    return '';
  };

  const userRoleById = new Map<string, string>(snapshot.users.map((u: any) => [u.id, String(u.role || '')]));
  const nonCitizenName = (userId: string | null | undefined): string | null => {
    if (!userId) return null;
    if (userRoleById.get(userId) === 'CITIZEN') return null;
    return userById.get(userId)?.name || null;
  };
  const safeActorId = (userId: string | null | undefined): string | null => {
    if (!userId) return null;
    if (userRoleById.get(userId) === 'CITIZEN') return '[REDACTED]';
    return userId;
  };

  const complaintById = new Map<string, any>((snapshot.complaints as any[]).map((c: any) => [c.id, c]));
  const scrubForComplaint = (complaintId: string | null | undefined, raw: string | null | undefined): string | null => {
    if (!raw) return null;
    let s = SecurityGuard.redactPiiText(String(raw));
    const comp = complaintId ? complaintById.get(complaintId) : null;
    const citizen = comp ? userById.get(comp.citizen_id) : null;
    if (citizen?.name && citizen.name.trim().length >= 3) {
      s = s.split(citizen.name.trim()).join('[REDACTED]');
    }
    return s;
  };

  const sanitizeAnswersForNormalExport = (
    complaintId: string,
    rawAnswers: string | null | undefined
  ): string | null => {
    if (!rawAnswers || !String(rawAnswers).trim()) return null;
    try {
      const parsed = JSON.parse(String(rawAnswers));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return scrubForComplaint(complaintId, String(rawAnswers));
      }
      const cleanVal = (v: unknown, key: string): unknown => {
        if (/citizen|name|phone|email|mobile|contact/i.test(key)) return '[REDACTED]';
        if (typeof v === 'string') return scrubForComplaint(complaintId, v) ?? '';
        if (Array.isArray(v)) return v.map((x) => cleanVal(x, key));
        if (v && typeof v === 'object') {
          return Object.fromEntries(
            Object.entries(v as Record<string, unknown>).map(([k, val]) => [k, cleanVal(val, k)])
          );
        }
        return v;
      };
      return JSON.stringify(cleanVal(parsed, ''));
    } catch {
      return '[REDACTED - INVALID_JSON]';
    }
  };

  const complaintInfoById = new Map<
    string,
    { grievance_id: string; isMasked: boolean; isIdentity: boolean; redactToken: string }
  >();
  for (const c of snapshot.complaints as any[]) {
    const meta = safeJsonParse(c.ai_extracted_json);
    const resolvedCatId = resolveCategoryIdForComplaint(c, meta);
    const catRef = resolvedCatId ? catMasterById.get(resolvedCatId) || null : null;
    const isIdentity = Boolean(
      c.identity_protection_flag || catRef?.identity_hiding || meta?.policy_identity_hiding
    );
    const isSensitive = Boolean(c.sensitive_flag || catRef?.sensitive || meta?.policy_sensitive);
    const isMasked = Boolean(isSensitive || isIdentity);
    complaintInfoById.set(c.id, {
      grievance_id: c.complaint_id,
      isMasked,
      isIdentity,
      redactToken: isIdentity ? REDACTED_IDENTITY : REDACTED_SENSITIVE,
    });
  }

  // 3. Load existing JanSahayak_AI_Master_Template.xlsx directly into memory (never write back to it)
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(templateBytes as any);
  wb.creator = 'JanSahayak AI';
  wb.modified = exportNow;

  const wsMaster = wb.getWorksheet(MASTER_SHEET_NAME);
  if (!wsMaster) {
    throw new Error(`Base template missing sheet '${MASTER_SHEET_NAME}'.`);
  }
  if (!wb.getWorksheet(DATA_TYPES_SHEET_NAME)) {
    throw new Error(`Base template missing sheet '${DATA_TYPES_SHEET_NAME}'.`);
  }

  // Confirm header row intact (33 columns)
  for (let i = 0; i < EXCEL_HEADERS.length; i++) {
    const val = String(wsMaster.getRow(1).getCell(i + 1).value || '').trim();
    if (val !== EXCEL_HEADERS[i]) {
      throw new Error(`Base template header mismatch at column ${i + 1}: expected '${EXCEL_HEADERS[i]}', found '${val}'.`);
    }
  }

  const colSpecByKey = new Map(EXCEL_COLUMNS.map((c) => [c.key, c]));

  const complaintMetaRows: Array<Record<string, unknown>> = [];
  const policyStateRows: Array<Record<string, unknown>> = [];
  const intakeAnswerRows: Array<Record<string, unknown>> = [];

  (snapshot.complaints as any[]).forEach((c: any, idx: number) => {
    const citizen = userById.get(c.citizen_id) || null;
    const dept = deptById.get(c.department_id) || null;
    const zone = c.zone_id ? zoneById.get(c.zone_id) || null : null;
    const meta = safeJsonParse(c.ai_extracted_json);
    const verdict = safeJsonParse(c.auto_resolve_verdict_json);
    const latestRes = latestResByComplaintId.get(c.id) || null;
    const latestFb = latestFbByComplaintId.get(c.id) || null;
    const maskInfo = complaintInfoById.get(c.id)!;
    const isMasked = maskInfo.isMasked;
    const redactToken = maskInfo.redactToken;

    // Reliably resolve category_id from GrievanceCategoryMaster:
    // 1) stored category_master_id or original_category_id, 2) unique exact subcategory match,
    // 3) exact deterministic UI/seed category label match (never fuzzy-guesses 'other'/bribery).
    const resolvedCatId = resolveCategoryIdForComplaint(c, meta);
    const storedCatId = String(c.category_master_id || meta?.original_category_id || '').trim().toUpperCase();
    const catRef = resolvedCatId ? catMasterById.get(resolvedCatId) || null : null;

    // Statutory 4 policy master columns: sensitive, identity_hiding, default_priority, auto_resolution_allowed
    const effectiveSensitive = Boolean(c.sensitive_flag || catRef?.sensitive || meta?.policy_sensitive);
    const effectiveIdentityHiding = Boolean(
      c.identity_protection_flag || catRef?.identity_hiding || meta?.policy_identity_hiding
    );
    const effectiveDefaultPriority =
      catRef?.default_priority ||
      (meta?.policy_default_priority ? String(meta.policy_default_priority).toUpperCase() : null) ||
      (effectiveSensitive || effectiveIdentityHiding ? 'CRITICAL' : null);
    const effectiveAutoResolutionAllowed =
      effectiveSensitive || effectiveIdentityHiding
        ? 'FALSE'
        : catRef
        ? catRef.auto_resolution_allowed
          ? 'TRUE'
          : 'FALSE'
        : typeof meta?.policy_auto_resolution_allowed === 'boolean'
        ? meta.policy_auto_resolution_allowed
          ? 'TRUE'
          : 'FALSE'
        : null;

    // Reliably resolve department_id (D001..D028):
    // Use stored master_department_id or original_department_id or direct D001..D028 code where present;
    // else ONLY map strictly 1:1 legacy codes (WTR->D002, ELE->D005).
    // Ambiguous legacy codes (PWD, SWM, SAN, GENERAL) stay BLANK unless stored explicitly.
    let resolvedDeptId = '';
    const firstClassDeptId = String(c.master_department_id || '').trim().toUpperCase();
    const storedDeptId = String(meta?.original_department_id || '').trim().toUpperCase();
    const directCode = String(dept?.code || '').trim().toUpperCase();
    if (firstClassDeptId && deptDirById.has(firstClassDeptId)) {
      resolvedDeptId = firstClassDeptId;
    } else if (storedDeptId && deptDirById.has(storedDeptId)) {
      resolvedDeptId = storedDeptId;
    } else if (/^D\d{3}$/.test(directCode) && deptDirById.has(directCode)) {
      resolvedDeptId = directCode;
    } else if (storedCatId === 'C008' && deptDirById.has('D003')) {
      resolvedDeptId = 'D003';
    } else if (dept && UNAMBIGUOUS_DEPT_CODE_TO_D[dept.code]) {
      const candidate = UNAMBIGUOUS_DEPT_CODE_TO_D[dept.code];
      if (deptDirById.has(candidate)) resolvedDeptId = candidate;
    }
    const dirRef = resolvedDeptId ? deptDirById.get(resolvedDeptId) || null : null;

    // Use stored Complaint.taluka when present; otherwise ONLY assign taluka if suffix matches known DB taluka.
    let taluka = String(c.taluka || '').trim();
    if (taluka && knownTalukas.has(taluka.toLowerCase())) {
      taluka = knownTalukas.get(taluka.toLowerCase()) || taluka;
    }
    let locality = String(c.location || '').trim();
    if (locality.includes(',')) {
      const parts = locality.split(',').map((s) => s.trim()).filter(Boolean);
      const last = parts[parts.length - 1];
      const matchedTaluka = last ? knownTalukas.get(last.toLowerCase()) : undefined;
      if (!taluka && matchedTaluka) {
        taluka = matchedTaluka;
        locality = parts.slice(0, -1).join(', ');
      } else if (taluka && matchedTaluka && matchedTaluka.toLowerCase() === taluka.toLowerCase()) {
        locality = parts.slice(0, -1).join(', ');
      }
    }

    // SLA calendar days rounded UP (Math.ceil) so short sub-day SLAs (6h/12h) show 1 day, never 0.
    // Exact hours and master comparison are exposed in Complaint_Meta.
    const rawSlaMs =
      c.sla_deadline instanceof Date && c.created_at instanceof Date
        ? c.sla_deadline.getTime() - c.created_at.getTime()
        : null;
    const exactSlaHours =
      rawSlaMs !== null ? Number((rawSlaMs / 3600000).toFixed(2)) : null;
    const slaDays =
      rawSlaMs === null ? null : rawSlaMs > 0 ? Math.ceil(rawSlaMs / 86400000) : rawSlaMs === 0 ? 0 : null;
    const masterSlaDays = catRef && typeof catRef.sla_days === 'number' ? catRef.sla_days : null;
    const slaMatchesMaster =
      slaDays !== null && masterSlaDays !== null ? (slaDays === masterSlaDays ? 'TRUE' : 'FALSE') : null;

    // Resolution actor derived strictly from DB fields (else blank)
    let resolutionActor = '';
    if (meta?.resolution_actor) {
      resolutionActor = String(meta.resolution_actor).trim();
    } else if (latestRes) {
      resolutionActor = latestRes.is_verified ? 'HUMAN_OFFICER' : 'HUMAN_OFFICER';
    } else if (verdict?.approved === true && c.status === 'CLOSED') {
      resolutionActor = 'AI_SYSTEM_DEMO';
    } else if (!['CLOSED', 'RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'CANCELLED_WITH_REASON'].includes(c.status)) {
      resolutionActor = 'NOT_RESOLVED';
    }

    const aiAutoClosed = Boolean(c.status === 'CLOSED' && verdict?.approved === true);

    const rawFeedbackText = latestFb
      ? latestFb.comment
        ? `${latestFb.rating}/5 - ${latestFb.comment}`
        : `${latestFb.rating}/5`
      : meta?.citizen_feedback
      ? String(meta.citizen_feedback)
      : '';
    const feedbackText = rawFeedbackText ? SecurityGuard.redactPiiText(rawFeedbackText) : '';
    const safeDemoEmail =
      dirRef?.contact_email_demo && isSyntheticInvalidEmail(dirRef.contact_email_demo)
        ? dirRef.contact_email_demo
        : null;
    const scrubCitizenNameInText = (raw: string | null | undefined): string | null => {
      if (!raw) return null;
      let s = SecurityGuard.redactPiiText(String(raw));
      if (citizen?.name && citizen.name.trim().length >= 3) {
        s = s.split(citizen.name.trim()).join('[REDACTED]');
      }
      return s;
    };

    const rowValues: Record<string, unknown> = {
      grievance_id: c.complaint_id,
      submission_date: toIstExcelDate(c.created_at),
      complaint_text: isMasked
        ? redactToken
        : scrubCitizenNameInText(c.original_text || c.description || '') || '',
      category_id: isMasked ? redactToken : resolvedCatId || null,
      category: isMasked ? redactToken : c.category || null,
      subcategory: isMasked ? redactToken : c.subcategory || null,
      department_id: isMasked ? redactToken : resolvedDeptId || null,
      department_name: isMasked ? redactToken : dept?.name || null,
      default_assignee: isMasked ? redactToken : catRef?.default_assignee || null,
      broad_location_taluka: isMasked ? redactToken : taluka || null,
      broad_location_locality: isMasked ? redactToken : scrubCitizenNameInText(locality) || null,
      status: mapPrismaStatusToExcel(c.status) || null,
      priority: c.priority || null,
      default_priority: isMasked ? null : effectiveDefaultPriority,
      sla_days: slaDays,
      sensitive: effectiveSensitive ? 'TRUE' : 'FALSE',
      identity_hiding: effectiveIdentityHiding ? 'TRUE' : 'FALSE',
      auto_resolution_allowed: effectiveAutoResolutionAllowed,
      policy_note: isMasked ? redactToken : catRef?.policy_note || null,
      resolution_date: latestRes ? toIstExcelDate(latestRes.completion_date) : null,
      resolution_text: isMasked
        ? latestRes
          ? redactToken
          : null
        : scrubCitizenNameInText(latestRes?.actions_taken),
      resolution_actor: resolutionActor || null,
      ai_auto_closed: aiAutoClosed ? 'TRUE' : 'FALSE',
      citizen_feedback: isMasked ? (rawFeedbackText ? redactToken : null) : feedbackText || null,
      service_scope: isMasked ? redactToken : dirRef?.service_scope || null,
      jurisdiction_type: isMasked ? redactToken : dirRef?.jurisdiction_type || null,
      jurisdiction_mapping: isMasked ? redactToken : dirRef?.jurisdiction_mapping || null,
      contact_email_demo: isMasked ? redactToken : safeDemoEmail,
      contact_channel: isMasked ? redactToken : dirRef?.contact_channel || null,
      mock_webhook_id: isMasked ? redactToken : dirRef?.mock_webhook_id || null,
      is_real_contact: isMasked ? null : dirRef ? (dirRef.is_real_contact ? 'TRUE' : 'FALSE') : null,
      notes: isMasked ? redactToken : dirRef?.notes || null,
      data_origin: EXPORT_DATA_ORIGIN,
    };

    const excelRow = wsMaster.getRow(idx + 2);
    EXCEL_HEADERS.forEach((key, colIdx) => {
      const cell = excelRow.getCell(colIdx + 1);
      const spec = colSpecByKey.get(key)!;
      const val = rowValues[key];
      if (val === null || val === undefined || val === '') {
        cell.value = null;
      } else if (val instanceof Date) {
        cell.value = val;
        cell.numFmt = 'dd-mm-yyyy';
      } else if (typeof val === 'number' && Number.isFinite(val)) {
        cell.value = val;
        cell.numFmt = spec.numFmt || '0';
      } else {
        cell.value = safeTextCell(val);
        cell.numFmt = '@';
      }
    });
    excelRow.commit();

    const liveUpvotes = (upvoteCountByComplaintId.get(c.id) || 0) + (c.legacy_upvote_offset || 0);
    complaintMetaRows.push({
      id: c.id,
      grievance_id: c.complaint_id,
      raw_status: c.status,
      urgency: c.urgency,
      language: c.language,
      department_code: isMasked ? redactToken : dept?.code || null,
      zone_code: isMasked ? redactToken : zone?.zone_code || null,
      assigned_officer_id: isMasked ? redactToken : c.assigned_officer_id || null,
      needs_officer: c.needs_officer ? 'TRUE' : 'FALSE',
      reopen_count: c.reopen_count,
      upvote_count: liveUpvotes,
      confidence_score: c.confidence_score ?? null,
      exact_sla_hours: exactSlaHours,
      master_sla_days: masterSlaDays,
      sla_matches_master: slaMatchesMaster,
      sla_deadline_ist: formatIstTimestamp(c.sla_deadline),
      original_data_origin: isMasked ? redactToken : meta?.data_origin ? String(meta.data_origin) : null,
      citizen_id: isMasked ? redactToken : '[REDACTED]',
      citizen_name: null,
      citizen_phone: null,
      citizen_email: null,
      original_text: isMasked ? redactToken : scrubCitizenNameInText(c.original_text),
      description: isMasked ? redactToken : scrubCitizenNameInText(c.description),
      location: isMasked ? redactToken : scrubCitizenNameInText(c.location),
      latitude: isMasked ? null : c.latitude ?? null,
      longitude: isMasked ? null : c.longitude ?? null,
      affected_population: isMasked ? redactToken : c.affected_population || null,
      created_by: c.created_by ? (isMasked ? redactToken : '[REDACTED]') : null,
      root_incident_id: isMasked ? redactToken : c.root_incident_id || null,
      sensitive_flag: effectiveSensitive ? 'TRUE' : 'FALSE',
      identity_protection_flag: effectiveIdentityHiding ? 'TRUE' : 'FALSE',
      created_at_ist: formatIstTimestamp(c.created_at),
      updated_at_ist: formatIstTimestamp(c.updated_at),
    });

    let missingFieldsList: string[] = [];
    if (c.missing_fields_json) {
      try {
        const mf = JSON.parse(String(c.missing_fields_json));
        if (Array.isArray(mf)) missingFieldsList = mf.map((x) => String(x));
      } catch {}
    }

    const parsedAnswersObj = safeJsonParse(c.answers_json);
    const answeredFieldCount = parsedAnswersObj
      ? Object.values(parsedAnswersObj).filter((v) => v !== null && v !== undefined && v !== '').length
      : 0;
    const hasAnswersRaw = Boolean(c.answers_json && String(c.answers_json).trim() && String(c.answers_json).trim() !== '{}');

    const effectiveReviewRequired = Boolean(
      c.status === 'HUMAN_REVIEW_REQUIRED' ||
        c.review_reason ||
        effectiveSensitive ||
        effectiveIdentityHiding ||
        effectiveAutoResolutionAllowed === 'FALSE'
    );

    policyStateRows.push({
      id: c.id,
      grievance_id: c.complaint_id,
      policy_version: c.policy_version || snapshot.activePolicySnapshot?.version_label || 'V1',
      raw_status: c.status,
      category_master_id: isMasked ? redactToken : c.category_master_id || resolvedCatId || null,
      taluka: isMasked ? redactToken : taluka || null,
      master_department_id: isMasked ? redactToken : c.master_department_id || resolvedDeptId || null,
      master_department_name: isMasked ? redactToken : c.master_department_name || dirRef?.department_name || dept?.name || null,
      effective_sla_days: c.effective_sla_days ?? slaDays,
      exact_sla_hours: exactSlaHours,
      submission_at_ist: formatIstTimestamp(c.created_at),
      sla_deadline_ist: formatIstTimestamp(c.sla_deadline),
      previous_deadline_ist: formatIstTimestamp(c.previous_deadline),
      review_required: effectiveReviewRequired ? 'TRUE' : 'FALSE',
      review_reason: isMasked
        ? c.review_reason
          ? redactToken
          : null
        : c.review_reason
        ? scrubCitizenNameInText(String(c.review_reason))
        : null,
      evidence_mode: isMasked ? redactToken : c.evidence_mode || catRef?.evidence_mode || null,
      escalation_level: c.escalation_level ?? 0,
      escalation_deadline_ist: formatIstTimestamp(c.escalation_deadline),
      human_intervention_required: c.human_intervention_required ? 'TRUE' : 'FALSE',
      sensitive: effectiveSensitive ? 'TRUE' : 'FALSE',
      identity_hiding: effectiveIdentityHiding ? 'TRUE' : 'FALSE',
      missing_fields_count: missingFieldsList.length,
      missing_fields: isMasked
        ? missingFieldsList.length > 0
          ? redactToken
          : null
        : missingFieldsList.length > 0
        ? missingFieldsList.join(', ')
        : null,
    });

    intakeAnswerRows.push({
      id: c.id,
      grievance_id: c.complaint_id,
      policy_version: c.policy_version || snapshot.activePolicySnapshot?.version_label || 'V1',
      category_master_id: isMasked ? redactToken : c.category_master_id || resolvedCatId || null,
      required_fields: isMasked ? redactToken : catRef?.required_fields || null,
      has_answers: hasAnswersRaw ? 'TRUE' : 'FALSE',
      answered_field_count: answeredFieldCount,
      missing_field_count: missingFieldsList.length,
      answers_json: isMasked
        ? hasAnswersRaw
          ? redactToken
          : null
        : sanitizeAnswersForNormalExport(c.id, c.answers_json),
      missing_fields: isMasked
        ? missingFieldsList.length > 0
          ? redactToken
          : null
        : missingFieldsList.length > 0
        ? missingFieldsList.join(', ')
        : null,
      followup_events_count: followupCountByComplaintId.get(c.id) || 0,
      awaiting_citizen_reply_since_ist: formatIstTimestamp(c.awaiting_citizen_reply_since),
    });
  });

  // Compact validation rules strictly in the output workbook (never writes back to template file)
  compactMasterValidations(wsMaster, snapshot.complaints.length + 1);

  // 4. Build the extra sheets with strict masking across EVERY sheet, including for ADMIN:
  // - Sensitive & identity-protected complaints mask ALL free-text, names, IDs, locations, costs, and URLs.
  // - Normal rows omit ALL citizen names, phones, and emails and scrub embedded PII.
  // - Never exports password_hash, verification_token_hash, token_expires_at, session tokens, or API keys.
  const assignmentRows = (snapshot.assignments as any[]).map((a: any) => {
    const info = complaintInfoById.get(a.complaint_id);
    const masked = Boolean(info?.isMasked);
    const tok = info?.redactToken || REDACTED_SENSITIVE;
    return {
      id: a.id,
      complaint_id: a.complaint_id,
      grievance_id: info?.grievance_id || null,
      assigned_to_user_id: masked ? tok : safeActorId(a.assigned_to_user_id),
      assigned_to_name: masked ? tok : nonCitizenName(a.assigned_to_user_id),
      assigned_by_user_id: masked ? tok : safeActorId(a.assigned_by_user_id),
      assigned_by_name: masked ? tok : nonCitizenName(a.assigned_by_user_id),
      role: masked ? tok : a.role,
      notes: masked ? (a.notes ? tok : null) : a.notes ? SecurityGuard.redactPiiText(String(a.notes)) : null,
      created_at_ist: formatIstTimestamp(a.created_at),
      updated_at_ist: formatIstTimestamp(a.updated_at),
    };
  });

  const statusHistoryRows = (snapshot.statusHistories as any[]).map((h: any) => {
    const info = complaintInfoById.get(h.complaint_id);
    const masked = Boolean(info?.isMasked);
    const tok = info?.redactToken || REDACTED_SENSITIVE;
    return {
      id: h.id,
      complaint_id: h.complaint_id,
      grievance_id: info?.grievance_id || null,
      from_status: h.from_status,
      to_status: h.to_status,
      changed_by_id: masked ? tok : safeActorId(h.changed_by_id),
      changed_by_name: masked ? tok : nonCitizenName(h.changed_by_id),
      remarks: masked ? (h.remarks ? tok : null) : h.remarks ? SecurityGuard.redactPiiText(String(h.remarks)) : null,
      created_at_ist: formatIstTimestamp(h.created_at),
    };
  });

  const approvalRows = (snapshot.approvals as any[]).map((ap: any) => {
    const info = complaintInfoById.get(ap.complaint_id);
    const masked = Boolean(info?.isMasked);
    const tok = info?.redactToken || REDACTED_SENSITIVE;
    return {
      id: ap.id,
      complaint_id: ap.complaint_id,
      grievance_id: info?.grievance_id || null,
      approver_id: masked ? tok : safeActorId(ap.approver_id),
      approver_name: masked ? tok : nonCitizenName(ap.approver_id),
      approval_type: masked ? tok : ap.approval_type,
      status: ap.status,
      comments: masked ? (ap.comments ? tok : null) : ap.comments ? SecurityGuard.redactPiiText(String(ap.comments)) : null,
      approved_at_ist: formatIstTimestamp(ap.approved_at),
      created_at_ist: formatIstTimestamp(ap.created_at),
    };
  });

  const inspectionRows = (snapshot.inspections as any[]).map((ins: any) => {
    const info = complaintInfoById.get(ins.complaint_id);
    const masked = Boolean(info?.isMasked);
    const tok = info?.redactToken || REDACTED_SENSITIVE;
    return {
      id: ins.id,
      complaint_id: ins.complaint_id,
      grievance_id: info?.grievance_id || null,
      inspector_id: masked ? tok : safeActorId(ins.inspector_id),
      inspector_name: masked ? tok : nonCitizenName(ins.inspector_id),
      inspection_date_ist: formatIstTimestamp(ins.inspection_date),
      findings: masked ? tok : SecurityGuard.redactPiiText(String(ins.findings || '')),
      estimated_cost: masked ? null : ins.estimated_cost ?? null,
      recommended_action: masked ? tok : SecurityGuard.redactPiiText(String(ins.recommended_action || '')),
      location_verified: masked ? null : ins.location_verified ? 'TRUE' : 'FALSE',
      problem_confirmed: masked ? null : ins.problem_confirmed ? 'TRUE' : 'FALSE',
      severity: masked ? tok : ins.severity,
      required_work: masked ? (ins.required_work ? tok : null) : ins.required_work ? SecurityGuard.redactPiiText(String(ins.required_work)) : null,
      materials_required: masked ? (ins.materials_required ? tok : null) : ins.materials_required ? SecurityGuard.redactPiiText(String(ins.materials_required)) : null,
      notes: masked ? (ins.notes ? tok : null) : ins.notes ? SecurityGuard.redactPiiText(String(ins.notes)) : null,
      is_verified: ins.is_verified ? 'TRUE' : 'FALSE',
      created_at_ist: formatIstTimestamp(ins.created_at),
      updated_at_ist: formatIstTimestamp(ins.updated_at),
    };
  });

  const humanReviewRows = (snapshot.humanReviews as any[]).map((hr: any) => {
    const info = complaintInfoById.get(hr.complaint_id);
    const masked = Boolean(info?.isMasked);
    const tok = info?.redactToken || REDACTED_SENSITIVE;
    return {
      id: hr.id,
      complaint_id: hr.complaint_id,
      grievance_id: info?.grievance_id || null,
      reviewer_id: masked ? tok : safeActorId(hr.reviewer_id),
      reviewer_name: masked ? tok : nonCitizenName(hr.reviewer_id),
      status: hr.status,
      review_reason: masked ? tok : SecurityGuard.redactPiiText(String(hr.review_reason || '')),
      findings: masked ? (hr.findings ? tok : null) : hr.findings ? SecurityGuard.redactPiiText(String(hr.findings)) : null,
      recommendation: masked ? (hr.recommendation ? tok : null) : hr.recommendation ? SecurityGuard.redactPiiText(String(hr.recommendation)) : null,
      reviewed_at_ist: formatIstTimestamp(hr.reviewed_at),
      created_at_ist: formatIstTimestamp(hr.created_at),
    };
  });

  const departmentRows = (snapshot.departments as any[]).map((d: any) => ({
    id: d.id,
    code: d.code,
    name: d.name,
    description: d.description,
    is_active: d.is_active ? 'TRUE' : 'FALSE',
    officer_name: d.officer_name || null,
    contact_verified: d.verified_at ? 'TRUE' : 'FALSE',
    verified_at_ist: formatIstTimestamp(d.verified_at),
    created_at_ist: formatIstTimestamp(d.created_at),
    updated_at_ist: formatIstTimestamp(d.updated_at),
  }));

  const officerRows = (snapshot.officers as any[]).map((o: any) => {
    const u = userById.get(o.user_id);
    const d = deptById.get(o.department_id);
    return {
      id: o.id,
      user_id: o.user_id,
      name: u?.name || null,
      department_code: d?.code || null,
      designation: o.designation,
      employee_id: o.employee_id,
      badge_no: o.badge_no,
      is_available: o.is_available ? 'TRUE' : 'FALSE',
      contact_verified: o.verified_at ? 'TRUE' : 'FALSE',
      verified_at_ist: formatIstTimestamp(o.verified_at),
      created_at_ist: formatIstTimestamp(o.created_at),
      updated_at_ist: formatIstTimestamp(o.updated_at),
    };
  });

  // Mask ALL citizen names in Feedback; mask unlinked feedback rows with REDACTED_UNLINKED
  // and mask feedback linked to sensitive/identity-protected complaints.
  const feedbackRows = (snapshot.feedbacks as any[]).map((f: any) => {
    const isUnlinked = !f.complaint_id;
    const info = f.complaint_id ? complaintInfoById.get(f.complaint_id) : undefined;
    const masked = isUnlinked || Boolean(info?.isMasked);
    const tok = isUnlinked ? REDACTED_UNLINKED : info?.redactToken || REDACTED_SENSITIVE;
    return {
      id: f.id,
      grievance_id: isUnlinked ? REDACTED_UNLINKED : f.grievance_id || null,
      complaint_id: f.complaint_id || null,
      is_linked_to_complaint: isUnlinked ? 'FALSE' : 'TRUE',
      rating: masked ? null : f.rating,
      citizen_name: null,
      comment: masked
        ? f.comment
          ? tok
          : null
        : f.comment
        ? SecurityGuard.redactPiiText(String(f.comment))
        : null,
      reopened: masked ? null : f.reopened ? 'TRUE' : 'FALSE',
      created_at_ist: formatIstTimestamp(f.created_at),
    };
  });

  // Omit ALL citizen identities (names, emails, raw user IDs) from Upvotes
  const upvoteRows = (snapshot.upvotes as any[]).map((u: any) => {
    const info = complaintInfoById.get(u.complaint_id);
    const masked = Boolean(info?.isMasked);
    const tok = info?.redactToken || REDACTED_SENSITIVE;
    return {
      id: u.id,
      complaint_id: u.complaint_id,
      grievance_id: info?.grievance_id || null,
      user_id: masked ? tok : '[REDACTED]',
      user_name: null,
      user_email: null,
      created_at_ist: formatIstTimestamp(u.created_at),
    };
  });

  const evidenceSheetRows = (snapshot.evidenceRows as any[]).map((ev: any) => {
    const info = complaintInfoById.get(ev.complaint_id);
    const masked = Boolean(info?.isMasked);
    const tok = info?.redactToken || REDACTED_SENSITIVE;
    const rawUrl = String(ev.file_url || '');
    const isDataUri = /^data:/i.test(rawUrl);
    const truncated = rawUrl.length > EXCEL_MAX_CELL_TEXT;
    return {
      id: ev.id,
      complaint_id: ev.complaint_id,
      grievance_id: info?.grievance_id || null,
      file_type: masked ? tok : ev.file_type,
      file_url: masked
        ? tok
        : truncated
        ? `${rawUrl.slice(0, EXCEL_MAX_CELL_TEXT)}...[TRUNCATED:${rawUrl.length}_chars]`
        : rawUrl || null,
      is_inline_data_uri: masked ? null : isDataUri ? 'TRUE' : 'FALSE',
      raw_length: masked ? null : rawUrl.length,
      caption: masked
        ? ev.caption
          ? tok
          : null
        : ev.caption
        ? SecurityGuard.redactPiiText(String(ev.caption))
        : null,
      uploaded_by_id: masked ? tok : safeActorId(ev.uploaded_by_id),
      uploaded_by_name: masked ? tok : nonCitizenName(ev.uploaded_by_id),
      is_internal: ev.is_internal ? 'TRUE' : 'FALSE',
      created_at_ist: formatIstTimestamp(ev.created_at),
    };
  });

  const categoryPolicyMasterRows = (snapshot.categoryMasters as any[]).map((cm: any) => {
    const sens = Boolean(cm.sensitive);
    const idHide = Boolean(cm.identity_hiding);
    const autoAllowed = sens || idHide ? false : Boolean(cm.auto_resolution_allowed);
    return {
      category_id: cm.category_id,
      category: cm.category,
      subcategory: cm.subcategory,
      responsible_department_id: cm.responsible_department_id,
      responsible_department: cm.responsible_department,
      default_assignee: cm.default_assignee || null,
      sla_days: cm.sla_days,
      sensitive: sens ? 'TRUE' : 'FALSE',
      identity_hiding: idHide ? 'TRUE' : 'FALSE',
      default_priority: cm.default_priority,
      auto_resolution_allowed: autoAllowed ? 'TRUE' : 'FALSE',
      policy_note: cm.policy_note || null,
      data_origin: cm.data_origin || 'SYNTHETIC_DEMO',
    };
  });

  const escalationSheetRows = ((snapshot.escalationEvents || []) as any[]).map((ev: any) => {
    const info = complaintInfoById.get(ev.complaint_id);
    const masked = info ? info.isMasked : true;
    const tok = info?.redactToken || REDACTED_SENSITIVE;
    return {
      id: ev.id,
      complaint_id: ev.complaint_id,
      grievance_id: info?.grievance_id || null,
      trigger_key: masked ? tok : ev.trigger_key,
      trigger_type: ev.trigger_type,
      from_level: ev.from_level,
      to_level: ev.to_level,
      new_owner_role: masked ? tok : ev.new_owner_role,
      new_owner_name: masked ? tok : ev.new_owner_name,
      escalation_hours_used: ev.escalation_hours_used ?? null,
      previous_deadline_ist: formatIstTimestamp(ev.previous_deadline),
      new_deadline_ist: formatIstTimestamp(ev.new_deadline),
      reason: masked ? tok : scrubForComplaint(ev.complaint_id, String(ev.reason || '')),
      simulated_now_ist: formatIstTimestamp(ev.simulated_now),
      created_at_ist: formatIstTimestamp(ev.created_at),
    };
  });

  const workOrderSheetRows = ((snapshot.workOrders || []) as any[]).map((wo: any) => {
    const info = complaintInfoById.get(wo.complaint_id);
    const masked = info ? info.isMasked : true;
    const tok = info?.redactToken || REDACTED_SENSITIVE;
    return {
      id: wo.id,
      complaint_id: wo.complaint_id,
      grievance_id: info?.grievance_id || null,
      order_code: wo.order_code,
      policy_version_tag: wo.policy_version_tag || null,
      is_active: wo.is_active ? 'TRUE' : 'FALSE',
      status: wo.status,
      contractor_or_crew: masked ? tok : scrubForComplaint(wo.complaint_id, wo.contractor_or_crew),
      description: masked ? tok : scrubForComplaint(wo.complaint_id, wo.description),
      action_key: masked ? (wo.action_key ? tok : null) : wo.action_key || null,
      superseded_by_id: wo.superseded_by_id || null,
      superseded_at_ist: formatIstTimestamp(wo.superseded_at),
      superseded_reason: masked
        ? wo.superseded_reason
          ? tok
          : null
        : scrubForComplaint(wo.complaint_id, wo.superseded_reason),
      scheduled_start_ist: formatIstTimestamp(wo.scheduled_start),
      scheduled_end_ist: formatIstTimestamp(wo.scheduled_end),
      created_at_ist: formatIstTimestamp(wo.created_at),
      updated_at_ist: formatIstTimestamp(wo.updated_at),
    };
  });

  const policyVersionLogRows = ((snapshot.policyActivationLogs || []) as any[]).map((pl: any) => {
    const rawErrs = pl.errors_json ? SecurityGuard.redactPiiText(String(pl.errors_json)) : null;
    const safeErrs =
      rawErrs && rawErrs.length > EXCEL_MAX_CELL_TEXT
        ? `${rawErrs.slice(0, EXCEL_MAX_CELL_TEXT)}...[TRUNCATED:${rawErrs.length}_chars]`
        : rawErrs;
    return {
      id: pl.id,
      attempted_version: pl.attempted_version,
      source_label: pl.source_label ? SecurityGuard.redactPiiText(String(pl.source_label)) : null,
      status: pl.status,
      affected_open_cases: pl.affected_open_cases,
      created_work_orders: pl.created_work_orders,
      skipped_work_orders: pl.skipped_work_orders,
      actor_name: pl.actor_name ? SecurityGuard.redactPiiText(String(pl.actor_name)) : null,
      summary: pl.summary ? SecurityGuard.redactPiiText(String(pl.summary)) : null,
      errors_json: safeErrs,
      created_at_ist: formatIstTimestamp(pl.created_at),
    };
  });

  const rowCounts: Record<string, number> = {
    Master_Complaints: snapshot.complaints.length,
    Complaint_Meta: complaintMetaRows.length,
    Assignments: assignmentRows.length,
    Status_History: statusHistoryRows.length,
    Approvals: approvalRows.length,
    Inspections: inspectionRows.length,
    Human_Reviews: humanReviewRows.length,
    Departments: departmentRows.length,
    Officers: officerRows.length,
    Feedback: feedbackRows.length,
    Upvotes: upvoteRows.length,
    Evidence: evidenceSheetRows.length,
    Category_Policy_Master: categoryPolicyMasterRows.length,
    Policy_State: policyStateRows.length,
    Intake_Answers: intakeAnswerRows.length,
    Escalations: escalationSheetRows.length,
    Work_Orders: workOrderSheetRows.length,
    Policy_Version_Log: policyVersionLogRows.length,
  };

  const exportedAtIst = formatIstTimestamp(exportNow);
  const snapshotInfoRows: Array<Record<string, unknown>> = [
    { key: 'export_id', value: exportId },
    { key: 'label', value: 'READ-ONLY SNAPSHOT (NOT LIVE-SYNCED)' },
    { key: 'exported_at_ist', value: exportedAtIst },
    { key: 'timezone', value: EXPORT_TIMEZONE },
    { key: 'active_policy_version', value: snapshot.activePolicySnapshot?.version_label || 'V1' },
    { key: 'source', value: 'Neon PostgreSQL (Prisma RepeatableRead READ ONLY snapshot)' },
    { key: 'exported_by_user_id', value: adminUser.id },
    { key: 'exported_by_role', value: adminUser.role },
    { key: 'masking_mode', value: 'STRICT_PROTECTED_MASKED_NO_CITIZEN_PII' },
    { key: 'unlinked_feedback_policy', value: 'MASKED_REDACTED_UNLINKED' },
    { key: 'citizen_pii_policy', value: 'ALL_CITIZEN_NAMES_PHONES_EMAILS_OMITTED' },
    { key: 'security_warning', value: 'All sensitive/identity-protected complaints and citizen PII are masked across every sheet, including for ADMIN.' },
    { key: 'reimport_policy', value: 'BLOCKED (data_origin=NEON_LIVE_EXPORT rejected by importer)' },
    { key: 'notice', value: 'Data returns to Neon only through the validated Excel import workflow.' },
    ...Object.entries(rowCounts).map(([sheet, count]) => ({ key: `rows_${sheet}`, value: count })),
  ];

  addStyledSheet(
    wb,
    'Snapshot_Info',
    [
      { header: 'field', key: 'key', width: 32 },
      { header: 'value', key: 'value', width: 72, wrap: true },
    ],
    snapshotInfoRows
  );

  addStyledSheet(
    wb,
    'Complaint_Meta',
    [
      { header: 'id', key: 'id', width: 38 },
      { header: 'grievance_id', key: 'grievance_id', width: 20 },
      { header: 'raw_status', key: 'raw_status', width: 28 },
      { header: 'urgency', key: 'urgency', width: 14 },
      { header: 'language', key: 'language', width: 10 },
      { header: 'department_code', key: 'department_code', width: 22 },
      { header: 'zone_code', key: 'zone_code', width: 22 },
      { header: 'assigned_officer_id', key: 'assigned_officer_id', width: 38 },
      { header: 'needs_officer', key: 'needs_officer', width: 14 },
      { header: 'reopen_count', key: 'reopen_count', width: 14 },
      { header: 'upvote_count', key: 'upvote_count', width: 14 },
      { header: 'confidence_score', key: 'confidence_score', width: 16 },
      { header: 'exact_sla_hours', key: 'exact_sla_hours', width: 16 },
      { header: 'master_sla_days', key: 'master_sla_days', width: 16 },
      { header: 'sla_matches_master', key: 'sla_matches_master', width: 18 },
      { header: 'sla_deadline_ist', key: 'sla_deadline_ist', width: 24 },
      { header: 'original_data_origin', key: 'original_data_origin', width: 20 },
      { header: 'citizen_id', key: 'citizen_id', width: 38 },
      { header: 'citizen_name', key: 'citizen_name', width: 28 },
      { header: 'citizen_phone', key: 'citizen_phone', width: 18 },
      { header: 'citizen_email', key: 'citizen_email', width: 30 },
      { header: 'original_text', key: 'original_text', width: 48, wrap: true },
      { header: 'description', key: 'description', width: 48, wrap: true },
      { header: 'location', key: 'location', width: 36, wrap: true },
      { header: 'latitude', key: 'latitude', width: 14 },
      { header: 'longitude', key: 'longitude', width: 14 },
      { header: 'affected_population', key: 'affected_population', width: 22 },
      { header: 'created_by', key: 'created_by', width: 30 },
      { header: 'root_incident_id', key: 'root_incident_id', width: 38 },
      { header: 'sensitive_flag', key: 'sensitive_flag', width: 14 },
      { header: 'identity_protection_flag', key: 'identity_protection_flag', width: 24 },
      { header: 'created_at_ist', key: 'created_at_ist', width: 24 },
      { header: 'updated_at_ist', key: 'updated_at_ist', width: 24 },
    ],
    complaintMetaRows
  );

  addStyledSheet(
    wb,
    'Assignments',
    [
      { header: 'id', key: 'id', width: 38 },
      { header: 'complaint_id', key: 'complaint_id', width: 38 },
      { header: 'grievance_id', key: 'grievance_id', width: 20 },
      { header: 'assigned_to_user_id', key: 'assigned_to_user_id', width: 38 },
      { header: 'assigned_to_name', key: 'assigned_to_name', width: 28 },
      { header: 'assigned_by_user_id', key: 'assigned_by_user_id', width: 38 },
      { header: 'assigned_by_name', key: 'assigned_by_name', width: 28 },
      { header: 'role', key: 'role', width: 28 },
      { header: 'notes', key: 'notes', width: 42, wrap: true },
      { header: 'created_at_ist', key: 'created_at_ist', width: 24 },
      { header: 'updated_at_ist', key: 'updated_at_ist', width: 24 },
    ],
    assignmentRows
  );

  addStyledSheet(
    wb,
    'Status_History',
    [
      { header: 'id', key: 'id', width: 38 },
      { header: 'complaint_id', key: 'complaint_id', width: 38 },
      { header: 'grievance_id', key: 'grievance_id', width: 20 },
      { header: 'from_status', key: 'from_status', width: 26 },
      { header: 'to_status', key: 'to_status', width: 26 },
      { header: 'changed_by_id', key: 'changed_by_id', width: 38 },
      { header: 'changed_by_name', key: 'changed_by_name', width: 28 },
      { header: 'remarks', key: 'remarks', width: 46, wrap: true },
      { header: 'created_at_ist', key: 'created_at_ist', width: 24 },
    ],
    statusHistoryRows
  );

  addStyledSheet(
    wb,
    'Approvals',
    [
      { header: 'id', key: 'id', width: 38 },
      { header: 'complaint_id', key: 'complaint_id', width: 38 },
      { header: 'grievance_id', key: 'grievance_id', width: 20 },
      { header: 'approver_id', key: 'approver_id', width: 38 },
      { header: 'approver_name', key: 'approver_name', width: 28 },
      { header: 'approval_type', key: 'approval_type', width: 26 },
      { header: 'status', key: 'status', width: 16 },
      { header: 'comments', key: 'comments', width: 44, wrap: true },
      { header: 'approved_at_ist', key: 'approved_at_ist', width: 24 },
      { header: 'created_at_ist', key: 'created_at_ist', width: 24 },
    ],
    approvalRows
  );

  addStyledSheet(
    wb,
    'Inspections',
    [
      { header: 'id', key: 'id', width: 38 },
      { header: 'complaint_id', key: 'complaint_id', width: 38 },
      { header: 'grievance_id', key: 'grievance_id', width: 20 },
      { header: 'inspector_id', key: 'inspector_id', width: 38 },
      { header: 'inspector_name', key: 'inspector_name', width: 28 },
      { header: 'inspection_date_ist', key: 'inspection_date_ist', width: 24 },
      { header: 'findings', key: 'findings', width: 44, wrap: true },
      { header: 'estimated_cost', key: 'estimated_cost', width: 16 },
      { header: 'recommended_action', key: 'recommended_action', width: 38, wrap: true },
      { header: 'location_verified', key: 'location_verified', width: 16 },
      { header: 'problem_confirmed', key: 'problem_confirmed', width: 18 },
      { header: 'severity', key: 'severity', width: 14 },
      { header: 'required_work', key: 'required_work', width: 36, wrap: true },
      { header: 'materials_required', key: 'materials_required', width: 32, wrap: true },
      { header: 'notes', key: 'notes', width: 36, wrap: true },
      { header: 'is_verified', key: 'is_verified', width: 14 },
      { header: 'created_at_ist', key: 'created_at_ist', width: 24 },
      { header: 'updated_at_ist', key: 'updated_at_ist', width: 24 },
    ],
    inspectionRows
  );

  addStyledSheet(
    wb,
    'Human_Reviews',
    [
      { header: 'id', key: 'id', width: 38 },
      { header: 'complaint_id', key: 'complaint_id', width: 38 },
      { header: 'grievance_id', key: 'grievance_id', width: 20 },
      { header: 'reviewer_id', key: 'reviewer_id', width: 38 },
      { header: 'reviewer_name', key: 'reviewer_name', width: 28 },
      { header: 'status', key: 'status', width: 16 },
      { header: 'review_reason', key: 'review_reason', width: 46, wrap: true },
      { header: 'findings', key: 'findings', width: 40, wrap: true },
      { header: 'recommendation', key: 'recommendation', width: 40, wrap: true },
      { header: 'reviewed_at_ist', key: 'reviewed_at_ist', width: 24 },
      { header: 'created_at_ist', key: 'created_at_ist', width: 24 },
    ],
    humanReviewRows
  );

  addStyledSheet(
    wb,
    'Departments',
    [
      { header: 'id', key: 'id', width: 38 },
      { header: 'code', key: 'code', width: 14 },
      { header: 'name', key: 'name', width: 36 },
      { header: 'description', key: 'description', width: 44, wrap: true },
      { header: 'is_active', key: 'is_active', width: 12 },
      { header: 'officer_name', key: 'officer_name', width: 26 },
      { header: 'contact_verified', key: 'contact_verified', width: 18 },
      { header: 'verified_at_ist', key: 'verified_at_ist', width: 24 },
      { header: 'created_at_ist', key: 'created_at_ist', width: 24 },
      { header: 'updated_at_ist', key: 'updated_at_ist', width: 24 },
    ],
    departmentRows
  );

  addStyledSheet(
    wb,
    'Officers',
    [
      { header: 'id', key: 'id', width: 38 },
      { header: 'user_id', key: 'user_id', width: 38 },
      { header: 'name', key: 'name', width: 28 },
      { header: 'department_code', key: 'department_code', width: 16 },
      { header: 'designation', key: 'designation', width: 34 },
      { header: 'employee_id', key: 'employee_id', width: 18 },
      { header: 'badge_no', key: 'badge_no', width: 16 },
      { header: 'is_available', key: 'is_available', width: 14 },
      { header: 'contact_verified', key: 'contact_verified', width: 18 },
      { header: 'verified_at_ist', key: 'verified_at_ist', width: 24 },
      { header: 'created_at_ist', key: 'created_at_ist', width: 24 },
      { header: 'updated_at_ist', key: 'updated_at_ist', width: 24 },
    ],
    officerRows
  );

  addStyledSheet(
    wb,
    'Feedback',
    [
      { header: 'id', key: 'id', width: 12 },
      { header: 'grievance_id', key: 'grievance_id', width: 22 },
      { header: 'complaint_id', key: 'complaint_id', width: 38 },
      { header: 'is_linked_to_complaint', key: 'is_linked_to_complaint', width: 22 },
      { header: 'rating', key: 'rating', width: 10 },
      { header: 'citizen_name', key: 'citizen_name', width: 26 },
      { header: 'comment', key: 'comment', width: 46, wrap: true },
      { header: 'reopened', key: 'reopened', width: 12 },
      { header: 'created_at_ist', key: 'created_at_ist', width: 24 },
    ],
    feedbackRows
  );

  addStyledSheet(
    wb,
    'Upvotes',
    [
      { header: 'id', key: 'id', width: 38 },
      { header: 'complaint_id', key: 'complaint_id', width: 38 },
      { header: 'grievance_id', key: 'grievance_id', width: 20 },
      { header: 'user_id', key: 'user_id', width: 38 },
      { header: 'user_name', key: 'user_name', width: 28 },
      { header: 'user_email', key: 'user_email', width: 30 },
      { header: 'created_at_ist', key: 'created_at_ist', width: 24 },
    ],
    upvoteRows
  );

  addStyledSheet(
    wb,
    'Evidence',
    [
      { header: 'id', key: 'id', width: 38 },
      { header: 'complaint_id', key: 'complaint_id', width: 38 },
      { header: 'grievance_id', key: 'grievance_id', width: 20 },
      { header: 'file_type', key: 'file_type', width: 14 },
      { header: 'file_url', key: 'file_url', width: 64, wrap: true },
      { header: 'is_inline_data_uri', key: 'is_inline_data_uri', width: 18 },
      { header: 'raw_length', key: 'raw_length', width: 14 },
      { header: 'caption', key: 'caption', width: 34, wrap: true },
      { header: 'uploaded_by_id', key: 'uploaded_by_id', width: 38 },
      { header: 'uploaded_by_name', key: 'uploaded_by_name', width: 28 },
      { header: 'is_internal', key: 'is_internal', width: 14 },
      { header: 'created_at_ist', key: 'created_at_ist', width: 24 },
    ],
    evidenceSheetRows
  );

  addStyledSheet(
    wb,
    'Category_Policy_Master',
    [
      { header: 'category_id', key: 'category_id', width: 14 },
      { header: 'category', key: 'category', width: 28 },
      { header: 'subcategory', key: 'subcategory', width: 36 },
      { header: 'responsible_department_id', key: 'responsible_department_id', width: 24 },
      { header: 'responsible_department', key: 'responsible_department', width: 34 },
      { header: 'default_assignee', key: 'default_assignee', width: 42 },
      { header: 'sla_days', key: 'sla_days', width: 10 },
      { header: 'sensitive', key: 'sensitive', width: 12 },
      { header: 'identity_hiding', key: 'identity_hiding', width: 16 },
      { header: 'default_priority', key: 'default_priority', width: 16 },
      { header: 'auto_resolution_allowed', key: 'auto_resolution_allowed', width: 24 },
      { header: 'policy_note', key: 'policy_note', width: 52, wrap: true },
      { header: 'data_origin', key: 'data_origin', width: 18 },
    ],
    categoryPolicyMasterRows
  );

  addStyledSheet(
    wb,
    'Policy_State',
    [
      { header: 'id', key: 'id', width: 38 },
      { header: 'grievance_id', key: 'grievance_id', width: 20 },
      { header: 'policy_version', key: 'policy_version', width: 16 },
      { header: 'raw_status', key: 'raw_status', width: 26 },
      { header: 'category_master_id', key: 'category_master_id', width: 22 },
      { header: 'taluka', key: 'taluka', width: 22 },
      { header: 'master_department_id', key: 'master_department_id', width: 22 },
      { header: 'master_department_name', key: 'master_department_name', width: 34 },
      { header: 'effective_sla_days', key: 'effective_sla_days', width: 18 },
      { header: 'exact_sla_hours', key: 'exact_sla_hours', width: 16 },
      { header: 'submission_at_ist', key: 'submission_at_ist', width: 24 },
      { header: 'sla_deadline_ist', key: 'sla_deadline_ist', width: 24 },
      { header: 'previous_deadline_ist', key: 'previous_deadline_ist', width: 24 },
      { header: 'review_required', key: 'review_required', width: 16 },
      { header: 'review_reason', key: 'review_reason', width: 46, wrap: true },
      { header: 'evidence_mode', key: 'evidence_mode', width: 18 },
      { header: 'escalation_level', key: 'escalation_level', width: 16 },
      { header: 'escalation_deadline_ist', key: 'escalation_deadline_ist', width: 24 },
      { header: 'human_intervention_required', key: 'human_intervention_required', width: 26 },
      { header: 'sensitive', key: 'sensitive', width: 12 },
      { header: 'identity_hiding', key: 'identity_hiding', width: 16 },
      { header: 'missing_fields_count', key: 'missing_fields_count', width: 20 },
      { header: 'missing_fields', key: 'missing_fields', width: 40, wrap: true },
    ],
    policyStateRows
  );

  addStyledSheet(
    wb,
    'Intake_Answers',
    [
      { header: 'id', key: 'id', width: 38 },
      { header: 'grievance_id', key: 'grievance_id', width: 20 },
      { header: 'policy_version', key: 'policy_version', width: 16 },
      { header: 'category_master_id', key: 'category_master_id', width: 22 },
      { header: 'required_fields', key: 'required_fields', width: 36 },
      { header: 'has_answers', key: 'has_answers', width: 14 },
      { header: 'answered_field_count', key: 'answered_field_count', width: 20 },
      { header: 'missing_field_count', key: 'missing_field_count', width: 20 },
      { header: 'answers_json', key: 'answers_json', width: 52, wrap: true },
      { header: 'missing_fields', key: 'missing_fields', width: 40, wrap: true },
      { header: 'followup_events_count', key: 'followup_events_count', width: 20 },
      { header: 'awaiting_citizen_reply_since_ist', key: 'awaiting_citizen_reply_since_ist', width: 28 },
    ],
    intakeAnswerRows
  );

  addStyledSheet(
    wb,
    'Escalations',
    [
      { header: 'id', key: 'id', width: 38 },
      { header: 'complaint_id', key: 'complaint_id', width: 38 },
      { header: 'grievance_id', key: 'grievance_id', width: 20 },
      { header: 'trigger_key', key: 'trigger_key', width: 42 },
      { header: 'trigger_type', key: 'trigger_type', width: 16 },
      { header: 'from_level', key: 'from_level', width: 12 },
      { header: 'to_level', key: 'to_level', width: 12 },
      { header: 'new_owner_role', key: 'new_owner_role', width: 24 },
      { header: 'new_owner_name', key: 'new_owner_name', width: 34 },
      { header: 'escalation_hours_used', key: 'escalation_hours_used', width: 20 },
      { header: 'previous_deadline_ist', key: 'previous_deadline_ist', width: 24 },
      { header: 'new_deadline_ist', key: 'new_deadline_ist', width: 24 },
      { header: 'reason', key: 'reason', width: 52, wrap: true },
      { header: 'simulated_now_ist', key: 'simulated_now_ist', width: 24 },
      { header: 'created_at_ist', key: 'created_at_ist', width: 24 },
    ],
    escalationSheetRows
  );

  addStyledSheet(
    wb,
    'Work_Orders',
    [
      { header: 'id', key: 'id', width: 38 },
      { header: 'complaint_id', key: 'complaint_id', width: 38 },
      { header: 'grievance_id', key: 'grievance_id', width: 20 },
      { header: 'order_code', key: 'order_code', width: 26 },
      { header: 'policy_version_tag', key: 'policy_version_tag', width: 18 },
      { header: 'is_active', key: 'is_active', width: 12 },
      { header: 'status', key: 'status', width: 16 },
      { header: 'contractor_or_crew', key: 'contractor_or_crew', width: 38 },
      { header: 'description', key: 'description', width: 52, wrap: true },
      { header: 'action_key', key: 'action_key', width: 46 },
      { header: 'superseded_by_id', key: 'superseded_by_id', width: 38 },
      { header: 'superseded_at_ist', key: 'superseded_at_ist', width: 24 },
      { header: 'superseded_reason', key: 'superseded_reason', width: 42, wrap: true },
      { header: 'scheduled_start_ist', key: 'scheduled_start_ist', width: 24 },
      { header: 'scheduled_end_ist', key: 'scheduled_end_ist', width: 24 },
      { header: 'created_at_ist', key: 'created_at_ist', width: 24 },
      { header: 'updated_at_ist', key: 'updated_at_ist', width: 24 },
    ],
    workOrderSheetRows
  );

  addStyledSheet(
    wb,
    'Policy_Version_Log',
    [
      { header: 'id', key: 'id', width: 38 },
      { header: 'attempted_version', key: 'attempted_version', width: 26 },
      { header: 'source_label', key: 'source_label', width: 34 },
      { header: 'status', key: 'status', width: 16 },
      { header: 'affected_open_cases', key: 'affected_open_cases', width: 20 },
      { header: 'created_work_orders', key: 'created_work_orders', width: 20 },
      { header: 'skipped_work_orders', key: 'skipped_work_orders', width: 20 },
      { header: 'actor_name', key: 'actor_name', width: 26 },
      { header: 'summary', key: 'summary', width: 56, wrap: true },
      { header: 'errors_json', key: 'errors_json', width: 56, wrap: true },
      { header: 'created_at_ist', key: 'created_at_ist', width: 24 },
    ],
    policyVersionLogRows
  );

  const rawBuf = await wb.xlsx.writeBuffer();
  const buffer = Buffer.from(rawBuf);

  // 5. The one permitted write: non-PII AuditLog entry recording who exported the snapshot
  await prisma.auditLog.create({
    data: {
      user_id: adminUser.id,
      actor_type: 'HUMAN',
      action: 'EXCEL_LIVE_EXPORT',
      entity_type: 'DatabaseSnapshot',
      entity_id: exportId,
      new_values: JSON.stringify({
        export_id: exportId,
        exported_at_ist: exportedAtIst,
        masking_mode: 'STRICT_PROTECTED_MASKED_NO_CITIZEN_PII',
        neon_verified: true,
        row_counts: rowCounts,
        size_bytes: buffer.length,
      }),
    },
  });

  return {
    buffer,
    fileName: `JanSahayak_AI_Live_Snapshot_${formatFilenameTimestamp(exportNow)}.xlsx`,
    exportId,
    exportedAtIso: exportNow.toISOString(),
    rowCounts,
  };
}
