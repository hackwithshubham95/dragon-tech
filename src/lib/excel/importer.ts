// JanSahayak AI - Hardened Excel Validation, Duplicate Detection & Transactional Importer
// Option A: imports valid rows as live Complaint records with data_origin = "EXCEL_IMPORT".
// Zero emails sent, zero AI calls made, zero master table overwrites.
// On PostgreSQL, acquires an advisory transaction lock so concurrent admin imports cannot race.

import crypto from 'crypto';
import ExcelJS from 'exceljs-hardened';
import { prisma, isPostgresProvider } from '@/lib/prisma';
import { mapMasterDeptToCode } from '@/lib/services/fk-resolver';
import {
  ALLOWED_EXCEL_PRIORITIES,
  ALLOWED_EXCEL_STATUSES,
  ALLOWED_IMPORT_LANGUAGES,
  EXCEL_HEADERS,
  EXCEL_IMPORT_SYSTEM_EMAIL,
  EXCEL_IMPORT_SYSTEM_NAME,
  MASTER_SHEET_NAME,
  computeContentFingerprint,
  dateKeyUtc,
  detectComplaintLanguage,
  mapExcelStatusToPrisma,
  mapPriorityToUrgency,
  normalizeTextForFingerprint,
  type ExcelPriority,
  type ExcelStatus,
  type ImportLanguage,
} from './schema';
import { EXCEL_LIMITS, validateXlsxUploadBuffer } from './security';

const EXCEL_IMPORT_ADVISORY_LOCK_KEY = 728194021;

export type LanguageOverrides = Record<string, ImportLanguage>;

export interface ExcelPreviewRow {
  rowNumber: number;
  grievance_id: string;
  submission_date: string | null;
  complaint_preview: string;
  category_id: string;
  department_id: string;
  mapped_department_code: string;
  location: string;
  status: string;
  target_prisma_status: string | null;
  held_for_review: boolean;
  priority: string;
  sla_days: number | null;
  sensitive: boolean;
  identity_hiding: boolean;
  language: ImportLanguage | null;
  language_ambiguous: boolean;
  language_reason: string;
  language_overridden: boolean;
  outcome: 'VALID' | 'NEEDS_LANGUAGE' | 'REJECTED';
  errors: string[];
  warnings: string[];
}

export interface ExcelPreviewSummary {
  total_rows_read: number;
  valid_count: number;
  held_for_review_count: number;
  needs_language_count: number;
  rejected_count: number;
  warning_count: number;
  duplicate_count: number;
}

export interface ExcelPreviewResult {
  summary: ExcelPreviewSummary;
  rows: ExcelPreviewRow[];
}

export interface ExcelImportResult extends ExcelPreviewSummary {
  batch_id: string;
  imported_count: number;
  imported_ids: string[];
  held_ids: string[];
  skipped_ambiguous_count: number;
  system_citizen_id: string;
  emails_sent: 0;
  ai_calls_made: 0;
}

interface ParsedCandidateRow {
  rowNumber: number;
  raw: Record<string, unknown>;
  grievance_id: string;
  submission_date: Date | null;
  complaint_text: string;
  category_id: string;
  category: string;
  subcategory: string;
  department_id: string;
  broad_location_taluka: string;
  broad_location_locality: string;
  location: string;
  status: ExcelStatus | null;
  priority: ExcelPriority | null;
  sla_days: number | null;
  sensitive: boolean | null;
  identity_hiding: boolean | null;
  resolution_date: Date | null;
  resolution_text: string;
  resolution_actor: string;
  ai_auto_closed: boolean | null;
  citizen_feedback: string;
  data_origin_raw: string;
  content_fingerprint: string | null;
  loose_duplicate_key: string | null;
  language: ImportLanguage | null;
  language_ambiguous: boolean;
  language_reason: string;
  language_overridden: boolean;
  mapped_department: { id: string; code: string; name: string } | null;
  target_prisma_status: string | null;
  held_for_review: boolean;
  errors: string[];
  warnings: string[];
  isDuplicate: boolean;
}

