// JanSahayak AI - HackFusion Synthetic Dataset Pack Validated Importer (T5)
// Validates headers, IDs, data types, and foreign keys cleanly inside a transaction.
// CLI runs dry-run by default unless `--apply` is passed, and blocks overwriting populated tables unless `--overwrite` is passed.
// Preserves backward compatibility for prisma/seed.js when invoked via importSyntheticDataset({ apply: true, overwrite: true }).

const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

function parseCSV(text) {
  const rows = [];
  let row = [];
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

function parseBool(val) {
  if (!val) return false;
  const s = String(val).toLowerCase().trim();
  return s === 'true' || s === '1' || s === 'yes';
}

function parseDate(val) {
  if (!val || val.trim() === '') return null;
  const d = new Date(val.trim());
  return isNaN(d.getTime()) ? null : d;
}

function headerMap(headers) {
  const map = new Map();
  headers.forEach((h, i) => map.set(String(h || '').trim().toLowerCase(), i));
  return map;
}

function validateAndParseDataset({ deptRaw, catRaw, histRaw }) {
  const errors = [];
  const deptIds = new Set();
  const catIds = new Set();
  const histIds = new Set();

  const deptRows = parseCSV(deptRaw);
  const catRows = parseCSV(catRaw);
  const histRows = parseCSV(histRaw);

  if (deptRows.length < 2) errors.push('department_directory.csv missing header or rows');
  if (catRows.length < 2) errors.push('grievance_category_master.csv missing header or rows');
  if (histRows.length < 2) errors.push('mock_grievance_history.csv missing header or rows');
  if (errors.length > 0) return { errors, deptRecords: [], catRecords: [], histRecords: [] };

  const dh = headerMap(deptRows[0]);
  for (const col of ['department_id', 'department_name']) {
    if (!dh.has(col)) errors.push(`department_directory.csv missing header '${col}'`);
  }
  const ch = headerMap(catRows[0]);
  for (const col of ['category_id', 'category', 'subcategory', 'responsible_department_id', 'responsible_department', 'sla_days', 'sensitive', 'identity_hiding', 'default_priority', 'auto_resolution_allowed']) {
    if (!ch.has(col)) errors.push(`grievance_category_master.csv missing header '${col}'`);
  }
  const hh = headerMap(histRows[0]);
  for (const col of ['grievance_id', 'complaint_text', 'category_id', 'category', 'department_id', 'status']) {
    if (!hh.has(col)) errors.push(`mock_grievance_history.csv missing header '${col}'`);
  }
  if (errors.length > 0) return { errors, deptRecords: [], catRecords: [], histRecords: [] };

  const deptRecords = [];
  for (let i = 1; i < deptRows.length; i++) {
    const r = deptRows[i];
    const g = (c) => (dh.has(c) ? (r[dh.get(c)] || '').trim() : '');
    const department_id = g('department_id');
    const department_name = g('department_name');
    if (!department_id || !department_name) {
      errors.push(`department row ${i + 1}: missing department_id or department_name`);
      continue;
    }
    if (deptIds.has(department_id)) {
      errors.push(`department row ${i + 1}: duplicate department_id '${department_id}'`);
      continue;
    }
    deptIds.add(department_id);
    deptRecords.push({
      department_id,
      department_name,
      service_scope: g('service_scope') || null,
      jurisdiction_type: g('jurisdiction_type') || null,
      jurisdiction_mapping: g('jurisdiction_mapping') || null,
      contact_email_demo: g('contact_email_demo') || null,
      contact_channel: g('contact_channel') || null,
      mock_webhook_id: g('mock_webhook_id') || null,
      is_real_contact: parseBool(g('is_real_contact')),
      notes: g('notes') || null,
      data_origin: 'SYNTHETIC_DEMO',
    });
  }

  const catRecords = [];
  for (let i = 1; i < catRows.length; i++) {
    const r = catRows[i];
    const g = (c) => (ch.has(c) ? (r[ch.get(c)] || '').trim() : '');
    const category_id = g('category_id');
    const category = g('category');
    const responsible_department_id = g('responsible_department_id');
    const responsible_department = g('responsible_department');
    const slaDays = parseInt(g('sla_days'), 10);
    if (!category_id || !category || !responsible_department_id || !responsible_department) {
      errors.push(`category row ${i + 1}: missing required fields`);
      continue;
    }
    if (catIds.has(category_id)) {
      errors.push(`category row ${i + 1}: duplicate category_id '${category_id}'`);
      continue;
    }
    if (!deptIds.has(responsible_department_id)) {
      errors.push(`category row ${i + 1}: FK error responsible_department_id '${responsible_department_id}' missing`);
      continue;
    }
    if (isNaN(slaDays) || slaDays <= 0) {
      errors.push(`category row ${i + 1}: invalid sla_days '${g('sla_days')}'`);
      continue;
    }
    catIds.add(category_id);
    catRecords.push({
      category_id,
      category,
      subcategory: g('subcategory') || category,
      responsible_department_id,
      responsible_department,
      default_assignee: g('default_assignee') || null,
      sla_days: slaDays,
      sensitive: parseBool(g('sensitive')),
      identity_hiding: parseBool(g('identity_hiding')),
      default_priority: (g('default_priority') || 'MEDIUM').toUpperCase(),
      auto_resolution_allowed: parseBool(g('auto_resolution_allowed')),
      policy_note: g('policy_note') || null,
      data_origin: 'SYNTHETIC_DEMO',
    });
  }

  const histRecords = [];
  for (let i = 1; i < histRows.length; i++) {
    const r = histRows[i];
    const g = (c) => (hh.has(c) ? (r[hh.get(c)] || '').trim() : '');
    const grievance_id = g('grievance_id');
    const category_id = g('category_id');
    const department_id = g('department_id');
    if (!grievance_id || !category_id || !department_id) {
      errors.push(`history row ${i + 1}: missing required ID or FK`);
      continue;
    }
    if (histIds.has(grievance_id)) {
      errors.push(`history row ${i + 1}: duplicate grievance_id '${grievance_id}'`);
      continue;
    }
    if (!catIds.has(category_id)) {
      errors.push(`history row ${i + 1}: FK error category_id '${category_id}' missing`);
      continue;
    }
    if (!deptIds.has(department_id)) {
      errors.push(`history row ${i + 1}: FK error department_id '${department_id}' missing`);
      continue;
    }
    histIds.add(grievance_id);
    histRecords.push({
      grievance_id,
      complaint_text: g('complaint_text'),
      category_id,
      category: g('category'),
      subcategory: g('subcategory') || null,
      department_id,
      broad_location_taluka: g('broad_location_taluka') || null,
      broad_location_locality: g('broad_location_locality') || null,
      submission_date: parseDate(g('submission_date')),
      resolution_date: parseDate(g('resolution_date')),
      status: g('status') || 'In Progress',
      resolution_text: g('resolution_text') || null,
      citizen_feedback: g('citizen_feedback') || null,
      priority: (g('priority') || 'MEDIUM').toUpperCase(),
      sla_days: g('sla_days') ? parseInt(g('sla_days'), 10) : null,
      sensitive: parseBool(g('sensitive')),
      identity_hiding: parseBool(g('identity_hiding')),
      resolution_actor: g('resolution_actor') || 'NOT_RESOLVED',
      ai_auto_closed: parseBool(g('ai_auto_closed')),
      data_origin: g('data_origin') || 'SYNTHETIC_DEMO',
    });
  }

  return { errors, deptRecords, catRecords, histRecords };
}

async function importSyntheticDataset(options = {}) {
  const apply = options.apply !== undefined ? Boolean(options.apply) : true; // seed.js expects apply
  const overwrite = options.overwrite !== undefined ? Boolean(options.overwrite) : true;
  const dataDir = options.dataDir || path.join(__dirname, '..', 'data');
  const deptFile = options.deptFile || path.join(dataDir, 'department_directory.csv');
  const catFile = options.catFile || path.join(dataDir, 'grievance_category_master.csv');
  const histFile = options.histFile || path.join(dataDir, 'mock_grievance_history.csv');

  if (!fs.existsSync(deptFile) || !fs.existsSync(catFile) || !fs.existsSync(histFile)) {
    throw new Error(`Dataset files not found in ${dataDir}`);
  }

  const parsed = validateAndParseDataset({
    deptRaw: fs.readFileSync(deptFile, 'utf8'),
    catRaw: fs.readFileSync(catFile, 'utf8'),
    histRaw: fs.readFileSync(histFile, 'utf8'),
  });

  if (parsed.errors.length > 0) {
    throw new Error(`CSV validation failed:\n${parsed.errors.slice(0, 10).join('\n')}`);
  }

  if (!apply) {
    console.log(
      `✅ DRY RUN VALIDATION PASSED: ${parsed.deptRecords.length} departments, ${parsed.catRecords.length} categories, ${parsed.histRecords.length} history rows. Pass --apply to write.`
    );
    return { valid: true, dryRun: true, applied: false };
  }

  if (!overwrite) {
    const existingCount = await prisma.grievanceCategoryMaster.count();
    if (existingCount > 0) {
      throw new Error('Existing dataset rows found; pass --overwrite explicitly to replace.');
    }
  }

  await prisma.$transaction(async (tx) => {
    if (overwrite) {
      await tx.mockGrievanceHistory.deleteMany();
      await tx.grievanceCategoryMaster.deleteMany();
      await tx.departmentDirectory.deleteMany();
    }
    for (const d of parsed.deptRecords) await tx.departmentDirectory.create({ data: d });
    for (const c of parsed.catRecords) await tx.grievanceCategoryMaster.create({ data: c });
    for (const h of parsed.histRecords) await tx.mockGrievanceHistory.create({ data: h });
  });

  console.log(
    `✅ Transactional import committed: ${parsed.deptRecords.length} depts, ${parsed.catRecords.length} categories, ${parsed.histRecords.length} history rows.`
  );
  return { valid: true, dryRun: false, applied: true };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const overwrite = args.includes('--overwrite');
  importSyntheticDataset({ apply, overwrite })
    .catch((err) => {
      console.error('Import failed:', err.message || err);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}

module.exports = { importSyntheticDataset, validateAndParseDataset };
