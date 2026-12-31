// HackFusion 4.0 — Extension 01: Live Policy & Schema Change Engine
// Atomically validates & activates complete policy snapshot packs (V2, V3, V4, or custom uploads):
//   department_directory.csv + grievance_category_master.csv + local_rules.csv + fields.csv
// NEVER imports policy_cases.csv as policy or history. Keeps original 800 history rows untouched.
// On ANY validation error: zero partial writes, previous version remains active, exact row & cause reported.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { prisma } from '@/lib/prisma';
import { parseCsvMatrix } from './dataset-importer';
import { resolveValidDepartment } from './fk-resolver';
import { PolicyService } from './policy-service';

export const POLICY_UPDATES_DIR = path.join(process.cwd(), 'data', 'policy_updates');

export interface PolicyCsvBundle {
  versionLabel: string;
  sourceLabel?: string;
  departmentCsv: string;
  masterCsv: string;
  localRulesCsv: string;
  fieldsCsv: string;
}

export interface PolicyValidationError {
  file: string;
  row: number;
  field?: string;
  reason: string;
}

export interface FieldValidationResult {
  missing: Array<{ field_id: string; prompt: string; type: string; constraint: string | null }>;
  invalid: Array<{ field_id: string; prompt: string; type: string; constraint: string | null; reason: string }>;
  valid: string[];
}

export interface PolicyActivationResult {
  ok: boolean;
  status: 'ACTIVATED' | 'REJECTED' | 'NOOP_REPEAT';
  versionLabel: string;
  activeVersion: string;
  errors: PolicyValidationError[];
  summary: {
    departments: number;
    categories: number;
    localRules: number;
    fields: number;
    affectedOpenCases: number;
    createdWorkOrders: number;
    skippedWorkOrders: number;
  };
  openCaseUpdates: Array<{
    complaint_id: string;
    previous_department: string;
    new_department_id: string;
    new_department_name: string;
    previous_deadline: string;
    new_deadline: string;
    effective_sla_days: number;
    require_review: boolean;
    missing_fields: string[];
    evidence_mode: string | null;
    escalation_hours: string | null;
    work_order_status: 'CREATED' | 'REACTIVATED' | 'ALREADY_EXISTS_SKIPPED' | 'FLAGGED_MISSING_INPUT';
  }>;
  message: string;
}

function rowsToObjects(csvText: string): { headers: string[]; rows: Array<{ rowNum: number; data: Record<string, string> }> } {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length === 0) return { headers: [], rows: [] };
  const headers = matrix[0].map((h) => h.replace(/^\uFEFF/, '').trim());
  const rows = matrix.slice(1).map((cols, idx) => {
    const data: Record<string, string> = {};
    headers.forEach((h, i) => {
      data[h] = (cols[i] ?? '').trim();
    });
    return { rowNum: idx + 2, data };
  });
  return { headers, rows };
}

function parseExactBool(val: string, field: string, file: string, rowNum: number, errors: PolicyValidationError[]): boolean {
  const s = (val || '').trim().toLowerCase();
  if (s === 'true') return true;
  if (s === 'false') return false;
  errors.push({ file, row: rowNum, field, reason: `Invalid boolean '${val}' (expected True or False).` });
  return false;
}

function parsePositiveInt(val: string, field: string, file: string, rowNum: number, errors: PolicyValidationError[]): number {
  if (!/^-?\d+$/.test((val || '').trim())) {
    errors.push({ file, row: rowNum, field, reason: `Invalid integer '${val}'.` });
    return 0;
  }
  const n = Number(val.trim());
  if (n <= 0) {
    errors.push({ file, row: rowNum, field, reason: `Value must be positive (> 0), got ${n}.` });
    return 0;
  }
  return n;
}

export function parseEscalationHours(raw?: string | null): { supervisorHours: number; seniorHours: number; raw: string } {
  const s = (raw || '').trim();
  const m = s.match(/^(\d+)\|(\d+)$/);
  if (m) {
    const sup = Number(m[1]);
    const sen = Number(m[2]);
    if (sup > 0 && sen > 0) return { supervisorHours: sup, seniorHours: sen, raw: `${sup}|${sen}` };
  }
  return { supervisorHours: 24, seniorHours: 12, raw: '24|12' };
}

export function validateDynamicAnswers(
  requiredFieldIds: string[],
  fieldDefsMap: Map<string, { field_id: string; prompt: string; field_type: string; constraint: string | null }>,
  answersJson: string | Record<string, unknown> | null | undefined
): FieldValidationResult {
  const missing: FieldValidationResult['missing'] = [];
  const invalid: FieldValidationResult['invalid'] = [];
  const valid: string[] = [];

  let answers: Record<string, unknown> = {};
  if (answersJson && typeof answersJson === 'object') {
    answers = answersJson;
  } else if (typeof answersJson === 'string' && answersJson.trim()) {
    try {
      const parsed = JSON.parse(answersJson);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        answers = parsed;
      }
    } catch {
      answers = {};
    }
  }

  for (const fid of requiredFieldIds) {
    const def = fieldDefsMap.get(fid);
    if (!def) continue;
    const val = answers[fid];

    if (val === undefined || val === null || val === '') {
      missing.push({ field_id: fid, prompt: def.prompt, type: def.field_type, constraint: def.constraint });
      continue;
    }

    if (def.field_type === 'text') {
      if (typeof val !== 'string' || val.trim().length === 0) {
        invalid.push({ field_id: fid, prompt: def.prompt, type: def.field_type, constraint: def.constraint, reason: 'Must be non-empty text.' });
      } else {
        valid.push(fid);
      }
    } else if (def.field_type === 'integer') {
      const isWhole = typeof val === 'number' && Number.isInteger(val);
      if (!isWhole) {
        invalid.push({ field_id: fid, prompt: def.prompt, type: def.field_type, constraint: def.constraint, reason: 'Must be a whole JSON integer.' });
        continue;
      }
      const range = (def.constraint || '').match(/^(-?\d+)\.\.(-?\d+)$/);
      if (range) {
        const min = Number(range[1]);
        const max = Number(range[2]);
        if ((val as number) < min || (val as number) > max) {
          invalid.push({
            field_id: fid,
            prompt: def.prompt,
            type: def.field_type,
            constraint: def.constraint,
            reason: `Integer must be within ${min}..${max} (got ${val}).`,
          });
          continue;
        }
      }
      valid.push(fid);
    } else if (def.field_type === 'boolean') {
      if (typeof val !== 'boolean') {
        invalid.push({ field_id: fid, prompt: def.prompt, type: def.field_type, constraint: def.constraint, reason: 'Must be boolean true or false.' });
      } else {
        valid.push(fid);
      }
    } else if (def.field_type === 'enum') {
      const choices = (def.constraint || '').split('|').map((c) => c.trim()).filter(Boolean);
      if (typeof val !== 'string' || !choices.includes(val)) {
        invalid.push({
          field_id: fid,
          prompt: def.prompt,
          type: def.field_type,
          constraint: def.constraint,
          reason: `Must be one of: ${choices.join(' | ')} (got '${String(val)}').`,
        });
      } else {
        valid.push(fid);
      }
    } else {
      valid.push(fid);
    }
  }

  return { missing, invalid, valid };
}