function safeCellToPrimitive(cell: ExcelJS.Cell): unknown {
  const val = cell.value;
  if (val === null || val === undefined) return '';
  if (cell.type === ExcelJS.ValueType.Formula) {
    throw new Error(`Formula cell rejected at row ${cell.row}, col ${cell.col}.`);
  }
  if (cell.type === ExcelJS.ValueType.Error) {
    throw new Error(`Error cell value rejected at row ${cell.row}, col ${cell.col}.`);
  }
  if (val instanceof Date) return val;
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return val;
  if (typeof val === 'object' && 'richText' in val && Array.isArray((val as any).richText)) {
    return (val as any).richText.map((part: any) => String(part?.text || '')).join('');
  }
  if (typeof val === 'object' && 'text' in val && typeof (val as any).text === 'string') {
    return (val as any).text;
  }
  if (typeof val === 'object' && 'result' in val) {
    throw new Error(`Formula result cell rejected at row ${cell.row}, col ${cell.col}.`);
  }
  return String(val);
}

function asCleanText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return dateKeyUtc(v);
  return String(v).trim();
}

function parseStrictDate(val: unknown): Date | null {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    return new Date(Date.UTC(val.getUTCFullYear(), val.getUTCMonth(), val.getUTCDate()));
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 1 && val < 2958466) {
    // Excel 1900 epoch serial number conversion
    const utcMs = Math.round((val - 25569) * 86400 * 1000);
    const d = new Date(utcMs);
    if (Number.isNaN(d.getTime())) return null;
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }
  const s = String(val).trim();
  if (!s) return null;

  // DD-MM-YYYY or DD/MM/YYYY
  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
    return d;
  }

  // ISO YYYY-MM-DD (optional T...)
  const ymd = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(s);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
    return d;
  }

  return null;
}

function parseStrictBoolean(val: unknown): boolean | null {
  if (typeof val === 'boolean') return val;
  if (val === null || val === undefined || val === '') return null;
  const s = String(val).trim().toUpperCase();
  if (s === 'TRUE') return true;
  if (s === 'FALSE') return false;
  return null;
}

function parseStrictNonNegInt(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || !Number.isInteger(val) || val < 0) return null;
    return val;
  }
  const s = String(val).trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

function canonicalStatus(raw: string): ExcelStatus | null {
  const lower = raw.trim().toLowerCase();
  for (const s of ALLOWED_EXCEL_STATUSES) {
    if (s.toLowerCase() === lower) return s;
  }
  return null;
}

function canonicalPriority(raw: string): ExcelPriority | null {
  const upper = raw.trim().toUpperCase();
  for (const p of ALLOWED_EXCEL_PRIORITIES) {
    if (p === upper) return p;
  }
  return null;
}

export function sanitizeLanguageOverrides(input: unknown): LanguageOverrides {
  const clean: LanguageOverrides = Object.create(null);
  if (!input || typeof input !== 'object' || Array.isArray(input)) return clean;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (!/^\d+$/.test(k)) continue;
    const lang = String(v || '').trim().toLowerCase();
    if ((ALLOWED_IMPORT_LANGUAGES as readonly string[]).includes(lang)) {
      clean[k] = lang as ImportLanguage;
    }
  }
  return clean;
}

function makeLooseDuplicateKey(text: string, location: string, date: Date): string {
  return crypto
    .createHash('sha256')
    .update(
      `${normalizeTextForFingerprint(text)}|${normalizeTextForFingerprint(location)}|${dateKeyUtc(date)}`,
      'utf8'
    )
    .digest('hex');
}

async function loadExistingDuplicateIndexes(db: any): Promise<{
  byToken: Map<string, string>;
  byFingerprint: Map<string, string>;
  byLooseKey: Map<string, string>;
}> {
  const isPg = isPostgresProvider();
  const selectObj: any = {
    complaint_id: true,
    original_text: true,
    description: true,
    location: true,
    category: true,
    created_at: true,
  };
  if (isPg) selectObj.content_fingerprint = true;

  const existing: any[] = await db.complaint.findMany({ select: selectObj });

  const byToken = new Map<string, string>();
  const byFingerprint = new Map<string, string>();
  const byLooseKey = new Map<string, string>();

  for (const c of existing) {
    const token = String(c.complaint_id || '').trim();
    if (token) byToken.set(token.toUpperCase(), token);

    const text = String(c.original_text || c.description || '').trim();
    const loc = String(c.location || '').trim();
    const cat = String(c.category || '').trim();
    const dt = c.created_at instanceof Date ? c.created_at : new Date(c.created_at);
    if (!Number.isNaN(dt.getTime()) && text) {
      const fp =
        (isPg && c.content_fingerprint) ||
        computeContentFingerprint({ text, location: loc, category: cat, date: dt });
      if (!byFingerprint.has(fp)) byFingerprint.set(fp, token);
      const loose = makeLooseDuplicateKey(text, loc, dt);
      if (!byLooseKey.has(loose)) byLooseKey.set(loose, token);
    }
  }

  return { byToken, byFingerprint, byLooseKey };
}

