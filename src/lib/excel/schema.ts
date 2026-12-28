// JanSahayak AI - Canonical Excel Template Schema, Mappers & Language/Fingerprint Helpers
// Matches verified JanSahayak_AI_Master_Template.xlsx (33 columns A..AG + Data_Types sheet)
// with approved L2:L5000 status dropdown ("Submitted,In Progress,Resolved,Closed").

import crypto from 'crypto';

export interface ExcelColumnSpec {
  index: number; // 1-based
  letter: string;
  key: string;
  width: number;
  numFmt?: string;
}

export const MASTER_SHEET_NAME = 'Master_Complaints';
export const DATA_TYPES_SHEET_NAME = 'Data_Types';

export const ALLOWED_EXCEL_STATUSES = ['Submitted', 'In Progress', 'Resolved', 'Closed'] as const;
export type ExcelStatus = (typeof ALLOWED_EXCEL_STATUSES)[number];

export const ALLOWED_EXCEL_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type ExcelPriority = (typeof ALLOWED_EXCEL_PRIORITIES)[number];

export const ALLOWED_IMPORT_LANGUAGES = ['en', 'mr', 'hi'] as const;
export type ImportLanguage = (typeof ALLOWED_IMPORT_LANGUAGES)[number];

export const EXCEL_IMPORT_SYSTEM_EMAIL = 'excel-import@system.invalid';
export const EXCEL_IMPORT_SYSTEM_NAME = 'Excel Import Record (No Citizen Provided)';

export const EXCEL_COLUMNS: ExcelColumnSpec[] = [
  { index: 1, letter: 'A', key: 'grievance_id', width: 18, numFmt: '@' },
  { index: 2, letter: 'B', key: 'submission_date', width: 21, numFmt: 'dd-mm-yyyy' },
  { index: 3, letter: 'C', key: 'complaint_text', width: 50, numFmt: '@' },
  { index: 4, letter: 'D', key: 'category_id', width: 17, numFmt: '@' },
  { index: 5, letter: 'E', key: 'category', width: 16, numFmt: '@' },
  { index: 6, letter: 'F', key: 'subcategory', width: 17, numFmt: '@' },
  { index: 7, letter: 'G', key: 'department_id', width: 19, numFmt: '@' },
  { index: 8, letter: 'H', key: 'department_name', width: 21, numFmt: '@' },
  { index: 9, letter: 'I', key: 'default_assignee', width: 50, numFmt: '@' },
  { index: 10, letter: 'J', key: 'broad_location_taluka', width: 27, numFmt: '@' },
  { index: 11, letter: 'K', key: 'broad_location_locality', width: 29, numFmt: '@' },
  { index: 12, letter: 'L', key: 'status', width: 16, numFmt: '@' },
  { index: 13, letter: 'M', key: 'priority', width: 16, numFmt: '@' },
  { index: 14, letter: 'N', key: 'default_priority', width: 22, numFmt: '@' },
  { index: 15, letter: 'O', key: 'sla_days', width: 16, numFmt: '0' },
  { index: 16, letter: 'P', key: 'sensitive' },
  { index: 17, letter: 'Q', key: 'identity_hiding' },
  { index: 18, letter: 'R', key: 'auto_resolution_allowed' },
  { index: 19, letter: 'S', key: 'policy_note', width: 50, numFmt: '@' },
  { index: 20, letter: 'T', key: 'resolution_date', width: 21, numFmt: 'dd-mm-yyyy' },
  { index: 21, letter: 'U', key: 'resolution_text', width: 50, numFmt: '@' },
  { index: 22, letter: 'V', key: 'resolution_actor', width: 22, numFmt: '@' },
  { index: 23, letter: 'W', key: 'ai_auto_closed' },
  { index: 24, letter: 'X', key: 'citizen_feedback', width: 22, numFmt: '@' },
  { index: 25, letter: 'Y', key: 'service_scope', width: 50, numFmt: '@' },
  { index: 26, letter: 'Z', key: 'jurisdiction_type', width: 23, numFmt: '@' },
  { index: 27, letter: 'AA', key: 'jurisdiction_mapping', width: 50, numFmt: '@' },
  { index: 28, letter: 'AB', key: 'contact_email_demo', width: 24, numFmt: '@' },
  { index: 29, letter: 'AC', key: 'contact_channel', width: 21, numFmt: '@' },
  { index: 30, letter: 'AD', key: 'mock_webhook_id', width: 21, numFmt: '@' },
  { index: 31, letter: 'AE', key: 'is_real_contact' },
  { index: 32, letter: 'AF', key: 'notes', width: 50, numFmt: '@' },
  { index: 33, letter: 'AG', key: 'data_origin', width: 17, numFmt: '@' },
].map((col) => ({
  ...col,
  width:
    col.width ??
    (col.key === 'sensitive'
      ? 16
      : col.key === 'identity_hiding'
      ? 21
      : col.key === 'auto_resolution_allowed'
      ? 29
      : col.key === 'ai_auto_closed'
      ? 20
      : 21),
}));