export function loadSuppliedPolicyBundle(
  versionLabel: 'V1' | 'V2' | 'V3' | 'V4',
  invalidMasterOverride?: 'duplicate_id.csv' | 'unknown_department.csv' | 'unknown_field.csv' | 'unsafe_closure.csv'
): PolicyCsvBundle {
  if (versionLabel === 'V1') {
    const v1DeptPath = path.join(process.cwd(), 'data', 'department_directory.csv');
    const v1MasterPath = path.join(process.cwd(), 'data', 'grievance_category_master.csv');
    for (const p of [v1DeptPath, v1MasterPath]) {
      if (!fs.existsSync(p)) {
        throw new Error(`Original V1 policy file missing: ${path.relative(process.cwd(), p)}`);
      }
    }
    return {
      versionLabel: 'V1',
      sourceLabel: 'data/ (Original V1 CSVs)',
      departmentCsv: fs.readFileSync(v1DeptPath, 'utf8'),
      masterCsv: fs.readFileSync(v1MasterPath, 'utf8'),
      localRulesCsv: 'category_id,taluka,department_id,sla_days,require_review\n',
      fieldsCsv: 'field_id,prompt,type,constraint\n',
    };
  }

  const folder = path.join(POLICY_UPDATES_DIR, versionLabel);
  const deptPath = path.join(folder, 'department_directory.csv');
  const fieldsPath = path.join(folder, 'fields.csv');
  const localPath = path.join(folder, 'local_rules.csv');
  const masterPath = invalidMasterOverride
    ? path.join(POLICY_UPDATES_DIR, 'invalid_V3', invalidMasterOverride)
    : path.join(folder, 'grievance_category_master.csv');

  for (const p of [deptPath, fieldsPath, localPath, masterPath]) {
    if (!fs.existsSync(p)) {
      throw new Error(`Supplied policy file missing: ${path.relative(process.cwd(), p)}`);
    }
  }

  return {
    versionLabel: invalidMasterOverride ? `${versionLabel}-INVALID(${invalidMasterOverride})` : versionLabel,
    sourceLabel: invalidMasterOverride ? `invalid_V3/${invalidMasterOverride}` : `data/policy_updates/${versionLabel}`,
    departmentCsv: fs.readFileSync(deptPath, 'utf8'),
    masterCsv: fs.readFileSync(masterPath, 'utf8'),
    localRulesCsv: fs.readFileSync(localPath, 'utf8'),
    fieldsCsv: fs.readFileSync(fieldsPath, 'utf8'),
  };
}

export async function getActivePolicyVersion(): Promise<string> {
  const snap = await prisma.policySnapshot.findFirst({ where: { is_active: true }, orderBy: { activated_at: 'desc' } });
  return snap?.version_label || 'V1';
}

export function validatePolicyBundle(bundle: PolicyCsvBundle) {
  const errors: PolicyValidationError[] = [];

  // Hard guard: never import policy_cases.csv as policy or history.
  const srcCheck = `${bundle.versionLabel || ''} ${bundle.sourceLabel || ''}`.toLowerCase();
  if (srcCheck.includes('policy_cases')) {
    errors.push({
      file: 'policy_cases.csv',
      row: 1,
      reason: 'policy_cases.csv is read-only evaluation data and must never be imported as policy or history.',
    });
  }
  for (const [label, csv] of [
    ['department_directory.csv', bundle.departmentCsv],
    ['grievance_category_master.csv', bundle.masterCsv],
    ['local_rules.csv', bundle.localRulesCsv],
    ['fields.csv', bundle.fieldsCsv],
  ] as const) {
    const firstLine = (String(csv || '').split(/\r?\n/, 1)[0] || '').toLowerCase();
    if (firstLine.includes('test_id') && firstLine.includes('submitted_on') && firstLine.includes('answers_json')) {
      errors.push({
        file: label,
        row: 1,
        reason: 'Detected policy_cases.csv schema — policy_cases.csv must never be imported as policy configuration.',
      });
    }
  }

  // 1. Parse department_directory.csv
  const deptParsed = rowsToObjects(bundle.departmentCsv);
  const reqDeptHeaders = ['department_id', 'department_name'];
  for (const h of reqDeptHeaders) {
    if (!deptParsed.headers.includes(h)) {
      errors.push({ file: 'department_directory.csv', row: 1, field: h, reason: `Missing required header '${h}'.` });
    }
  }
  const deptIds = new Set<string>();
  const deptRows: Array<{
    department_id: string;
    department_name: string;
    service_scope: string | null;
    jurisdiction_type: string | null;
    jurisdiction_mapping: string | null;
    contact_email_demo: string | null;
    contact_channel: string | null;
    mock_webhook_id: string | null;
    is_real_contact: boolean;
    notes: string | null;
  }> = [];

  for (const r of deptParsed.rows) {
    const id = r.data.department_id;
    if (!id) {
      errors.push({ file: 'department_directory.csv', row: r.rowNum, field: 'department_id', reason: 'Empty department_id.' });
      continue;
    }
    if (deptIds.has(id)) {
      errors.push({ file: 'department_directory.csv', row: r.rowNum, field: 'department_id', reason: `Duplicate department_id '${id}'.` });
      continue;
    }
    deptIds.add(id);
    deptRows.push({
      department_id: id,
      department_name: r.data.department_name || id,
      service_scope: r.data.service_scope || null,
      jurisdiction_type: r.data.jurisdiction_type || null,
      jurisdiction_mapping: r.data.jurisdiction_mapping || null,
      contact_email_demo: r.data.contact_email_demo || null,
      contact_channel: r.data.contact_channel || null,
      mock_webhook_id: r.data.mock_webhook_id || null,
      is_real_contact: r.data.is_real_contact ? r.data.is_real_contact.toLowerCase() === 'true' : false,
      notes: r.data.notes || null,
    });
  }

  // 2. Parse fields.csv
  const fieldsParsed = rowsToObjects(bundle.fieldsCsv);
  const reqFieldHeaders = ['field_id', 'prompt', 'type'];
  for (const h of reqFieldHeaders) {
    if (!fieldsParsed.headers.includes(h)) {
      errors.push({ file: 'fields.csv', row: 1, field: h, reason: `Missing required header '${h}'.` });
    }
  }
  const fieldMap = new Map<string, { field_id: string; prompt: string; field_type: string; constraint: string | null }>();
  const validFieldTypes = new Set(['text', 'integer', 'boolean', 'enum']);

  for (const r of fieldsParsed.rows) {
    const fid = r.data.field_id;
    if (!fid) {
      errors.push({ file: 'fields.csv', row: r.rowNum, field: 'field_id', reason: 'Empty field_id.' });
      continue;
    }
    if (fieldMap.has(fid)) {
      errors.push({ file: 'fields.csv', row: r.rowNum, field: 'field_id', reason: `Duplicate field_id '${fid}'.` });
      continue;
    }
    const ftype = (r.data.type || '').toLowerCase();
    if (!validFieldTypes.has(ftype)) {
      errors.push({ file: 'fields.csv', row: r.rowNum, field: 'type', reason: `Invalid field type '${r.data.type}' for '${fid}' (allowed: text, integer, boolean, enum).` });
      continue;
    }
    const constraint = r.data.constraint || null;
    if (ftype === 'integer' && constraint && !/^-?\d+\.\.-?\d+$/.test(constraint)) {
      errors.push({ file: 'fields.csv', row: r.rowNum, field: 'constraint', reason: `Invalid integer range '${constraint}' for '${fid}' (expected a..b).` });
    }
    if (ftype === 'enum' && (!constraint || constraint.split('|').filter(Boolean).length === 0)) {
      errors.push({ file: 'fields.csv', row: r.rowNum, field: 'constraint', reason: `Enum field '${fid}' requires pipe-separated choices.` });
    }
    fieldMap.set(fid, { field_id: fid, prompt: r.data.prompt || fid, field_type: ftype, constraint });
  }

  // 3. Parse grievance_category_master.csv
  const masterParsed = rowsToObjects(bundle.masterCsv);
  const reqMasterHeaders = [
    'category_id',
    'category',
    'subcategory',
    'responsible_department_id',
    'responsible_department',
    'sla_days',
    'sensitive',
    'identity_hiding',
    'default_priority',
    'auto_resolution_allowed',
  ];
  for (const h of reqMasterHeaders) {
    if (!masterParsed.headers.includes(h)) {
      errors.push({ file: 'grievance_category_master.csv', row: 1, field: h, reason: `Missing required header '${h}'.` });
    }
  }
  const catIds = new Set<string>();
  const masterRows: Array<{
    category_id: string;
    category: string;
    subcategory: string;
    responsible_department_id: string;
    responsible_department: string;
    default_assignee: string | null;
    sla_days: number;
    sensitive: boolean;
    identity_hiding: boolean;
    default_priority: string;
    auto_resolution_allowed: boolean;
    policy_note: string | null;
    required_fields: string | null;
    evidence_mode: string | null;
    escalation_hours: string | null;
  }> = [];

  for (const r of masterParsed.rows) {
    const cid = r.data.category_id;
    if (!cid) {
      errors.push({ file: 'grievance_category_master.csv', row: r.rowNum, field: 'category_id', reason: 'Empty category_id.' });
      continue;
    }
    if (catIds.has(cid)) {
      errors.push({ file: 'grievance_category_master.csv', row: r.rowNum, field: 'category_id', reason: `Duplicate category_id '${cid}'.` });
      continue;
    }
    catIds.add(cid);

    const depId = r.data.responsible_department_id;
    if (!deptIds.has(depId)) {
      errors.push({
        file: 'grievance_category_master.csv',
        row: r.rowNum,
        field: 'responsible_department_id',
        reason: `Unknown department_id '${depId}' referenced by '${cid}' (not found in department_directory.csv).`,
      });
    }

    const slaDays = parsePositiveInt(r.data.sla_days, 'sla_days', 'grievance_category_master.csv', r.rowNum, errors);
    const sensitive = parseExactBool(r.data.sensitive, 'sensitive', 'grievance_category_master.csv', r.rowNum, errors);
    const identityHiding = parseExactBool(r.data.identity_hiding, 'identity_hiding', 'grievance_category_master.csv', r.rowNum, errors);
    const autoAllowed = parseExactBool(r.data.auto_resolution_allowed, 'auto_resolution_allowed', 'grievance_category_master.csv', r.rowNum, errors);

    if ((sensitive || identityHiding) && autoAllowed) {
      errors.push({
        file: 'grievance_category_master.csv',
        row: r.rowNum,
        field: 'auto_resolution_allowed',
        reason: `Unsafe auto-closure forbidden on protected category '${cid}' (sensitive=${sensitive}, identity_hiding=${identityHiding}, auto_resolution_allowed=True).`,
      });
    }

    const reqFieldsRaw = (r.data.required_fields || '').trim();
    if (reqFieldsRaw) {
      const fids = reqFieldsRaw.split('|').map((x) => x.trim()).filter(Boolean);
      for (const fid of fids) {
        if (!fieldMap.has(fid)) {
          errors.push({
            file: 'grievance_category_master.csv',
            row: r.rowNum,
            field: 'required_fields',
            reason: `Unknown field '${fid}' referenced by '${cid}' (not found in fields.csv).`,
          });
        }
      }
    }

    const evidenceMode = (r.data.evidence_mode || '').trim() || null;
    if (evidenceMode && !['before_after', 'officer_note'].includes(evidenceMode)) {
      errors.push({
        file: 'grievance_category_master.csv',
        row: r.rowNum,
        field: 'evidence_mode',
        reason: `Invalid evidence_mode '${evidenceMode}' on '${cid}' (allowed: before_after, officer_note).`,
      });
    }

    const escHours = (r.data.escalation_hours || '').trim() || null;
    if (escHours) {
      const m = escHours.match(/^(\d+)\|(\d+)$/);
      if (!m || Number(m[1]) <= 0 || Number(m[2]) <= 0) {
        errors.push({
          file: 'grievance_category_master.csv',
          row: r.rowNum,
          field: 'escalation_hours',
          reason: `Invalid escalation_hours '${escHours}' on '${cid}' (expected positive supervisor|senior integers, e.g. 12|6).`,
        });
      }
    }

    masterRows.push({
      category_id: cid,
      category: r.data.category || cid,
      subcategory: r.data.subcategory || '',
      responsible_department_id: depId,
      responsible_department: r.data.responsible_department || depId,
      default_assignee: r.data.default_assignee || null,
      sla_days: slaDays,
      sensitive,
      identity_hiding: identityHiding,
      default_priority: (r.data.default_priority || 'MEDIUM').toUpperCase(),
      auto_resolution_allowed: autoAllowed,
      policy_note: r.data.policy_note || null,
      required_fields: reqFieldsRaw || null,
      evidence_mode: evidenceMode,
      escalation_hours: escHours,
    });
  }

  // 4. Parse local_rules.csv
  const localParsed = rowsToObjects(bundle.localRulesCsv);
  const reqLocalHeaders = ['category_id', 'taluka', 'department_id', 'sla_days', 'require_review'];
  for (const h of reqLocalHeaders) {
    if (!localParsed.headers.includes(h)) {
      errors.push({ file: 'local_rules.csv', row: 1, field: h, reason: `Missing required header '${h}'.` });
    }
  }
  const localKeys = new Set<string>();
  const localRows: Array<{
    category_id: string;
    taluka: string;
    department_id: string;
    sla_days: number;
    require_review: boolean;
  }> = [];

  for (const r of localParsed.rows) {
    const cid = r.data.category_id;
    const taluka = r.data.taluka;
    const key = `${cid}::${taluka.toLowerCase()}`;
    if (!cid || !taluka) {
      errors.push({ file: 'local_rules.csv', row: r.rowNum, reason: 'Missing category_id or taluka.' });
      continue;
    }
    if (localKeys.has(key)) {
      errors.push({ file: 'local_rules.csv', row: r.rowNum, reason: `Duplicate local rule for (${cid}, ${taluka}).` });
      continue;
    }
    localKeys.add(key);

    if (!catIds.has(cid)) {
      errors.push({ file: 'local_rules.csv', row: r.rowNum, field: 'category_id', reason: `Unknown category_id '${cid}' in local_rules.csv.` });
    }
    if (!deptIds.has(r.data.department_id)) {
      errors.push({ file: 'local_rules.csv', row: r.rowNum, field: 'department_id', reason: `Unknown department_id '${r.data.department_id}' in local_rules.csv.` });
    }
    const slaDays = parsePositiveInt(r.data.sla_days, 'sla_days', 'local_rules.csv', r.rowNum, errors);
    const reqRev = parseExactBool(r.data.require_review, 'require_review', 'local_rules.csv', r.rowNum, errors);

    localRows.push({ category_id: cid, taluka, department_id: r.data.department_id, sla_days: slaDays, require_review: reqRev });
  }

  return { errors, deptRows, fieldMap, masterRows, localRows };
}