async function evaluateWorkbook(
  buf: Buffer,
  db: any,
  languageOverrides: LanguageOverrides
): Promise<ParsedCandidateRow[]> {
  // 1. Strict pre-parse ZIP/XML bounds & security check (blocks bombs, XXE, macros, formulas, CVE-2026-128338..128344)
  validateXlsxUploadBuffer(buf);

  // 2. Parse safely using exceljs-hardened (never access cell.note, addImage, or getImages)
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as any);

  const ws = wb.getWorksheet(MASTER_SHEET_NAME);
  if (!ws) {
    throw new Error(`Sheet '${MASTER_SHEET_NAME}' not found. Please use the downloaded blank template.`);
  }

  // Verify header row strictly matches all 33 expected columns
  const headerRow = ws.getRow(1);
  const actualHeaders: string[] = [];
  for (let c = 1; c <= EXCEL_HEADERS.length; c++) {
    actualHeaders.push(asCleanText(safeCellToPrimitive(headerRow.getCell(c))));
  }
  const missingOrWrong = EXCEL_HEADERS.filter((expected, idx) => actualHeaders[idx] !== expected);
  if (missingOrWrong.length > 0) {
    throw new Error(
      `Invalid template headers in '${MASTER_SHEET_NAME}'. Mismatched column(s): ${missingOrWrong.slice(0, 6).join(', ')}${missingOrWrong.length > 6 ? '...' : ''}.`
    );
  }

  // Read reference master data (read-only! NEVER overwritten by Excel upload)
  const [catMasters, deptDirs, existingDepts, dupIndexes] = await Promise.all([
    db.grievanceCategoryMaster.findMany(),
    db.departmentDirectory.findMany(),
    db.department.findMany({ select: { id: true, code: true, name: true } }),
    loadExistingDuplicateIndexes(db),
  ]);

  const catMasterMap = new Map<string, any>(
    catMasters.map((c: any) => [String(c.category_id).toUpperCase(), c])
  );
  const deptDirMap = new Map<string, any>(
    deptDirs.map((d: any) => [String(d.department_id).toUpperCase(), d])
  );
  const deptByCode = new Map<string, any>(
    existingDepts.map((d: any) => [String(d.code).toUpperCase(), d])
  );

  // Transaction-safe department lookup (uses `db`/`tx` strictly — avoids global prisma deadlock with connection_limit=1)
  const resolvedDeptCache = new Map<string, { id: string; code: string; name: string } | null>();
  const deptById = new Map<string, { id: string; code: string; name: string }>(
    existingDepts.map((d: any) => [String(d.id), d])
  );
  const resolveDeptCached = async (rawDeptId: string) => {
    const trimmed = rawDeptId.trim();
    const key = trimmed.toUpperCase();
    if (resolvedDeptCache.has(key)) return resolvedDeptCache.get(key) || null;
    if (deptById.has(trimmed)) {
      const hit = deptById.get(trimmed)!;
      resolvedDeptCache.set(key, hit);
      return hit;
    }
    if (deptByCode.has(key)) {
      const hit = deptByCode.get(key)!;
      resolvedDeptCache.set(key, hit);
      return hit;
    }
    if (/^D\d{3}$/i.test(trimmed)) {
      const mappedCode = mapMasterDeptToCode(trimmed);
      const hit = deptByCode.get(mappedCode) || (mappedCode === 'GENERAL' ? deptByCode.get('SWM') : null) || null;
      resolvedDeptCache.set(key, hit);
      return hit;
    }
    resolvedDeptCache.set(key, null);
    return null;
  };

  // Collect non-empty rows up to safety cap
  const rawEntries: Array<{ rowNumber: number; raw: Record<string, unknown> }> = [];
  const lastRow = Math.min(ws.rowCount, EXCEL_LIMITS.MAX_ROW_INDEX);
  for (let r = 2; r <= lastRow; r++) {
    const row = ws.getRow(r);
    const obj: Record<string, unknown> = Object.create(null);
    let hasAnyValue = false;
    for (let c = 1; c <= EXCEL_HEADERS.length; c++) {
      const prim = safeCellToPrimitive(row.getCell(c));
      if (prim !== '' && prim !== null && prim !== undefined) hasAnyValue = true;
      obj[EXCEL_HEADERS[c - 1]] = prim;
    }
    if (!hasAnyValue) continue;
    rawEntries.push({ rowNumber: r, raw: obj });
    if (rawEntries.length > EXCEL_LIMITS.MAX_DATA_ROWS) {
      throw new Error(`Rejected workbook: exceeds maximum of ${EXCEL_LIMITS.MAX_DATA_ROWS} data rows per upload.`);
    }
  }

  const seenTokensInFile = new Map<string, number>();
  const seenFpInFile = new Map<string, number>();
  const seenLooseInFile = new Map<string, number>();

  const candidates: ParsedCandidateRow[] = [];

  for (const entry of rawEntries) {
    const { rowNumber, raw } = entry;
    const errors: string[] = [];
    const warnings: string[] = [];
    let isDuplicate = false;

    const grievance_id = asCleanText(raw.grievance_id);
    const submission_date = parseStrictDate(raw.submission_date);
    const complaint_text = asCleanText(raw.complaint_text);
    const category_id = asCleanText(raw.category_id).toUpperCase();
    const category = asCleanText(raw.category);
    const subcategory = asCleanText(raw.subcategory);
    const department_id = asCleanText(raw.department_id).toUpperCase();
    const broad_location_taluka = asCleanText(raw.broad_location_taluka);
    const broad_location_locality = asCleanText(raw.broad_location_locality);
    const location = [broad_location_locality, broad_location_taluka].filter(Boolean).join(', ');
    const statusRaw = asCleanText(raw.status);
    const status = canonicalStatus(statusRaw);
    const priorityRaw = asCleanText(raw.priority);
    const priority = canonicalPriority(priorityRaw);
    const sla_days = parseStrictNonNegInt(raw.sla_days);
    const sensitive = parseStrictBoolean(raw.sensitive);
    const identity_hiding = parseStrictBoolean(raw.identity_hiding);
    const resolution_date = parseStrictDate(raw.resolution_date);
    const resolution_text = asCleanText(raw.resolution_text);
    const resolution_actor = asCleanText(raw.resolution_actor) || 'NOT_RESOLVED';
    const ai_auto_closed =
      raw.ai_auto_closed === '' || raw.ai_auto_closed === null || raw.ai_auto_closed === undefined
        ? false
        : parseStrictBoolean(raw.ai_auto_closed);
    const citizen_feedback = asCleanText(raw.citizen_feedback);
    const data_origin_raw = asCleanText(raw.data_origin);

    // Core required-field checks
    if (!grievance_id) errors.push('grievance_id is required (blank rejected).');
    if (!submission_date) errors.push('submission_date is required and must be a valid date (DD-MM-YYYY).');
    if (!complaint_text) errors.push('complaint_text is required.');
    if (!category_id) errors.push('category_id is required.');
    if (!category) errors.push('category is required.');
    if (!subcategory) errors.push('subcategory is required.');
    if (!department_id) errors.push('department_id is required.');
    if (!broad_location_taluka) errors.push('broad_location_taluka is required.');
    if (!broad_location_locality) errors.push('broad_location_locality is required.');
    if (!status) errors.push(`Invalid status '${statusRaw}'. Allowed: Submitted, In Progress, Resolved, Closed.`);
    if (!priority) errors.push(`Invalid priority '${priorityRaw}'. Allowed: LOW, MEDIUM, HIGH, CRITICAL.`);
    if (sla_days === null || sla_days < 1) errors.push('sla_days is required and must be a whole number >= 1.');
    if (sensitive === null) errors.push('sensitive is required (TRUE or FALSE).');
    if (identity_hiding === null) errors.push('identity_hiding is required (TRUE or FALSE).');

    // Explicitly reject ai_auto_closed = TRUE (approved rule)
    if (ai_auto_closed === null) {
      errors.push('ai_auto_closed must be TRUE or FALSE (blank defaults to FALSE).');
    } else if (ai_auto_closed === true) {
      errors.push('ai_auto_closed=TRUE is rejected for Excel imports (must be FALSE).');
    }

    // Conditional Resolved / Closed checks
    if (status === 'Resolved' || status === 'Closed') {
      if (!resolution_date) errors.push(`resolution_date is required when status is '${status}'.`);
      if (!resolution_text) errors.push(`resolution_text is required when status is '${status}'.`);
    }

    // Explicitly reject exported snapshot rows and redacted placeholder values (even if grievance_id is renamed)
    if (data_origin_raw.toUpperCase() === 'NEON_LIVE_EXPORT') {
      errors.push(
        "Exported snapshot rows (data_origin='NEON_LIVE_EXPORT') cannot be re-imported."
      );
    }
    const coreCheckedValues = [
      complaint_text,
      category_id,
      category,
      subcategory,
      department_id,
      broad_location_taluka,
      broad_location_locality,
      resolution_text,
      citizen_feedback,
    ];
    if (coreCheckedValues.some((v) => v.includes('[REDACTED -'))) {
      errors.push('Redacted snapshot values cannot be imported.');
    }

    if (data_origin_raw && data_origin_raw !== 'EXCEL_IMPORT' && data_origin_raw.toUpperCase() !== 'NEON_LIVE_EXPORT') {
      warnings.push(`data_origin '${data_origin_raw}' will be overridden to 'EXCEL_IMPORT'.`);
    }

    // Reference-only column checks (warn only, never overwrite master tables)
    const catRef = category_id ? catMasterMap.get(category_id) : null;
    if (category_id && !catRef) {
      warnings.push(`category_id '${category_id}' not found in GrievanceCategoryMaster (reference only).`);
    } else if (catRef) {
      if (category && category.toLowerCase() !== String(catRef.category).toLowerCase()) {
        warnings.push(`category differs from master '${catRef.category}' (master not modified).`);
      }
      if (subcategory && subcategory.toLowerCase() !== String(catRef.subcategory).toLowerCase()) {
        warnings.push(`subcategory differs from master '${catRef.subcategory}' (master not modified).`);
      }
      const defPrio = asCleanText(raw.default_priority).toUpperCase();
      if (defPrio && defPrio !== String(catRef.default_priority).toUpperCase()) {
        warnings.push(`default_priority differs from master '${catRef.default_priority}' (master not modified).`);
      }
    }

    const dirRef = department_id ? deptDirMap.get(department_id) : null;
    if (department_id && /^D\d{3}$/.test(department_id) && !dirRef) {
      warnings.push(`department_id '${department_id}' not found in DepartmentDirectory (reference only).`);
    } else if (dirRef) {
      const refDeptName = asCleanText(raw.department_name);
      if (refDeptName && refDeptName.toLowerCase() !== String(dirRef.department_name).toLowerCase()) {
        warnings.push(`department_name differs from directory '${dirRef.department_name}' (master not modified).`);
      }
    }

    // Department mapping to live Department table (D006..D020 unmatched -> GENERAL)
    const mapped_department = department_id ? await resolveDeptCached(department_id) : null;
    if (department_id && !mapped_department) {
      errors.push(`Unknown department_id '${department_id}': cannot map to an active municipal department.`);
    }

    // Duplicate checks (intra-file AND full existing DB)
    const upperToken = grievance_id.toUpperCase();
    if (grievance_id) {
      if (dupIndexes.byToken.has(upperToken)) {
        errors.push(`Duplicate grievance_id '${grievance_id}' already exists in database.`);
        isDuplicate = true;
      } else if (seenTokensInFile.has(upperToken)) {
        errors.push(`Duplicate grievance_id '${grievance_id}' repeated from row ${seenTokensInFile.get(upperToken)}.`);
        isDuplicate = true;
      } else {
        seenTokensInFile.set(upperToken, rowNumber);
      }
    }

    let content_fingerprint: string | null = null;
    let loose_duplicate_key: string | null = null;
    if (complaint_text && location && category && submission_date) {
      content_fingerprint = computeContentFingerprint({
        text: complaint_text,
        location,
        category,
        date: submission_date,
      });
      loose_duplicate_key = makeLooseDuplicateKey(complaint_text, location, submission_date);

      if (!isDuplicate) {
        if (dupIndexes.byFingerprint.has(content_fingerprint)) {
          errors.push(
            `Duplicate complaint content matches existing database record '${dupIndexes.byFingerprint.get(content_fingerprint)}'.`
          );
          isDuplicate = true;
        } else if (dupIndexes.byLooseKey.has(loose_duplicate_key)) {
          errors.push(
            `Duplicate complaint content matches existing database record '${dupIndexes.byLooseKey.get(loose_duplicate_key)}'.`
          );
          isDuplicate = true;
        } else if (seenFpInFile.has(content_fingerprint)) {
          errors.push(`Duplicate complaint content repeats row ${seenFpInFile.get(content_fingerprint)} in this file.`);
          isDuplicate = true;
        } else if (seenLooseInFile.has(loose_duplicate_key)) {
          errors.push(`Duplicate complaint content repeats row ${seenLooseInFile.get(loose_duplicate_key)} in this file.`);
          isDuplicate = true;
        }
      }

      if (!seenFpInFile.has(content_fingerprint)) seenFpInFile.set(content_fingerprint, rowNumber);
      if (!seenLooseInFile.has(loose_duplicate_key)) seenLooseInFile.set(loose_duplicate_key, rowNumber);
    }

    // Language detection with explicit admin override for uncertain Devanagari
    const detected = detectComplaintLanguage(complaint_text);
    const override = languageOverrides[String(rowNumber)];
    let finalLang: ImportLanguage | null = detected.language;
    let langAmbiguous = detected.ambiguous;
    let langOverridden = false;
    let langReason = detected.reason;
    if (override) {
      finalLang = override;
      langAmbiguous = false;
      langOverridden = true;
      langReason = `Admin selected '${override}' in preview.`;
    }

    // Status mapping (sensitive/identity-hidden Closed -> hold for human review)
    let target_prisma_status: string | null = null;
    let held_for_review = false;
    if (status && sensitive !== null && identity_hiding !== null) {
      const mapped = mapExcelStatusToPrisma(status, sensitive, identity_hiding);
      target_prisma_status = mapped.status;
      held_for_review = mapped.heldForReview;
      if (held_for_review) {
        warnings.push('Sensitive/identity-hidden Closed row will be held at HUMAN_REVIEW_REQUIRED.');
      }
    }

    candidates.push({
      rowNumber,
      raw,
      grievance_id,
      submission_date,
      complaint_text,
      category_id,
      category,
      subcategory,
      department_id,
      broad_location_taluka,
      broad_location_locality,
      location,
      status,
      priority,
      sla_days,
      sensitive,
      identity_hiding,
      resolution_date,
      resolution_text,
      resolution_actor,
      ai_auto_closed,
      citizen_feedback,
      data_origin_raw,
      content_fingerprint,
      loose_duplicate_key,
      language: finalLang,
      language_ambiguous: langAmbiguous,
      language_reason: langReason,
      language_overridden: langOverridden,
      mapped_department,
      target_prisma_status,
      held_for_review,
      errors,
      warnings,
      isDuplicate,
    });
  }

  return candidates;
}