export const EXCEL_HEADERS = EXCEL_COLUMNS.map((c) => c.key);

export const DATA_TYPES_WIDTHS = [26, 42, 20, 30, 18, 62, 11, 70];

export const DATA_TYPES_ROWS: Array<(string | null)[]> = [
  ['Column', 'Meaning', 'Recommended data type', 'Format', 'Required / Optional', 'Source columns (file: column)', 'Review?', 'Review note'],
  ['grievance_id', 'Unique complaint identifier', 'Text', 'GRV-00000', 'Required', 'mock_grievance_history.csv: grievance_id', null, null],
  ['submission_date', 'Date the complaint was submitted', 'Date', 'DD-MM-YYYY', 'Required', 'mock_grievance_history.csv: submission_date', null, null],
  ['complaint_text', 'Description of the complaint', 'Text', 'Free text', 'Required', 'mock_grievance_history.csv: complaint_text', null, 'Free text may contain personal data in real use.'],
  ['category_id', 'Category/subcategory code', 'Text', 'C000', 'Required', 'mock_grievance_history.csv: category_id\ngrievance_category_master.csv: category_id', null, null],
  ['category', 'Broad complaint category', 'Text', 'Text', 'Required', 'mock_grievance_history.csv: category\ngrievance_category_master.csv: category', null, 'Reference list lives in the category master; no dropdown, to avoid copying records.'],
  ['subcategory', 'Specific issue type', 'Text', 'Text', 'Required', 'mock_grievance_history.csv: subcategory\ngrievance_category_master.csv: subcategory', null, 'Reference list lives in the category master.'],
  ['department_id', 'Responsible department code', 'Text', 'D000', 'Required', 'mock_grievance_history.csv: department_id\ndepartment_directory.csv: department_id\ngrievance_category_master.csv: responsible_department_id', 'REVIEW', 'Merged: responsible_department_id matched department_id in every joined row. Review if reassignment must be tracked.'],
  ['department_name', 'Responsible department name', 'Text', 'Text', 'Optional', 'department_directory.csv: department_name\ngrievance_category_master.csv: responsible_department', 'REVIEW', 'Merged: names agree across files. Could be looked up from department_id.'],
  ['default_assignee', 'Default officer role for the category', 'Text', 'Text', 'Optional', 'grievance_category_master.csv: default_assignee', 'REVIEW', 'A default, not necessarily the person actually assigned.'],
  ['broad_location_taluka', 'Taluka of the issue', 'Text', 'Text', 'Required', 'mock_grievance_history.csv: broad_location_taluka', 'REVIEW', 'Not merged with jurisdiction_mapping: one complaint location vs a department coverage list.'],
  ['broad_location_locality', 'Locality or village of the issue', 'Text', 'Text', 'Required', 'mock_grievance_history.csv: broad_location_locality', null, null],
  ['status', 'Current complaint status', 'Text', 'Submitted / In Progress / Resolved / Closed', 'Required', 'mock_grievance_history.csv: status', 'REVIEW', 'Dropdown enforced on L2:L5000: Submitted, In Progress, Resolved, Closed. Sensitive/identity-hidden Closed rows are held for human review.'],
  ['priority', 'Priority of this complaint', 'Text', 'LOW / MEDIUM / HIGH / CRITICAL', 'Required', 'mock_grievance_history.csv: priority', 'REVIEW', 'Kept apart from default_priority: it may be overridden, though the values match in the sample.'],
  ['default_priority', 'Category default priority', 'Text', 'LOW / MEDIUM / HIGH / CRITICAL', 'Optional', 'grievance_category_master.csv: default_priority', 'REVIEW', 'Reference value from the category master.'],
  ['sla_days', 'Days allowed to resolve', 'Whole number', '0 or more', 'Required', 'mock_grievance_history.csv: sla_days\ngrievance_category_master.csv: sla_days', 'REVIEW', 'Calendar days (sla_days * 24 hours), matching current application SLA behavior.'],
  ['sensitive', 'Complaint needs sensitive handling', 'Boolean', 'TRUE / FALSE', 'Required', 'mock_grievance_history.csv: sensitive\ngrievance_category_master.csv: sensitive', null, null],
  ['identity_hiding', 'Complainant identity is to be hidden', 'Boolean', 'TRUE / FALSE', 'Required', 'mock_grievance_history.csv: identity_hiding\ngrievance_category_master.csv: identity_hiding', 'REVIEW', 'Meaning inferred from the column name.'],
  ['auto_resolution_allowed', 'Category permits automatic resolution', 'Boolean', 'TRUE / FALSE', 'Optional', 'grievance_category_master.csv: auto_resolution_allowed', 'REVIEW', 'Category rule, not a record of what happened.'],
  ['policy_note', 'Category handling policy', 'Text', 'Text', 'Optional', 'grievance_category_master.csv: policy_note', 'REVIEW', 'Not merged with notes (directory disclaimer).'],
  ['resolution_date', 'Date the complaint was resolved', 'Date', 'DD-MM-YYYY', 'Optional', 'mock_grievance_history.csv: resolution_date', 'REVIEW', 'Required when status is Resolved or Closed.'],
  ['resolution_text', 'Resolution or action taken', 'Text', 'Free text', 'Optional', 'mock_grievance_history.csv: resolution_text', 'REVIEW', 'Required when status is Resolved or Closed.'],
  ['resolution_actor', 'Who resolved the complaint', 'Text', 'Code', 'Required', 'mock_grievance_history.csv: resolution_actor', 'REVIEW', 'Seen: NOT_RESOLVED, AI_SYSTEM_DEMO, HUMAN_OFFICER. Confirm production values.'],
  ['ai_auto_closed', 'Whether AI closed the complaint automatically', 'Boolean', 'TRUE / FALSE', 'Required', 'mock_grievance_history.csv: ai_auto_closed', 'REVIEW', 'Must be FALSE for imports; TRUE is rejected.'],
  ['citizen_feedback', 'Citizen satisfaction response', 'Text', 'Text', 'Optional', 'mock_grievance_history.csv: citizen_feedback', 'REVIEW', 'Seen: Not yet provided, No feedback received, Satisfied, Partially satisfied, Not satisfied.'],
  ['service_scope', 'Services the department covers', 'Text', 'Text', 'Optional', 'department_directory.csv: service_scope', 'REVIEW', 'Department reference field (validated, never overwrites master data).'],
  ['jurisdiction_type', 'Level of department jurisdiction', 'Text', 'Text', 'Optional', 'department_directory.csv: jurisdiction_type', 'REVIEW', 'Department reference field (validated, never overwrites master data).'],
  ['jurisdiction_mapping', 'Areas the department covers', 'Text', 'Semicolon-separated text', 'Optional', 'department_directory.csv: jurisdiction_mapping', 'REVIEW', 'Department reference field (validated, never overwrites master data).'],
  ['contact_email_demo', 'Demo department email', 'Text', 'Email address', 'Optional', 'department_directory.csv: contact_email_demo', 'REVIEW', 'Demo field; never emailed by the system.'],
  ['contact_channel', 'Department contact method', 'Text', 'Text', 'Optional', 'department_directory.csv: contact_channel', 'REVIEW', 'Reference field only.'],
  ['mock_webhook_id', 'Mock integration identifier', 'Text', 'Text', 'Optional', 'department_directory.csv: mock_webhook_id', 'REVIEW', 'Demo field; reference only.'],
  ['is_real_contact', 'Whether the contact is real', 'Boolean', 'TRUE / FALSE', 'Optional', 'department_directory.csv: is_real_contact', 'REVIEW', 'Demo safeguard field.'],
  ['notes', 'Department directory note', 'Text', 'Text', 'Optional', 'department_directory.csv: notes', 'REVIEW', 'Kept apart from policy_note.'],
  ['data_origin', 'Provenance of the data', 'Text', 'Code', 'Required', 'mock_grievance_history.csv: data_origin', 'REVIEW', 'Forced to EXCEL_IMPORT on uploaded records.'],
];