/**
 * Matches an open complaint to its master category row by category_master_id first,
 * falling back to normalized category/subcategory match for legacy V1 cases.
 */
function findMatchingMaster(
  complaint: { category_master_id: string | null; category: string; subcategory: string | null },
  masterRows: PolicyCaseMasterRow[]
) {
  if (complaint.category_master_id) {
    const exact = masterRows.find((m) => m.category_id === complaint.category_master_id);
    if (exact) return exact;
  }
  const catL = (complaint.category || '').toLowerCase();
  const subL = (complaint.subcategory || '').toLowerCase();
  if (catL.includes('pothole') || subL.includes('pothole') || catL.includes('road damage')) {
    return masterRows.find((m) => m.category_id === 'C001') || null;
  }
  if (catL.includes('footpath') || subL.includes('footpath')) {
    return masterRows.find((m) => m.category_id === 'C002') || null;
  }
  if (catL.includes('leak') && catL.includes('water')) {
    return masterRows.find((m) => m.category_id === 'C003') || null;
  }
  if (catL.includes('irregular water') || catL.includes('water supply')) {
    return masterRows.find((m) => m.category_id === 'C004') || null;
  }
  if (catL.includes('contaminated') || catL.includes('water quality')) {
    return masterRows.find((m) => m.category_id === 'C005') || null;
  }
  if (catL.includes('garbage not collected') || catL.includes('missed waste')) {
    return masterRows.find((m) => m.category_id === 'C006') || null;
  }
  if (catL.includes('open dumping')) {
    return masterRows.find((m) => m.category_id === 'C007') || null;
  }
  if (catL.includes('drain') || catL.includes('gutter') || catL.includes('wastewater')) {
    return masterRows.find((m) => m.category_id === 'C008') || null;
  }
  if (catL.includes('streetlight')) {
    return masterRows.find((m) => m.category_id === 'C009') || null;
  }
  return (
    masterRows.find(
      (m) => m.category.toLowerCase() === catL && (!subL || m.subcategory.toLowerCase() === subL)
    ) ||
    masterRows.find((m) => m.category.toLowerCase() === catL) ||
    null
  );
}

export interface VersionedPolicyInventoryRow {
  version: string;
  isActive: boolean;
  storedDepartments: number;
  storedCategories: number;
  storedFields: number;
  storedLocalRules: number;
  snapshotDepartments: number;
  snapshotCategories: number;
  snapshotFields: number;
  snapshotLocalRules: number;
  activatedBy: string | null;
  activatedAt: string | null;
  hasSeparateRows: boolean;
}

