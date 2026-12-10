// JanSahayak AI - Validated CSV Dataset Importer (T5)
// Validates headers, unique IDs, data types, and foreign-key integrity across:
// - department_directory.csv
// - grievance_category_master.csv
// - mock_grievance_history.csv
// Safe defaults: dry-run (apply=false) and overwrite=false unless explicitly enabled.

import { prisma } from '@/lib/prisma';

export function parseCsvMatrix(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let inQuotes = false;
  let currentField = '';

  const cleaned = (text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < cleaned.length; i++) {
    const char = cleaned[i];
    const nextChar = cleaned[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentField += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      row.push(currentField.trim());
      currentField = '';
    } else if ((char === '\r' || char === '\n') && !inQuotes) {
      if (char === '\r' && nextChar === '\n') {
        i++;
      }
      row.push(currentField.trim());
      currentField = '';
      if (row.length > 0 && row.some((f) => f !== '')) {
        rows.push(row);
      }
      row = [];
    } else {
      currentField += char;
    }
  }
  if (currentField || row.length > 0) {
    row.push(currentField.trim());
    if (row.some((f) => f !== '')) {
      rows.push(row);
    }
  }
  return rows;
}

function parseBoolStrict(val: string | undefined, field: string, rowNum: number, errors: string[]): boolean {
  const s = (val || '').trim().toLowerCase();
  if (['true', '1', 'yes'].includes(s)) return true;
  if (['false', '0', 'no', ''].includes(s)) return false;
  errors.push(`Row ${rowNum}: invalid boolean '${val}' for '${field}'`);
  return false;
}

function parseDateSafe(val?: string): Date | null {
  if (!val || !val.trim()) return null;
  const d = new Date(val.trim());
  return Number.isNaN(d.getTime()) ? null : d;
}