function summarizeCandidates(candidates: ParsedCandidateRow[]): ExcelPreviewResult {
  let valid_count = 0;
  let held_for_review_count = 0;
  let needs_language_count = 0;
  let rejected_count = 0;
  let warning_count = 0;
  let duplicate_count = 0;

  const rows: ExcelPreviewRow[] = candidates.map((c) => {
    warning_count += c.warnings.length;
    if (c.isDuplicate) duplicate_count++;
    let outcome: ExcelPreviewRow['outcome'] = 'VALID';
    if (c.errors.length > 0) {
      outcome = 'REJECTED';
      rejected_count++;
    } else if (c.language_ambiguous || !c.language) {
      outcome = 'NEEDS_LANGUAGE';
      needs_language_count++;
    } else {
      valid_count++;
      if (c.held_for_review) held_for_review_count++;
    }

    return {
      rowNumber: c.rowNumber,
      grievance_id: c.grievance_id,
      submission_date: c.submission_date ? dateKeyUtc(c.submission_date) : null,
      complaint_preview: c.complaint_text.slice(0, 120),
      category_id: c.category_id,
      department_id: c.department_id,
      mapped_department_code: c.mapped_department?.code || '',
      location: c.location,
      status: c.status || asCleanText(c.raw.status),
      target_prisma_status: c.target_prisma_status,
      held_for_review: c.held_for_review,
      priority: c.priority || asCleanText(c.raw.priority),
      sla_days: c.sla_days,
      sensitive: Boolean(c.sensitive),
      identity_hiding: Boolean(c.identity_hiding),
      language: c.language,
      language_ambiguous: c.language_ambiguous,
      language_reason: c.language_reason,
      language_overridden: c.language_overridden,
      outcome,
      errors: c.errors,
      warnings: c.warnings,
    };
  });

  return {
    summary: {
      total_rows_read: candidates.length,
      valid_count,
      held_for_review_count,
      needs_language_count,
      rejected_count,
      warning_count,
      duplicate_count,
    },
    rows,
  };
}