/**
 * Maps Excel status values into application Prisma Complaint statuses.
 * Sensitive or identity-hidden Closed rows are held at HUMAN_REVIEW_REQUIRED.
 */
export function mapExcelStatusToPrisma(
  excelStatus: ExcelStatus,
  sensitive: boolean,
  identityHiding: boolean
): { status: string; heldForReview: boolean } {
  if ((sensitive || identityHiding) && excelStatus === 'Closed') {
    return { status: 'HUMAN_REVIEW_REQUIRED', heldForReview: true };
  }
  switch (excelStatus) {
    case 'Submitted':
      return { status: 'REGISTERED', heldForReview: false };
    case 'In Progress':
      return { status: 'WORK_ASSIGNED', heldForReview: false };
    case 'Resolved':
      return { status: 'RESOLUTION_REPORTED', heldForReview: false };
    case 'Closed':
      return { status: 'CLOSED', heldForReview: false };
  }
}

export function mapPriorityToUrgency(priority: ExcelPriority): string {
  switch (priority) {
    case 'CRITICAL':
      return 'EMERGENCY';
    case 'HIGH':
      return 'HIGH';
    case 'LOW':
      return 'LOW';
    default:
      return 'MEDIUM';
  }
}

export function neutralizeFormulaCellText(value: string): string {
  const trimmed = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

export function normalizeTextForFingerprint(value: string): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[०-९]/g, (ch) => String(ch.charCodeAt(0) - 0x0966))
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function dateKeyUtc(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeContentFingerprint(params: {
  text: string;
  location: string;
  category: string;
  date: Date;
}): string {
  const payload = [
    normalizeTextForFingerprint(params.text),
    normalizeTextForFingerprint(params.location),
    normalizeTextForFingerprint(params.category),
    dateKeyUtc(params.date),
  ].join('|');
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

const MARATHI_MARKERS = [
  'ळ',
  'आहे',
  'आहेत',
  'नाही',
  'नाहीत',
  'येथे',
  'माझ्या',
  'माझी',
  'माझा',
  'कचरा',
  'कचऱ्या',
  'पाणी',
  'रस्ता',
  'रस्त्या',
  'खड्डे',
  'तक्रार',
  'प्रभाग',
  'दुरुस्ती',
  'सांडपाणी',
  'गटार',
  'पथदिवा',
  'पथदिवे',
  'लवकर',
  'करावी',
  'झाला',
  'झाली',
  'झाले',
  'असून',
  'करण्यात',
  'द्यावे',
  'येत',
  'पाणीपुरवठा',
];

const HINDI_MARKERS = [
  'है',
  'हैं',
  'था',
  'थी',
  'थे',
  'नहीं',
  'यहाँ',
  'यहां',
  'मेरा',
  'मेरी',
  'मेरे',
  'पानी',
  'सड़क',
  'गड्ढे',
  'गड्ढा',
  'शिकायत',
  'मरम्मत',
  'नाली',
  'गटर',
  'कूड़ा',
  'कचरा',
  'जल्दी',
  'करें',
  'कृपया',
  'बहुत',
  'क्योंकि',
  'हुआ',
  'हुई',
  'हुए',
  'बिजली',
  'अंधेरा',
  'गली',
  'मोहल्ला',
  'आपूर्ति',
];

// Exclude shared vocabulary when scoring unambiguous distinction
const MARATHI_EXCLUSIVE = new Set([
  'ळ',
  'आहे',
  'आहेत',
  'नाही',
  'नाहीत',
  'येथे',
  'माझ्या',
  'माझी',
  'माझा',
  'पाणी',
  'रस्ता',
  'रस्त्या',
  'खड्डे',
  'तक्रार',
  'प्रभाग',
  'दुरुस्ती',
  'सांडपाणी',
  'पथदिवा',
  'पथदिवे',
  'लवकर',
  'करावी',
  'झाला',
  'झाली',
  'झाले',
  'असून',
  'करण्यात',
  'द्यावे',
  'पाणीपुरवठा',
  'कचऱ्या',
]);

const HINDI_EXCLUSIVE = new Set([
  'है',
  'हैं',
  'था',
  'थी',
  'थे',
  'नहीं',
  'यहाँ',
  'यहां',
  'मेरा',
  'मेरी',
  'मेरे',
  'पानी',
  'सड़क',
  'गड्ढे',
  'गड्ढा',
  'शिकायत',
  'मरम्मत',
  'नाली',
  'कूड़ा',
  'जल्दी',
  'करें',
  'बहुत',
  'क्योंकि',
  'हुआ',
  'हुई',
  'हुए',
  'बिजली',
  'अंधेरा',
  'गली',
  'मोहल्ला',
  'आपूर्ति',
]);

export interface LanguageDetectionResult {
  language: ImportLanguage | null;
  ambiguous: boolean;
  reason: string;
}

/**
 * Detects complaint language safely without guessing on ambiguous Devanagari text.
 * Devanagari alone does not distinguish Hindi from Marathi: uncertain cases are flagged
 * so the Admin explicitly chooses mr / hi / en in the preview UI.
 */
export function detectComplaintLanguage(text: string): LanguageDetectionResult {
  const s = String(text || '').trim();
  if (!s) {
    return { language: null, ambiguous: true, reason: 'Empty text' };
  }

  const hasDevanagari = /[\u0900-\u097F]/.test(s);
  const hasLatin = /[A-Za-z]/.test(s);

  if (!hasDevanagari && hasLatin) {
    return { language: 'en', ambiguous: false, reason: 'Latin script detected' };
  }

  if (!hasDevanagari && !hasLatin) {
    return { language: null, ambiguous: true, reason: 'No clear Latin or Devanagari words detected' };
  }

  const tokens = s.replace(/[^\p{L}\p{M}\s]+/gu, ' ').split(/\s+/).filter(Boolean);
  let mrScore = 0;
  let hiScore = 0;

  if (s.includes('ळ')) mrScore += 3;
  for (const tok of tokens) {
    if (MARATHI_EXCLUSIVE.has(tok)) mrScore += 2;
    else if (HINDI_EXCLUSIVE.has(tok)) hiScore += 2;
  }

  // Soft check only if still tied and Devanagari markers appear as substrings (excluding shared words)
  if (mrScore === 0 && hiScore === 0) {
    for (const m of MARATHI_MARKERS) {
      if (MARATHI_EXCLUSIVE.has(m) && s.includes(m)) mrScore += 1;
    }
    for (const h of HINDI_MARKERS) {
      if (HINDI_EXCLUSIVE.has(h) && s.includes(h)) hiScore += 1;
    }
  }

  if (mrScore > 0 && hiScore === 0) {
    return { language: 'mr', ambiguous: false, reason: 'Marathi Devanagari markers detected' };
  }
  if (hiScore > 0 && mrScore === 0) {
    return { language: 'hi', ambiguous: false, reason: 'Hindi Devanagari markers detected' };
  }

  return {
    language: null,
    ambiguous: true,
    reason:
      mrScore > 0 && hiScore > 0
        ? 'Mixed Hindi and Marathi Devanagari markers — please select language'
        : 'Ambiguous Devanagari text (cannot reliably tell Hindi from Marathi) — please select language',
  };
}