const REQUIRED_DEPT_HEADERS = ['department_id', 'department_name'];
const REQUIRED_CAT_HEADERS = [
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
const REQUIRED_HIST_HEADERS = [
  'grievance_id',
  'complaint_text',
  'category_id',
  'category',
  'department_id',
  'status',
];

function mapHeaders(headers: string[]): Map<string, number> {
  const m = new Map<string, number>();
  headers.forEach((h, idx) => m.set(h.trim().toLowerCase(), idx));
  return m;
}

export interface DatasetImportInput {
  departmentsCsv?: string;
  categoriesCsv?: string;
  historyCsv?: string;
  apply?: boolean;
  overwrite?: boolean;
  dataOrigin?: string;
}

export interface DatasetImportReport {
  valid: boolean;
  dryRun: boolean;
  applied: boolean;
  overwrite: boolean;
  counts: {
    departments: number;
    categories: number;
    history: number;
  };
  errors: string[];
  warnings: string[];
}

export async function validateAndImportDataset(input: DatasetImportInput): Promise<DatasetImportReport> {
  const apply = Boolean(input.apply);
  const overwrite = Boolean(input.overwrite);
  const origin = input.dataOrigin || 'SYNTHETIC_DEMO';
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!input.departmentsCsv && !input.categoriesCsv && !input.historyCsv) {
    errors.push('At least one CSV input (departmentsCsv, categoriesCsv, or historyCsv) is required.');
    return {
      valid: false,
      dryRun: !apply,
      applied: false,
      overwrite,
      counts: { departments: 0, categories: 0, history: 0 },
      errors,
      warnings,
    };
  }

  const deptRecords: any[] = [];
  const catRecords: any[] = [];
  const histRecords: any[] = [];

  const deptIdSet = new Set<string>();
  const catIdSet = new Set<string>();
  const histIdSet = new Set<string>();

  // 1. Validate departments CSV
  if (input.departmentsCsv) {
    const matrix = parseCsvMatrix(input.departmentsCsv);
    if (matrix.length < 2) {
      errors.push('departmentsCsv must contain a header row and at least one data row.');
    } else {
      const hMap = mapHeaders(matrix[0]);
      for (const reqCol of REQUIRED_DEPT_HEADERS) {
        if (!hMap.has(reqCol)) {
          errors.push(`departmentsCsv missing required header column '${reqCol}'.`);
        }
      }
      if (errors.length === 0) {
        for (let i = 1; i < matrix.length; i++) {
          const r = matrix[i];
          const get = (col: string) => {
            const idx = hMap.get(col);
            return idx !== undefined ? (r[idx] || '').trim() : '';
          };
          const department_id = get('department_id');
          const department_name = get('department_name');
          if (!department_id || !department_name) {
            errors.push(`departmentsCsv row ${i + 1}: department_id and department_name are required.`);
            continue;
          }
          if (deptIdSet.has(department_id)) {
            errors.push(`departmentsCsv row ${i + 1}: duplicate department_id '${department_id}'.`);
            continue;
          }
          deptIdSet.add(department_id);
          deptRecords.push({
            department_id,
            department_name,
            service_scope: get('service_scope') || null,
            jurisdiction_type: get('jurisdiction_type') || null,
            jurisdiction_mapping: get('jurisdiction_mapping') || null,
            contact_email_demo: get('contact_email_demo') || null,
            contact_channel: get('contact_channel') || null,
            mock_webhook_id: get('mock_webhook_id') || null,
            is_real_contact: parseBoolStrict(get('is_real_contact') || 'false', 'is_real_contact', i + 1, errors),
            notes: get('notes') || null,
            data_origin: origin,
          });
        }
      }
    }
  } else {
    const existingDepts = await prisma.departmentDirectory.findMany({ select: { department_id: true } });
    existingDepts.forEach((d) => deptIdSet.add(d.department_id));
  }

  // 2. Validate category master CSV
  if (input.categoriesCsv) {
    const matrix = parseCsvMatrix(input.categoriesCsv);
    if (matrix.length < 2) {
      errors.push('categoriesCsv must contain a header row and at least one data row.');
    } else {
      const hMap = mapHeaders(matrix[0]);
      for (const reqCol of REQUIRED_CAT_HEADERS) {
        if (!hMap.has(reqCol)) {
          errors.push(`categoriesCsv missing required header column '${reqCol}'.`);
        }
      }
      if (errors.length === 0) {
        for (let i = 1; i < matrix.length; i++) {
          const r = matrix[i];
          const get = (col: string) => {
            const idx = hMap.get(col);
            return idx !== undefined ? (r[idx] || '').trim() : '';
          };
          const category_id = get('category_id');
          const category = get('category');
          const subcategory = get('subcategory') || category;
          const responsible_department_id = get('responsible_department_id');
          const responsible_department = get('responsible_department');
          const slaDays = parseInt(get('sla_days'), 10);
          const priority = (get('default_priority') || 'MEDIUM').toUpperCase();

          if (!category_id || !category || !responsible_department_id || !responsible_department) {
            errors.push(`categoriesCsv row ${i + 1}: missing required ID, category, or department fields.`);
            continue;
          }
          if (catIdSet.has(category_id)) {
            errors.push(`categoriesCsv row ${i + 1}: duplicate category_id '${category_id}'.`);
            continue;
          }
          if (!deptIdSet.has(responsible_department_id)) {
            errors.push(
              `categoriesCsv row ${i + 1}: foreign key violation — responsible_department_id '${responsible_department_id}' not found in department_directory.`
            );
            continue;
          }
          if (Number.isNaN(slaDays) || slaDays <= 0) {
            errors.push(`categoriesCsv row ${i + 1}: invalid sla_days '${get('sla_days')}' (must be positive integer).`);
            continue;
          }
          if (!['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(priority)) {
            errors.push(`categoriesCsv row ${i + 1}: invalid default_priority '${priority}'.`);
            continue;
          }

          catIdSet.add(category_id);
          catRecords.push({
            category_id,
            category,
            subcategory,
            responsible_department_id,
            responsible_department,
            default_assignee: get('default_assignee') || null,
            sla_days: slaDays,
            sensitive: parseBoolStrict(get('sensitive'), 'sensitive', i + 1, errors),
            identity_hiding: parseBoolStrict(get('identity_hiding'), 'identity_hiding', i + 1, errors),
            default_priority: priority,
            auto_resolution_allowed: parseBoolStrict(
              get('auto_resolution_allowed'),
              'auto_resolution_allowed',
              i + 1,
              errors
            ),
            policy_note: get('policy_note') || null,
            data_origin: origin,
          });
        }
      }
    }
  } else {
    const existingCats = await prisma.grievanceCategoryMaster.findMany({ select: { category_id: true } });
    existingCats.forEach((c) => catIdSet.add(c.category_id));
  }

  // 3. Validate history CSV
  if (input.historyCsv) {
    const matrix = parseCsvMatrix(input.historyCsv);
    if (matrix.length < 2) {
      errors.push('historyCsv must contain a header row and at least one data row.');
    } else {
      const hMap = mapHeaders(matrix[0]);
      for (const reqCol of REQUIRED_HIST_HEADERS) {
        if (!hMap.has(reqCol)) {
          errors.push(`historyCsv missing required header column '${reqCol}'.`);
        }
      }
      if (errors.length === 0) {
        for (let i = 1; i < matrix.length; i++) {
          const r = matrix[i];
          const get = (col: string) => {
            const idx = hMap.get(col);
            return idx !== undefined ? (r[idx] || '').trim() : '';
          };
          const grievance_id = get('grievance_id');
          const complaint_text = get('complaint_text');
          const category_id = get('category_id');
          const category = get('category');
          const department_id = get('department_id');

          if (!grievance_id || !complaint_text || !category_id || !department_id) {
            errors.push(`historyCsv row ${i + 1}: missing required grievance_id, complaint_text, category_id, or department_id.`);
            continue;
          }
          if (histIdSet.has(grievance_id)) {
            errors.push(`historyCsv row ${i + 1}: duplicate grievance_id '${grievance_id}'.`);
            continue;
          }
          if (!catIdSet.has(category_id)) {
            errors.push(`historyCsv row ${i + 1}: FK error — category_id '${category_id}' not found in category master.`);
            continue;
          }
          if (!deptIdSet.has(department_id)) {
            errors.push(`historyCsv row ${i + 1}: FK error — department_id '${department_id}' not found in department directory.`);
            continue;
          }

          histIdSet.add(grievance_id);
          const slaParsed = get('sla_days') ? parseInt(get('sla_days'), 10) : null;
          histRecords.push({
            grievance_id,
            complaint_text,
            category_id,
            category,
            subcategory: get('subcategory') || null,
            department_id,
            broad_location_taluka: get('broad_location_taluka') || null,
            broad_location_locality: get('broad_location_locality') || null,
            submission_date: parseDateSafe(get('submission_date')),
            resolution_date: parseDateSafe(get('resolution_date')),
            status: get('status') || 'In Progress',
            resolution_text: get('resolution_text') || null,
            citizen_feedback: get('citizen_feedback') || null,
            priority: get('priority') || 'MEDIUM',
            sla_days: slaParsed && !Number.isNaN(slaParsed) ? slaParsed : null,
            sensitive: parseBoolStrict(get('sensitive') || 'false', 'sensitive', i + 1, errors),
            identity_hiding: parseBoolStrict(get('identity_hiding') || 'false', 'identity_hiding', i + 1, errors),
            resolution_actor: get('resolution_actor') || 'NOT_RESOLVED',
            ai_auto_closed: parseBoolStrict(get('ai_auto_closed') || 'false', 'ai_auto_closed', i + 1, errors),
            data_origin: get('data_origin') || origin,
          });
        }
      }
    }
  }

  if (errors.length > 0) {
    return {
      valid: false,
      dryRun: !apply,
      applied: false,
      overwrite,
      counts: {
        departments: deptRecords.length,
        categories: catRecords.length,
        history: histRecords.length,
      },
      errors,
      warnings,
    };
  }

  // Overwrite protection check before writing
  if (apply && !overwrite) {
    const [existingDeptsCount, existingCatsCount, existingHistCount] = await Promise.all([
      deptRecords.length > 0 ? prisma.departmentDirectory.count() : Promise.resolve(0),
      catRecords.length > 0 ? prisma.grievanceCategoryMaster.count() : Promise.resolve(0),
      histRecords.length > 0 ? prisma.mockGrievanceHistory.count() : Promise.resolve(0),
    ]);
    if (existingDeptsCount > 0 || existingCatsCount > 0 || existingHistCount > 0) {
      errors.push(
        'Overwrite blocked: existing dataset rows detected in target tables. Re-run with explicit overwrite flag (--overwrite / overwrite: true) to replace.'
      );
      return {
        valid: false,
        dryRun: false,
        applied: false,
        overwrite: false,
        counts: {
          departments: deptRecords.length,
          categories: catRecords.length,
          history: histRecords.length,
        },
        errors,
        warnings,
      };
    }
  }

  if (!apply) {
    warnings.push('Dry-run completed (no database changes written). Pass apply=true (--apply) to commit.');
    return {
      valid: true,
      dryRun: true,
      applied: false,
      overwrite,
      counts: {
        departments: deptRecords.length,
        categories: catRecords.length,
        history: histRecords.length,
      },
      errors,
      warnings,
    };
  }

  // Transactional import
  await prisma.$transaction(async (tx) => {
    if (overwrite) {
      if (histRecords.length > 0 || catRecords.length > 0 || deptRecords.length > 0) {
        if (histRecords.length > 0 || catRecords.length > 0 || deptRecords.length > 0) {
          if (histRecords.length > 0) await tx.mockGrievanceHistory.deleteMany();
          if (catRecords.length > 0) {
            if (histRecords.length === 0) await tx.mockGrievanceHistory.deleteMany();
            await tx.grievanceCategoryMaster.deleteMany();
          }
          if (deptRecords.length > 0) {
            if (catRecords.length === 0) {
              await tx.mockGrievanceHistory.deleteMany();
              await tx.grievanceCategoryMaster.deleteMany();
            }
            await tx.departmentDirectory.deleteMany();
          }
        }
      }
    }

    for (const d of deptRecords) {
      await tx.departmentDirectory.create({ data: d });
    }
    for (const c of catRecords) {
      await tx.grievanceCategoryMaster.create({ data: c });
    }
    for (const h of histRecords) {
      await tx.mockGrievanceHistory.create({ data: h });
    }
  });

  return {
    valid: true,
    dryRun: false,
    applied: true,
    overwrite,
    counts: {
      departments: deptRecords.length,
      categories: catRecords.length,
      history: histRecords.length,
    },
    errors,
    warnings,
  };
}