export async function getVersionedPolicyInventory(): Promise<VersionedPolicyInventoryRow[]> {
  const [snapshots, deptGroups, catGroups, fieldGroups, ruleGroups] = await Promise.all([
    prisma.policySnapshot.findMany({ orderBy: { version_label: 'asc' } }),
    prisma.policyDepartmentVersion.groupBy({ by: ['policy_version'], _count: { _all: true } }).catch(() => []),
    prisma.policyCategoryVersion.groupBy({ by: ['policy_version'], _count: { _all: true } }).catch(() => []),
    prisma.policyFieldVersion.groupBy({ by: ['policy_version'], _count: { _all: true } }).catch(() => []),
    prisma.policyLocalRuleVersion.groupBy({ by: ['policy_version'], _count: { _all: true } }).catch(() => []),
  ]);

  const toMap = (rows: Array<{ policy_version: string; _count: { _all: number } }>) =>
    new Map(rows.map((r) => [r.policy_version, r._count._all]));
  const dMap = toMap(deptGroups as any);
  const cMap = toMap(catGroups as any);
  const fMap = toMap(fieldGroups as any);
  const rMap = toMap(ruleGroups as any);

  const allVersions = new Set<string>([
    ...snapshots.map((s) => s.version_label),
    ...Array.from(dMap.keys()),
    ...Array.from(cMap.keys()),
  ]);
  const snapByVer = new Map(snapshots.map((s) => [s.version_label, s]));

  return Array.from(allVersions)
    .sort()
    .map((ver) => {
      const snap = snapByVer.get(ver);
      const sd = dMap.get(ver) ?? 0;
      const sc = cMap.get(ver) ?? 0;
      const sf = fMap.get(ver) ?? 0;
      const sr = rMap.get(ver) ?? 0;
      return {
        version: ver,
        isActive: Boolean(snap?.is_active),
        storedDepartments: sd,
        storedCategories: sc,
        storedFields: sf,
        storedLocalRules: sr,
        snapshotDepartments: snap?.department_count ?? 0,
        snapshotCategories: snap?.category_count ?? 0,
        snapshotFields: snap?.field_count ?? 0,
        snapshotLocalRules: snap?.local_rule_count ?? 0,
        activatedBy: snap?.activated_by ?? null,
        activatedAt: snap?.activated_at ? snap.activated_at.toISOString() : null,
        hasSeparateRows: sd > 0 || sc > 0,
      };
    });
}

/**
 * Seeds the immutable V1 snapshot into the 4 versioned policy tables without switching the active version.
 */
export async function ensureV1SnapshotSeeded() {
  const existing = await prisma.policyDepartmentVersion.count({ where: { policy_version: 'V1' } });
  if (existing > 0) return { seeded: false, version: 'V1' };
  const bundle = loadSuppliedPolicyBundle('V1');
  const validated = validatePolicyBundle(bundle);
  if (validated.errors.length > 0) {
    throw new Error(`Failed to validate V1 baseline: ${validated.errors[0].reason}`);
  }
  await prisma.$transaction(async (tx) => {
    await tx.policyDepartmentVersion.createMany({
      data: validated.deptRows.map((d) => ({ policy_version: 'V1', ...d })),
      skipDuplicates: true,
    });
    await tx.policyCategoryVersion.createMany({
      data: validated.masterRows.map((m) => ({ policy_version: 'V1', ...m })),
      skipDuplicates: true,
    });
    await tx.policySnapshot.upsert({
      where: { version_label: 'V1' },
      update: {
        department_count: validated.deptRows.length,
        category_count: validated.masterRows.length,
        local_rule_count: validated.localRows.length,
        field_count: validated.fieldMap.size,
      },
      create: {
        version_label: 'V1',
        is_active: false,
        department_count: validated.deptRows.length,
        category_count: validated.masterRows.length,
        local_rule_count: validated.localRows.length,
        field_count: validated.fieldMap.size,
        activated_by: 'SYSTEM_V1_SEED',
      },
    });
  });
  return { seeded: true, version: 'V1', departments: validated.deptRows.length, categories: validated.masterRows.length };
}