export async function previewExcelImport(
  buf: Buffer,
  languageOverridesInput?: unknown
): Promise<ExcelPreviewResult> {
  const overrides = sanitizeLanguageOverrides(languageOverridesInput);
  const candidates = await evaluateWorkbook(buf, prisma, overrides);
  return summarizeCandidates(candidates);
}

export async function commitExcelImport(
  buf: Buffer,
  adminUser: { id: string; name: string; email: string; role: string },
  languageOverridesInput?: unknown
): Promise<ExcelImportResult> {
  const overrides = sanitizeLanguageOverrides(languageOverridesInput);
  // Pre-validate outside transaction to fail fast on bad ZIP/XML/headers
  validateXlsxUploadBuffer(buf);

  const batchId = `XLS-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const isPg = isPostgresProvider();

  return prisma.$transaction(async (tx) => {
    // Serialize concurrent multi-laptop Excel imports on PostgreSQL
    if (isPg) {
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(${EXCEL_IMPORT_ADVISORY_LOCK_KEY});`);
    }

    const candidates = await evaluateWorkbook(buf, tx, overrides);
    const preview = summarizeCandidates(candidates);

    const readyRows = candidates.filter((c) => c.errors.length === 0 && !c.language_ambiguous && c.language);
    const skippedAmbiguousCount = candidates.filter(
      (c) => c.errors.length === 0 && (c.language_ambiguous || !c.language)
    ).length;

    // Ensure one dedicated non-personal system citizen account exists (never loginable, never emailed)
    let systemCitizen = await tx.user.findUnique({ where: { email: EXCEL_IMPORT_SYSTEM_EMAIL } });
    if (!systemCitizen && readyRows.length > 0) {
      systemCitizen = await tx.user.create({
        data: {
          name: EXCEL_IMPORT_SYSTEM_NAME,
          email: EXCEL_IMPORT_SYSTEM_EMAIL,
          phone: null,
          role: 'CITIZEN',
          password_hash: null,
        },
      });
    }

    // Preload zones inside transaction so zero global prisma calls happen inside tx
    const allZones: Array<{ id: string; zone_code: string }> = await tx.departmentZone.findMany({
      select: { id: true, zone_code: true },
    });
    const zoneByCode = new Map(allZones.map((z) => [z.zone_code.toUpperCase(), z.id]));
    const findZoneIdFromText = (locText: string): string | null => {
      const norm = (locText || '')
        .replace(/[०-९]/g, (ch) => String(ch.charCodeAt(0) - 0x0966))
        .toLowerCase();
      const wardMatch = norm.match(/(?:ward|prabhag|प्रभाग|वार्ड)\s*(?:no\.?|क्र\.?)?\s*(\d+)/i);
      if (wardMatch) {
        return zoneByCode.get(`WARD-${wardMatch[1].padStart(2, '0')}`) || null;
      }
      return null;
    };

    const importedIds: string[] = [];
    const heldIds: string[] = [];

    for (const row of readyRows) {
      const submissionDate = row.submission_date!;
      const slaHours = (row.sla_days ?? 0) * 24;
      const slaDeadline = new Date(submissionDate.getTime() + slaHours * 3600 * 1000);
      const zoneId = findZoneIdFromText(row.location);

      const metaJson = JSON.stringify({
        data_origin: 'EXCEL_IMPORT',
        import_batch_id: batchId,
        original_category_id: row.category_id,
        original_department_id: row.department_id,
        mapped_department_code: row.mapped_department!.code,
        original_excel_status: row.status,
        resolution_actor: row.resolution_actor,
        ai_auto_closed: false,
        citizen_feedback: row.citizen_feedback || null,
        language_overridden_by_admin: row.language_overridden,
      });

      const createData: any = {
        complaint_id: row.grievance_id,
        citizen_id: systemCitizen!.id,
        original_text: row.complaint_text,
        language: row.language!,
        category: row.category,
        subcategory: row.subcategory || null,
        description: row.complaint_text,
        location: row.location,
        urgency: mapPriorityToUrgency(row.priority!),
        priority: row.priority!,
        status: row.target_prisma_status!,
        department_id: row.mapped_department!.id,
        zone_id: zoneId,
        sensitive_flag: Boolean(row.sensitive),
        identity_protection_flag: Boolean(row.identity_hiding),
        needs_officer: row.target_prisma_status !== 'CLOSED',
        confidence_score: null,
        ai_extracted_json: metaJson,
        sla_deadline: slaDeadline,
        created_by: adminUser.id,
        created_at: submissionDate,
      };
      if (isPg && row.content_fingerprint) {
        createData.content_fingerprint = row.content_fingerprint;
      }

      const created = await tx.complaint.create({ data: createData });
      importedIds.push(created.complaint_id);
      if (row.held_for_review) heldIds.push(created.complaint_id);

      await tx.complaintStatusHistory.create({
        data: {
          complaint_id: created.id,
          from_status: 'DRAFT',
          to_status: row.target_prisma_status!,
          changed_by_id: adminUser.id,
          remarks: row.held_for_review
            ? `Excel import (${batchId}): sensitive/identity-hidden Closed row held for human review.`
            : `Excel import (${batchId}): imported as EXCEL_IMPORT (original status: ${row.status}).`,
        },
      });

      if (row.held_for_review) {
        await tx.humanReview.create({
          data: {
            complaint_id: created.id,
            status: 'PENDING',
            review_reason: `Excel import hold (${batchId}): sensitive or identity-hidden Closed complaint requires human review before closure.`,
          },
        });
      }

      if (row.resolution_date && row.resolution_text) {
        await tx.resolutionReport.create({
          data: {
            complaint_id: created.id,
            resolved_by_id: adminUser.id,
            actions_taken: row.resolution_text,
            completion_date: row.resolution_date,
            citizen_signoff: false,
            is_verified: false,
            verification_notes: `Imported via Excel (${batchId}); original resolution_actor=${row.resolution_actor}.`,
          },
        });
      }
    }

    await tx.auditLog.create({
      data: {
        user_id: adminUser.id,
        actor_type: 'HUMAN',
        action: 'EXCEL_IMPORT',
        entity_type: 'ComplaintBatch',
        entity_id: batchId,
        new_values: JSON.stringify({
          total_rows_read: preview.summary.total_rows_read,
          imported_count: importedIds.length,
          held_for_review_count: heldIds.length,
          rejected_count: preview.summary.rejected_count,
          skipped_ambiguous_count: skippedAmbiguousCount,
          duplicate_count: preview.summary.duplicate_count,
          data_origin: 'EXCEL_IMPORT',
          emails_sent: 0,
          ai_calls_made: 0,
        }),
      },
    });

    return {
      ...preview.summary,
      batch_id: batchId,
      imported_count: importedIds.length,
      imported_ids: importedIds,
      held_ids: heldIds,
      skipped_ambiguous_count: skippedAmbiguousCount,
      system_citizen_id: systemCitizen?.id || '',
      emails_sent: 0,
      ai_calls_made: 0,
    };
  });
}