export function computeCanonicalBundleHash(validated: {
  deptRows: Array<{
    department_id: string;
    department_name: string;
    service_scope: string | null;
    jurisdiction_type: string | null;
    jurisdiction_mapping: string | null;
    contact_email_demo: string | null;
    contact_channel: string | null;
    mock_webhook_id: string | null;
    is_real_contact: boolean;
    notes: string | null;
  }>;
  masterRows: Array<{
    category_id: string;
    category: string;
    subcategory: string;
    responsible_department_id: string;
    responsible_department: string;
    default_assignee: string | null;
    sla_days: number;
    sensitive: boolean;
    identity_hiding: boolean;
    default_priority: string;
    auto_resolution_allowed: boolean;
    policy_note: string | null;
    required_fields: string | null;
    evidence_mode: string | null;
    escalation_hours: string | null;
  }>;
  fieldRows: Array<{
    field_id: string;
    prompt: string;
    field_type: string;
    constraint: string | null;
  }>;
  localRows: Array<{
    category_id: string;
    taluka: string;
    department_id: string;
    sla_days: number;
    require_review: boolean;
  }>;
}): string {
  const canonical = {
    departments: [...validated.deptRows]
      .sort((a, b) => a.department_id.localeCompare(b.department_id))
      .map((d) => [
        d.department_id,
        d.department_name,
        d.service_scope || '',
        d.jurisdiction_type || '',
        d.jurisdiction_mapping || '',
        d.contact_email_demo || '',
        d.contact_channel || '',
        d.mock_webhook_id || '',
        Boolean(d.is_real_contact),
        d.notes || '',
      ]),
    categories: [...validated.masterRows]
      .sort((a, b) => a.category_id.localeCompare(b.category_id))
      .map((m) => [
        m.category_id,
        m.category,
        m.subcategory,
        m.responsible_department_id,
        m.responsible_department,
        m.default_assignee || '',
        m.sla_days,
        Boolean(m.sensitive),
        Boolean(m.identity_hiding),
        m.default_priority,
        Boolean(m.auto_resolution_allowed),
        m.policy_note || '',
        m.required_fields || '',
        m.evidence_mode || '',
        m.escalation_hours || '',
      ]),
    fields: [...validated.fieldRows]
      .sort((a, b) => a.field_id.localeCompare(b.field_id))
      .map((f) => [f.field_id, f.prompt, f.field_type, f.constraint || '']),
    localRules: [...validated.localRows]
      .sort((a, b) => `${a.category_id}::${a.taluka}`.localeCompare(`${b.category_id}::${b.taluka}`))
      .map((lr) => [lr.category_id, lr.taluka, lr.department_id, lr.sla_days, Boolean(lr.require_review)]),
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export interface PolicyCaseMasterRow {
  category_id: string;
  category: string;
  subcategory: string;
  responsible_department_id: string;
  responsible_department: string;
  default_assignee?: string | null;
  sla_days: number;
  sensitive: boolean;
  identity_hiding: boolean;
  default_priority?: string;
  auto_resolution_allowed: boolean;
  policy_note?: string | null;
  required_fields: string | null;
  evidence_mode: string | null;
  escalation_hours: string | null;
}

export interface PolicyCaseEvaluation {
  ok: boolean;
  failureReason: 'MISSING_CATEGORY' | 'MISSING_TALUKA' | null;
  master: PolicyCaseMasterRow | null;
  localRule: {
    category_id: string;
    taluka: string;
    department_id: string;
    sla_days: number;
    require_review: boolean;
  } | null;
  effDeptId: string | null;
  effDeptName: string | null;
  effSlaDays: number;
  masterRequiresReview: boolean;
  effRequireReview: boolean;
  reviewReasons: string[];
  reviewReasonText: string | null;
  newDeadline: Date | null;
  isOverdueStrict: boolean;
  isOverdueInclusive: boolean;
  fieldValidation: FieldValidationResult;
  missingList: string[];
  followupRequired: boolean;
  evidenceMode: string | null;
  escalationHours: { supervisorHours: number; seniorHours: number; raw: string };
}

/**
 * Pure shared evaluator for policy rules (local rule > master default, original submission date + SLA days,
 * mandatory review protections, dynamic field validation, evidence mode, escalation hours, and overdue status).
 * Reused identically by both activatePolicyBundle() and read-only batch checks on policy_cases.csv.
 */
export function evaluateCaseUnderPolicyBundle(params: {
  complaint: {
    category_master_id?: string | null;
    category?: string;
    subcategory?: string | null;
    taluka?: string | null;
    created_at: Date;
    sensitive_flag?: boolean;
    identity_protection_flag?: boolean;
    answers_json?: string | Record<string, unknown> | null;
  };
  deptById: Map<string, { department_id: string; department_name: string }>;
  masterById: Map<string, PolicyCaseMasterRow>;
  masterRows: PolicyCaseMasterRow[];
  localByKey: Map<string, { category_id: string; taluka: string; department_id: string; sla_days: number; require_review: boolean }>;
  fieldMap: Map<string, { field_id: string; prompt: string; field_type: string; constraint: string | null }>;
  versionLabel: string;
  referenceDate?: Date;
}): PolicyCaseEvaluation {
  const { complaint, deptById, masterById, masterRows, localByKey, fieldMap, versionLabel, referenceDate } = params;
  const master = complaint.category_master_id
    ? masterById.get(complaint.category_master_id) || null
    : findMatchingMaster(
        {
          category_master_id: complaint.category_master_id || null,
          category: complaint.category || '',
          subcategory: complaint.subcategory || null,
        },
        masterRows
      );

  if (!master) {
    return {
      ok: false,
      failureReason: 'MISSING_CATEGORY',
      master: null,
      localRule: null,
      effDeptId: null,
      effDeptName: null,
      effSlaDays: 0,
      masterRequiresReview: true,
      effRequireReview: true,
      reviewReasons: ['missing_or_unmatched_category'],
      reviewReasonText: `Policy ${versionLabel}: category missing or unmatched (no guessing) — flagged for manual review.`,
      newDeadline: null,
      isOverdueStrict: false,
      isOverdueInclusive: false,
      fieldValidation: { missing: [], invalid: [], valid: [] },
      missingList: [],
      followupRequired: false,
      evidenceMode: null,
      escalationHours: parseEscalationHours(null),
    };
  }

  const escalationHours = parseEscalationHours(master.escalation_hours);
  const talukaKey = (complaint.taluka || '').trim();
  if (!talukaKey) {
    const masterRequiresReview = Boolean(
      master.sensitive ||
        master.identity_hiding ||
        !master.auto_resolution_allowed ||
        complaint.sensitive_flag ||
        complaint.identity_protection_flag
    );
    return {
      ok: false,
      failureReason: 'MISSING_TALUKA',
      master,
      localRule: null,
      effDeptId: null,
      effDeptName: null,
      effSlaDays: 0,
      masterRequiresReview,
      effRequireReview: true,
      reviewReasons: ['missing_taluka'],
      reviewReasonText: `Policy ${versionLabel}: taluka missing on '${master.category_id}' (no guessing) — flagged for manual review.`,
      newDeadline: null,
      isOverdueStrict: false,
      isOverdueInclusive: false,
      fieldValidation: { missing: [], invalid: [], valid: [] },
      missingList: [],
      followupRequired: false,
      evidenceMode: master.evidence_mode,
      escalationHours,
    };
  }

  // Local rule first, otherwise category default (exact category_id + taluka match!)
  const localRule = localByKey.get(`${master.category_id}::${talukaKey.toLowerCase()}`) || null;
  const effDeptId = localRule ? localRule.department_id : master.responsible_department_id;
  const effDeptName = deptById.get(effDeptId)?.department_name || master.responsible_department;
  const effSlaDays = localRule ? localRule.sla_days : master.sla_days;

  // Sensitive, identity-hidden, or auto_resolution_allowed=False ALWAYS need human review.
  // localRule.require_review=False can NEVER remove master protections!
  const masterRequiresReview = Boolean(
    master.sensitive ||
      master.identity_hiding ||
      !master.auto_resolution_allowed ||
      complaint.sensitive_flag ||
      complaint.identity_protection_flag
  );
  const effRequireReview = Boolean(masterRequiresReview || localRule?.require_review);

  const reviewReasons: string[] = [];
  if (master.sensitive || complaint.sensitive_flag) reviewReasons.push('sensitive');
  if (master.identity_hiding || complaint.identity_protection_flag) reviewReasons.push('identity_hiding');
  if (!master.auto_resolution_allowed) reviewReasons.push('auto_resolution_allowed=False');
  if (localRule?.require_review) reviewReasons.push(`local_rule(${master.category_id},${talukaKey}).require_review=True`);
  const reviewReasonText = effRequireReview
    ? `Policy ${versionLabel}: human review required (${reviewReasons.join(', ')}).`
    : null;

  // Always compute deadline from ORIGINAL submission date!
  const newDeadline = new Date(complaint.created_at.getTime() + effSlaDays * 24 * 60 * 60 * 1000);
  const isOverdueStrict = Boolean(referenceDate && newDeadline.getTime() < referenceDate.getTime());
  const isOverdueInclusive = Boolean(referenceDate && newDeadline.getTime() <= referenceDate.getTime());

  const reqFieldIds = (master.required_fields || '').split('|').map((x) => x.trim()).filter(Boolean);
  const fieldValidation = validateDynamicAnswers(reqFieldIds, fieldMap, complaint.answers_json);
  const missingList = [
    ...fieldValidation.missing.map((x) => x.field_id),
    ...fieldValidation.invalid.map((x) => `${x.field_id} (invalid: ${x.reason})`),
  ];

  return {
    ok: true,
    failureReason: null,
    master,
    localRule,
    effDeptId,
    effDeptName,
    effSlaDays,
    masterRequiresReview,
    effRequireReview,
    reviewReasons,
    reviewReasonText,
    newDeadline,
    isOverdueStrict,
    isOverdueInclusive,
    fieldValidation,
    missingList,
    followupRequired: missingList.length > 0,
    evidenceMode: master.evidence_mode,
    escalationHours,
  };
}

/**
 * Atomically validates and activates a full policy snapshot (V1/V2/V3/V4 or uploaded CSV bundle).
 * Stores every version separately in policy_*_versions tables without overwriting other versions.
 * Re-evaluates open complaints preserving ID, original submission date, and history (unless applyToOpenCases=false).
 */
export async function activatePolicyBundle(
  bundle: PolicyCsvBundle,
  actorName = 'Administrator',
  options?: { applyToOpenCases?: boolean }
): Promise<PolicyActivationResult> {
  const applyToOpenCases = options?.applyToOpenCases !== false;
  const currentActive = await getActivePolicyVersion();
  const validated = validatePolicyBundle(bundle);

  if (validated.errors.length > 0) {
    await prisma.policyActivationLog.create({
      data: {
        attempted_version: bundle.versionLabel,
        source_label: bundle.sourceLabel || null,
        status: 'REJECTED',
        errors_json: JSON.stringify(validated.errors.slice(0, 50)),
        affected_open_cases: 0,
        created_work_orders: 0,
        skipped_work_orders: 0,
        actor_name: actorName,
        summary: `Rejected with ${validated.errors.length} validation error(s). Active version '${currentActive}' unchanged.`,
      },
    });
    await prisma.auditLog.create({
      data: {
        actor_type: 'ADMIN',
        action: 'POLICY_UPDATE_REJECTED',
        entity_type: 'POLICY_SNAPSHOT',
        entity_id: bundle.versionLabel,
        new_values: JSON.stringify({
          reason: `Rejected ${bundle.versionLabel}: ${validated.errors[0].file} row ${validated.errors[0].row} — ${validated.errors[0].reason}`.slice(0, 480),
          errorCount: validated.errors.length,
          activeVersionStill: currentActive,
        }),
      },
    });

    return {
      ok: false,
      status: 'REJECTED',
      versionLabel: bundle.versionLabel,
      activeVersion: currentActive,
      errors: validated.errors,
      summary: {
        departments: validated.deptRows.length,
        categories: validated.masterRows.length,
        localRules: validated.localRows.length,
        fields: validated.fieldMap.size,
        affectedOpenCases: 0,
        createdWorkOrders: 0,
        skippedWorkOrders: 0,
      },
      openCaseUpdates: [],
      message: `Validation failed (${validated.errors.length} error(s)). Previous version '${currentActive}' remains active with zero partial changes.`,
    };
  }

  const incomingHash = computeCanonicalBundleHash({
    deptRows: validated.deptRows,
    masterRows: validated.masterRows,
    fieldRows: Array.from(validated.fieldMap.values()),
    localRows: validated.localRows,
  });

  // Reject reused version name with DIFFERENT content (never silently skip rows!)
  const existingSnap = await prisma.policySnapshot.findUnique({ where: { version_label: bundle.versionLabel } });
  let storedHash: string | null = existingSnap?.content_hash || null;
  if (!storedHash) {
    const [sd, sc, sf, sl] = await Promise.all([
      prisma.policyDepartmentVersion.findMany({ where: { policy_version: bundle.versionLabel } }),
      prisma.policyCategoryVersion.findMany({ where: { policy_version: bundle.versionLabel } }),
      prisma.policyFieldVersion.findMany({ where: { policy_version: bundle.versionLabel } }),
      prisma.policyLocalRuleVersion.findMany({ where: { policy_version: bundle.versionLabel } }),
    ]);
    if (sd.length > 0 || sc.length > 0 || sf.length > 0 || sl.length > 0) {
      storedHash = computeCanonicalBundleHash({
        deptRows: sd,
        masterRows: sc,
        fieldRows: sf,
        localRows: sl,
      });
    }
  }
  if (storedHash && storedHash !== incomingHash) {
    const mismatchErr: PolicyValidationError = {
      file: 'bundle',
      row: 1,
      field: 'version_label',
      reason: `Version '${bundle.versionLabel}' already exists with different content (hash mismatch: stored=${storedHash.slice(0, 12)}, incoming=${incomingHash.slice(0, 12)}). Use a new version name instead of modifying an existing version.`,
    };
    await prisma.policyActivationLog.create({
      data: {
        attempted_version: bundle.versionLabel,
        source_label: bundle.sourceLabel || null,
        status: 'REJECTED',
        errors_json: JSON.stringify([mismatchErr]),
        affected_open_cases: 0,
        created_work_orders: 0,
        skipped_work_orders: 0,
        actor_name: actorName,
        summary: `Rejected reused version '${bundle.versionLabel}' due to content hash mismatch. Active version '${currentActive}' unchanged.`,
      },
    });
    await prisma.auditLog.create({
      data: {
        actor_type: 'ADMIN',
        action: 'POLICY_VERSION_CONTENT_MISMATCH',
        entity_type: 'POLICY_SNAPSHOT',
        entity_id: bundle.versionLabel,
        new_values: JSON.stringify({
          storedHashPrefix: storedHash.slice(0, 12),
          incomingHashPrefix: incomingHash.slice(0, 12),
          activeVersionStill: currentActive,
        }),
      },
    });
    return {
      ok: false,
      status: 'REJECTED',
      versionLabel: bundle.versionLabel,
      activeVersion: currentActive,
      errors: [mismatchErr],
      summary: {
        departments: validated.deptRows.length,
        categories: validated.masterRows.length,
        localRules: validated.localRows.length,
        fields: validated.fieldMap.size,
        affectedOpenCases: 0,
        createdWorkOrders: 0,
        skippedWorkOrders: 0,
      },
      openCaseUpdates: [],
      message: mismatchErr.reason,
    };
  }

  const deptById = new Map(validated.deptRows.map((d) => [d.department_id, d]));
  const masterById = new Map(validated.masterRows.map((m) => [m.category_id, m]));
  const localByKey = new Map(
    validated.localRows.map((lr) => [`${lr.category_id}::${lr.taluka.toLowerCase()}`, lr])
  );
  const isRepeatActivation = currentActive === bundle.versionLabel;

  let createdWorkOrders = 0;
  let skippedWorkOrders = 0;
  let changedOpenCases = 0;
  const openCaseUpdates: PolicyActivationResult['openCaseUpdates'] = [];

  await prisma.$transaction(
    async (tx) => {
      // 0. Persist complete, immutable per-version snapshot rows (1 batch per table; never overwrites any other version!)
      const fieldArr = Array.from(validated.fieldMap.values());
      if (validated.deptRows.length > 0) {
        await tx.policyDepartmentVersion.createMany({
          data: validated.deptRows.map((d) => ({ policy_version: bundle.versionLabel, ...d })),
          skipDuplicates: true,
        });
      }
      if (validated.masterRows.length > 0) {
        await tx.policyCategoryVersion.createMany({
          data: validated.masterRows.map((m) => ({ policy_version: bundle.versionLabel, ...m })),
          skipDuplicates: true,
        });
      }
      if (fieldArr.length > 0) {
        await tx.policyFieldVersion.createMany({
          data: fieldArr.map((f) => ({ policy_version: bundle.versionLabel, ...f })),
          skipDuplicates: true,
        });
      }
      if (validated.localRows.length > 0) {
        await tx.policyLocalRuleVersion.createMany({
          data: validated.localRows.map((lr) => ({ policy_version: bundle.versionLabel, ...lr })),
          skipDuplicates: true,
        });
      }

      // 1. Update active runtime department_directory projection (keep FKs intact; mark others inactive)
      await tx.departmentDirectory.updateMany({ data: { is_active_in_version: false } });
      for (const d of validated.deptRows) {
        await tx.departmentDirectory.upsert({
          where: { department_id: d.department_id },
          update: {
            department_name: d.department_name,
            service_scope: d.service_scope,
            jurisdiction_type: d.jurisdiction_type,
            jurisdiction_mapping: d.jurisdiction_mapping,
            contact_email_demo: d.contact_email_demo,
            contact_channel: d.contact_channel,
            mock_webhook_id: d.mock_webhook_id,
            is_real_contact: d.is_real_contact,
            notes: d.notes,
            is_active_in_version: true,
            data_origin: `POLICY_${bundle.versionLabel}`,
          },
          create: { ...d, is_active_in_version: true, data_origin: `POLICY_${bundle.versionLabel}` },
        });
      }

      // 2. Update active runtime grievance_category_master projection (keep FKs intact; mark others inactive)
      await tx.grievanceCategoryMaster.updateMany({ data: { is_active_in_version: false } });
      for (const m of validated.masterRows) {
        await tx.grievanceCategoryMaster.upsert({
          where: { category_id: m.category_id },
          update: {
            category: m.category,
            subcategory: m.subcategory,
            responsible_department_id: m.responsible_department_id,
            responsible_department: m.responsible_department,
            default_assignee: m.default_assignee,
            sla_days: m.sla_days,
            sensitive: m.sensitive,
            identity_hiding: m.identity_hiding,
            default_priority: m.default_priority,
            auto_resolution_allowed: m.auto_resolution_allowed,
            policy_note: m.policy_note,
            required_fields: m.required_fields,
            evidence_mode: m.evidence_mode,
            escalation_hours: m.escalation_hours,
            is_active_in_version: true,
            data_origin: `POLICY_${bundle.versionLabel}`,
          },
          create: { ...m, is_active_in_version: true, data_origin: `POLICY_${bundle.versionLabel}` },
        });
      }

      // 3. Replace active runtime local rules & dynamic fields (full history stays in policy_*_versions!)
      await tx.policyLocalRule.deleteMany({});
      if (validated.localRows.length > 0) {
        await tx.policyLocalRule.createMany({
          data: validated.localRows.map((lr) => ({
            ...lr,
            policy_version: bundle.versionLabel,
          })),
        });
      }

      await tx.policyFieldDef.deleteMany({});
      if (fieldArr.length > 0) {
        await tx.policyFieldDef.createMany({
          data: fieldArr.map((f) => ({ ...f, policy_version: bundle.versionLabel })),
        });
      }

      // 4. Mark snapshot active and persist canonical content_hash (never alters V5 snapshot counts or rows)
      await tx.policySnapshot.updateMany({ data: { is_active: false } });
      await tx.policySnapshot.upsert({
        where: { version_label: bundle.versionLabel },
        update: {
          is_active: true,
          department_count: validated.deptRows.length,
          category_count: validated.masterRows.length,
          local_rule_count: validated.localRows.length,
          field_count: validated.fieldMap.size,
          content_hash: incomingHash,
          activated_by: actorName,
          activated_at: new Date(),
        },
        create: {
          version_label: bundle.versionLabel,
          is_active: true,
          department_count: validated.deptRows.length,
          category_count: validated.masterRows.length,
          local_rule_count: validated.localRows.length,
          field_count: validated.fieldMap.size,
          content_hash: incomingHash,
          activated_by: actorName,
        },
      });

      await tx.policyVersion.updateMany({ data: { is_current: false } });
      await tx.policyVersion.create({
        data: {
          policy_name: 'JanSahayak Live Policy Snapshot',
          version_number: bundle.versionLabel,
          rules_content: JSON.stringify({
            departments: validated.deptRows.length,
            categories: validated.masterRows.length,
            localRules: validated.localRows.length,
            fields: Array.from(validated.fieldMap.keys()),
          }),
          is_current: true,
        },
      });

      // 5. Re-evaluate OPEN complaints (skipped only when caller explicitly requests metadata-only switch)
      const openComplaints = applyToOpenCases
        ? await tx.complaint.findMany({
            where: {
              status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON', 'DRAFT'] },
            },
            include: { department: true },
          })
        : [];

      // Preload D001..D028 departments, duty officers, pending reviews, and active work orders (avoid N+1 on Neon)
      const [allAppDepts, allOfficers, pendingReviews, existingWos] = applyToOpenCases
        ? await Promise.all([
            tx.department.findMany({ select: { id: true, code: true, name: true } }),
            tx.officer.findMany({
              where: { is_available: true },
              select: { id: true, department_id: true, employee_id: true },
              orderBy: { employee_id: 'asc' },
            }),
            tx.humanReview.findMany({
              where: { status: 'PENDING' },
              select: { complaint_id: true },
            }),
            tx.workOrder.findMany({
              where: {
                complaint_id: { in: openComplaints.map((x) => x.id) },
              },
              select: {
                id: true,
                complaint_id: true,
                action_key: true,
                idempotency_key: true,
                policy_version_tag: true,
                is_active: true,
                status: true,
              },
            }),
          ])
        : [[], [], [], []];

      const appDeptByCode = new Map(allAppDepts.map((d) => [d.code.toUpperCase(), d]));
      const dutyOfficerByDeptId = new Map<string, string>();
      for (const o of allOfficers) {
        const cur = dutyOfficerByDeptId.get(o.department_id);
        if (!cur || o.employee_id.startsWith('DEMO-DO-')) {
          dutyOfficerByDeptId.set(o.department_id, o.id);
        }
      }
      const pendingReviewSet = new Set(pendingReviews.map((r) => r.complaint_id));
      const wosByComplaintId = new Map<string, typeof existingWos>();
      for (const wo of existingWos) {
        const arr = wosByComplaintId.get(wo.complaint_id) || [];
        arr.push(wo);
        wosByComplaintId.set(wo.complaint_id, arr);
      }

      const ensurePendingReview = async (complaintId: string, reason: string) => {
        if (pendingReviewSet.has(complaintId)) return;
        await tx.humanReview.create({
          data: {
            complaint_id: complaintId,
            review_reason: reason,
            status: 'PENDING',
          },
        });
        pendingReviewSet.add(complaintId);
      };

      for (const c of openComplaints) {
        const prevDeptLabel = c.master_department_name || c.department?.name || c.department_id;
        const prevDeadlineIso = c.sla_deadline.toISOString();
        const evCase = evaluateCaseUnderPolicyBundle({
          complaint: c,
          deptById,
          masterById,
          masterRows: validated.masterRows,
          localByKey,
          fieldMap: validated.fieldMap,
          versionLabel: bundle.versionLabel,
        });

        // Missing/unmatched category or missing taluka: NEVER guess — flag for human review, keep existing route/deadline!
        if (!evCase.ok || !evCase.master) {
          const reason = evCase.reviewReasonText!;
          if (evCase.failureReason === 'MISSING_CATEGORY') {
            if (c.review_reason !== reason || c.status !== 'HUMAN_REVIEW_REQUIRED') {
              await tx.complaint.update({
                where: { id: c.id },
                data: {
                  status: 'HUMAN_REVIEW_REQUIRED',
                  review_reason: reason,
                  policy_version: bundle.versionLabel,
                },
              });
              changedOpenCases++;
            }
            await ensurePendingReview(c.id, reason);
            openCaseUpdates.push({
              complaint_id: c.complaint_id,
              previous_department: prevDeptLabel,
              new_department_id: c.master_department_id || 'UNMAPPED',
              new_department_name: prevDeptLabel,
              previous_deadline: prevDeadlineIso,
              new_deadline: prevDeadlineIso,
              effective_sla_days: c.effective_sla_days || 0,
              require_review: true,
              missing_fields: [],
              evidence_mode: c.evidence_mode,
              escalation_hours: null,
              work_order_status: 'FLAGGED_MISSING_INPUT',
            });
            continue;
          }

          const master = evCase.master!;
          if (
            c.review_reason !== reason ||
            c.status !== 'HUMAN_REVIEW_REQUIRED' ||
            c.sensitive_flag !== (c.sensitive_flag || master.sensitive)
          ) {
            await tx.complaint.update({
              where: { id: c.id },
              data: {
                status: 'HUMAN_REVIEW_REQUIRED',
                review_reason: reason,
                policy_version: bundle.versionLabel,
                sensitive_flag: c.sensitive_flag || master.sensitive,
                identity_protection_flag: c.identity_protection_flag || master.identity_hiding,
              },
            });
            changedOpenCases++;
          }
          await ensurePendingReview(
            c.id,
            evCase.masterRequiresReview ? `${reason} Protected case requires senior review.` : reason
          );
          openCaseUpdates.push({
            complaint_id: c.complaint_id,
            previous_department: prevDeptLabel,
            new_department_id: c.master_department_id || 'MISSING_TALUKA',
            new_department_name: prevDeptLabel,
            previous_deadline: prevDeadlineIso,
            new_deadline: prevDeadlineIso,
            effective_sla_days: c.effective_sla_days || 0,
            require_review: true,
            missing_fields: [],
            evidence_mode: master.evidence_mode,
            escalation_hours: evCase.escalationHours.raw,
            work_order_status: 'FLAGGED_MISSING_INPUT',
          });
          continue;
        }

        const talukaKey = (c.taluka || '').trim();
        const master = evCase.master;
        const localRule = evCase.localRule;
        const effDeptId = evCase.effDeptId!;
        const effDeptName = evCase.effDeptName!;
        const effSlaDays = evCase.effSlaDays;
        const effRequireReview = evCase.effRequireReview;
        const reviewReasonText = evCase.reviewReasonText;
        const newDeadline = evCase.newDeadline!;
        const deadlineChanged = Math.abs(newDeadline.getTime() - c.sla_deadline.getTime()) > 1000;
        const missingList = evCase.missingList;

        // Direct routing to D001..D028 department + its duty officer (NO collapsing into legacy short codes!)
        const directDept = appDeptByCode.get(effDeptId.toUpperCase()) || null;
        const directDutyOfficerId = directDept ? dutyOfficerByDeptId.get(directDept.id) || null : null;
        const nextDeptId = directDept ? directDept.id : c.department_id;
        const nextOfficerId = directDutyOfficerId || c.assigned_officer_id;

        const rowChanged =
          c.category_master_id !== master.category_id ||
          c.master_department_id !== effDeptId ||
          c.department_id !== nextDeptId ||
          c.policy_version !== bundle.versionLabel ||
          c.effective_sla_days !== effSlaDays ||
          deadlineChanged ||
          c.review_reason !== reviewReasonText ||
          (effRequireReview && c.status !== 'HUMAN_REVIEW_REQUIRED');

        await tx.complaint.update({
          where: { id: c.id },
          data: {
            category_master_id: master.category_id,
            master_department_id: effDeptId,
            master_department_name: effDeptName,
            department_id: nextDeptId,
            ...(nextOfficerId ? { assigned_officer_id: nextOfficerId, needs_officer: false } : {}),
            policy_version: bundle.versionLabel,
            effective_sla_days: effSlaDays,
            previous_deadline: deadlineChanged ? c.sla_deadline : c.previous_deadline,
            sla_deadline: newDeadline,
            review_reason: reviewReasonText,
            ...(effRequireReview ? { status: 'HUMAN_REVIEW_REQUIRED' } : {}),
            sensitive_flag: c.sensitive_flag || master.sensitive,
            identity_protection_flag: c.identity_protection_flag || master.identity_hiding,
            missing_fields_json: JSON.stringify(missingList),
            evidence_mode: master.evidence_mode,
          },
        });
        if (rowChanged) changedOpenCases++;
        if (effRequireReview && reviewReasonText) {
          await ensurePendingReview(c.id, reviewReasonText);
        }

        // Single ACTIVE WorkOrder per case (never touches V5 work orders!).
        // Update/reactivate on repeat or return activation; supersede prior active non-V5 row keeping history!
        const actionKey = `POLICY_ROUTE:${c.id}:${bundle.versionLabel}:${effDeptId}:${effSlaDays}`;
        const caseWos = (wosByComplaintId.get(c.id) || []).filter((w) => w.policy_version_tag !== 'V5');
        const activeNonV5Wos = caseWos.filter((w) => w.is_active && w.status !== 'SUPERSEDED');
        const existingMatch =
          caseWos.find((w) => w.action_key === actionKey) ||
          caseWos.find((w) => w.idempotency_key === `WO:${c.id}:${bundle.versionLabel}`);

        let woStatus: 'CREATED' | 'REACTIVATED' | 'ALREADY_EXISTS_SKIPPED' = 'ALREADY_EXISTS_SKIPPED';
        const nowTs = new Date();
        if (existingMatch && existingMatch.is_active && existingMatch.status !== 'SUPERSEDED') {
          // Ensure no extra non-V5 active work order lingers alongside the matching one
          const extras = activeNonV5Wos.filter((w) => w.id !== existingMatch.id);
          if (extras.length > 0) {
            await tx.workOrder.updateMany({
              where: { id: { in: extras.map((w) => w.id) } },
              data: {
                is_active: false,
                status: 'SUPERSEDED',
                superseded_by_id: existingMatch.id,
                superseded_at: nowTs,
                superseded_reason: `Superseded by active policy ${bundle.versionLabel} work order`,
              },
            });
            changedOpenCases++;
          }
          skippedWorkOrders++;
          woStatus = 'ALREADY_EXISTS_SKIPPED';
        } else if (existingMatch) {
          // Return activation (e.g. V1 -> V2 -> V3 -> V4 -> V1): reactivate existing row, zero duplicate!
          await tx.workOrder.update({
            where: { id: existingMatch.id },
            data: {
              is_active: true,
              status: 'PENDING',
              action_key: existingMatch.action_key || actionKey,
              scheduled_end: newDeadline,
              superseded_by_id: null,
              superseded_at: null,
              superseded_reason: null,
            },
          });
          if (activeNonV5Wos.length > 0) {
            await tx.workOrder.updateMany({
              where: { id: { in: activeNonV5Wos.map((w) => w.id).filter((id) => id !== existingMatch.id) } },
              data: {
                is_active: false,
                status: 'SUPERSEDED',
                superseded_by_id: existingMatch.id,
                superseded_at: nowTs,
                superseded_reason: `Superseded by policy ${bundle.versionLabel} reactivation`,
              },
            });
          }
          skippedWorkOrders++;
          changedOpenCases++;
          woStatus = 'REACTIVATED';
        } else {
          // New route/version for this case: create new active WO and supersede previous active non-V5 WO(s)
          const createdWo = await tx.workOrder.create({
            data: {
              complaint_id: c.id,
              order_code: `WO-${bundle.versionLabel}-${c.complaint_id.slice(-5)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
              contractor_or_crew: `${effDeptName} - Duty Officer (Demo)`,
              description: `Routing update for policy ${bundle.versionLabel} (${effDeptId}, SLA ${effSlaDays}d${localRule ? ', local rule' : ', master default'}).`,
              scheduled_start: nowTs,
              scheduled_end: newDeadline,
              status: 'PENDING',
              is_active: true,
              action_key: actionKey,
              idempotency_key: `WO:${c.id}:${bundle.versionLabel}:${effDeptId}:${effSlaDays}`,
              policy_version_tag: bundle.versionLabel,
            },
          });
          if (activeNonV5Wos.length > 0) {
            await tx.workOrder.updateMany({
              where: { id: { in: activeNonV5Wos.map((w) => w.id) } },
              data: {
                is_active: false,
                status: 'SUPERSEDED',
                superseded_by_id: createdWo.id,
                superseded_at: nowTs,
                superseded_reason: `Superseded by policy ${bundle.versionLabel}`,
              },
            });
          }
          createdWorkOrders++;
          changedOpenCases++;
          woStatus = 'CREATED';
        }

        // Preserve full history trail under the same Complaint ID (non-PII!)
        const nextMissingJson = JSON.stringify(missingList);
        const missingChanged = (c.missing_fields_json || '[]') !== nextMissingJson;
        if (rowChanged) {
          await tx.complaintEvent.create({
            data: {
              complaint_id: c.id,
              event_type: 'POLICY_REEVALUATED',
              actor_role: 'ADMIN',
              description: `Policy ${bundle.versionLabel} (${localRule ? `local ${talukaKey}` : 'master default'}): ${prevDeptLabel} → ${effDeptName} (${effDeptId}), SLA ${effSlaDays}d from original submission (${newDeadline.toISOString().slice(0, 10)})${deadlineChanged ? ` [prev: ${prevDeadlineIso.slice(0, 10)}]` : ''}${missingList.length ? `, missing: ${missingList.join(', ')}` : ''}${effRequireReview ? ', human review required' : ''}.`,
            },
          });
        }
        if (missingList.length > 0 && (rowChanged || missingChanged)) {
          await tx.complaintEvent.create({
            data: {
              complaint_id: c.id,
              event_type: 'INTAKE_FOLLOWUP_REQUESTED',
              actor_role: 'SYSTEM',
              description: `Follow-up requested under policy ${bundle.versionLabel} for missing/invalid field(s): ${missingList.join(', ')}. Report preserved and urgent/sensitive review not delayed.`,
            },
          });
        }

        openCaseUpdates.push({
          complaint_id: c.complaint_id,
          previous_department: prevDeptLabel,
          new_department_id: effDeptId,
          new_department_name: effDeptName,
          previous_deadline: prevDeadlineIso,
          new_deadline: newDeadline.toISOString(),
          effective_sla_days: effSlaDays,
          require_review: effRequireReview,
          missing_fields: missingList,
          evidence_mode: master.evidence_mode,
          escalation_hours: master.escalation_hours || '24|12',
          work_order_status: woStatus,
        });
      }

      const isTrueNoop = isRepeatActivation && createdWorkOrders === 0 && changedOpenCases === 0;
      await tx.policyActivationLog.create({
        data: {
          attempted_version: bundle.versionLabel,
          source_label: bundle.sourceLabel || null,
          status: isTrueNoop ? 'NOOP_REPEAT' : 'ACTIVATED',
          affected_open_cases: openCaseUpdates.length,
          created_work_orders: createdWorkOrders,
          skipped_work_orders: skippedWorkOrders,
          actor_name: actorName,
          summary: `${isTrueNoop ? 'Repeat activation' : 'Activated'} ${bundle.versionLabel}: ${validated.deptRows.length} depts, ${validated.masterRows.length} categories, ${validated.localRows.length} local rules, ${validated.fieldMap.size} fields. Re-evaluated ${openCaseUpdates.length} open case(s); work orders created=${createdWorkOrders}, skipped/reused=${skippedWorkOrders}, changed=${changedOpenCases}.`,
        },
      });
    },
    { timeout: 120000, maxWait: 15000 }
  );

  // Invalidate PolicyService cache so active version immediately drives new intakes
  PolicyService.invalidateCache();

  const effectiveNoop = isRepeatActivation && createdWorkOrders === 0 && changedOpenCases === 0;
  return {
    ok: true,
    status: effectiveNoop ? 'NOOP_REPEAT' : 'ACTIVATED',
    versionLabel: bundle.versionLabel,
    activeVersion: bundle.versionLabel,
    errors: [],
    summary: {
      departments: validated.deptRows.length,
      categories: validated.masterRows.length,
      localRules: validated.localRows.length,
      fields: validated.fieldMap.size,
      affectedOpenCases: openCaseUpdates.length,
      createdWorkOrders,
      skippedWorkOrders,
    },
    openCaseUpdates,
    message: effectiveNoop
      ? `Version ${bundle.versionLabel} was already active. Re-verified ${openCaseUpdates.length} open case(s); created 0 duplicate work orders (${skippedWorkOrders} skipped).`
      : `Activated ${bundle.versionLabel} live without restart. Re-evaluated ${openCaseUpdates.length} open case(s); created ${createdWorkOrders} work order(s), skipped/reactivated ${skippedWorkOrders}.`,
  };
}
