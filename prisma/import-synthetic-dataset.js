// JanSahayak AI - HackFusion Synthetic Dataset Pack Importer
// Loads 20 departments, 30 category/subcategory policy rows, and 800 historical grievance records
// Preserving original IDs: D001..D020, C001..C030, GRV-00001..GRV-00800.
// Labels all records as SYNTHETIC_DEMO.

const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

function parseCSV(text) {
  const rows = [];
  let row = [];
  let inQuotes = false;
  let currentField = '';

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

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

async function importSyntheticDataset() {
  console.log('🚀 Starting HackFusion Synthetic Dataset Pack Import...\n');

  const dataDir = path.join(__dirname, '..', 'data');
  const deptFile = path.join(dataDir, 'department_directory.csv');
  const catFile = path.join(dataDir, 'grievance_category_master.csv');
  const histFile = path.join(dataDir, 'mock_grievance_history.csv');

  if (!fs.existsSync(deptFile) || !fs.existsSync(catFile) || !fs.existsSync(histFile)) {
    throw new Error(`Dataset files not found in ${dataDir}`);
  }

  // Clear existing dataset tables
  console.log('🧹 Clearing previous synthetic dataset records...');
  await prisma.mockGrievanceHistory.deleteMany();
  await prisma.grievanceCategoryMaster.deleteMany();
  await prisma.departmentDirectory.deleteMany();

  // 1. IMPORT DEPARTMENT DIRECTORY (20 rows)
  console.log('📂 Importing Department Directory (20 departments)...');
  const deptRaw = fs.readFileSync(deptFile, 'utf8');
  const deptRows = parseCSV(deptRaw);
  const deptHeaders = deptRows[0];
  const deptData = deptRows.slice(1);

  console.log(`   Found ${deptData.length} department rows in CSV.`);

  const deptRecords = [];
  for (const row of deptData) {
    const [
      department_id,
      department_name,
      service_scope,
      jurisdiction_type,
      jurisdiction_mapping,
      contact_email_demo,
      contact_channel,
      mock_webhook_id,
      is_real_contact,
      notes,
    ] = row;

    if (!department_id) continue;

    deptRecords.push({
      department_id,
      department_name,
      service_scope: service_scope || null,
      jurisdiction_type: jurisdiction_type || null,
      jurisdiction_mapping: jurisdiction_mapping || null,
      contact_email_demo: contact_email_demo || null,
      contact_channel: contact_channel || null,
      mock_webhook_id: mock_webhook_id || null,
      is_real_contact: parseBool(is_real_contact),
      notes: notes || null,
      data_origin: 'SYNTHETIC_DEMO',
    });
  }

  for (const record of deptRecords) {
    await prisma.departmentDirectory.create({ data: record });
  }
  console.log(`   ✅ Successfully loaded ${deptRecords.length} departments into department_directory.`);

  // 2. IMPORT GRIEVANCE CATEGORY MASTER (30 rows)
  console.log('\n📂 Importing Grievance Category Master (30 category/subcategory policy rows)...');
  const catRaw = fs.readFileSync(catFile, 'utf8');
  const catRows = parseCSV(catRaw);
  const catData = catRows.slice(1);

  console.log(`   Found ${catData.length} category master rows in CSV.`);

  const catRecords = [];
  for (const row of catData) {
    const [
      category_id,
      category,
      subcategory,
      responsible_department_id,
      responsible_department,
      default_assignee,
      sla_days,
      sensitive,
      identity_hiding,
      default_priority,
      auto_resolution_allowed,
      policy_note,
    ] = row;

    if (!category_id) continue;

    catRecords.push({
      category_id,
      category,
      subcategory: subcategory || category,
      responsible_department_id,
      responsible_department,
      default_assignee: default_assignee || null,
      sla_days: parseInt(sla_days, 10) || 5,
      sensitive: parseBool(sensitive),
      identity_hiding: parseBool(identity_hiding),
      default_priority: default_priority || 'MEDIUM',
      auto_resolution_allowed: parseBool(auto_resolution_allowed),
      policy_note: policy_note || null,
      data_origin: 'SYNTHETIC_DEMO',
    });
  }

  for (const record of catRecords) {
    await prisma.grievanceCategoryMaster.create({ data: record });
  }
  console.log(`   ✅ Successfully loaded ${catRecords.length} policy rows into grievance_category_master.`);

  // 3. IMPORT MOCK GRIEVANCE HISTORY (800 records)
  console.log('\n📂 Importing Mock Grievance History (800 historical grievance records)...');
  const histRaw = fs.readFileSync(histFile, 'utf8');
  const histRows = parseCSV(histRaw);
  const histData = histRows.slice(1);

  console.log(`   Found ${histData.length} historical grievance records in CSV.`);

  const histRecords = [];
  for (const row of histData) {
    const [
      grievance_id,
      complaint_text,
      category_id,
      category,
      subcategory,
      department_id,
      broad_location_taluka,
      broad_location_locality,
      submission_date,
      resolution_date,
      status,
      resolution_text,
      citizen_feedback,
      priority,
      sla_days,
      sensitive,
      identity_hiding,
      resolution_actor,
      ai_auto_closed,
      data_origin,
    ] = row;

    if (!grievance_id) continue;

    histRecords.push({
      grievance_id,
      complaint_text,
      category_id,
      category,
      subcategory: subcategory || null,
      department_id,
      broad_location_taluka: broad_location_taluka || null,
      broad_location_locality: broad_location_locality || null,
      submission_date: parseDate(submission_date),
      resolution_date: parseDate(resolution_date),
      status: status || 'In Progress',
      resolution_text: resolution_text || null,
      citizen_feedback: citizen_feedback || null,
      priority: priority || 'MEDIUM',
      sla_days: sla_days ? parseInt(sla_days, 10) : null,
      sensitive: parseBool(sensitive),
      identity_hiding: parseBool(identity_hiding),
      resolution_actor: resolution_actor || 'NOT_RESOLVED',
      ai_auto_closed: parseBool(ai_auto_closed),
      data_origin: data_origin || 'SYNTHETIC_DEMO',
    });
  }

  // Insert in batches of 50 for performance
  const batchSize = 50;
  for (let i = 0; i < histRecords.length; i += batchSize) {
    const chunk = histRecords.slice(i, i + batchSize);
    await Promise.all(
      chunk.map((rec) =>
        prisma.mockGrievanceHistory.create({
          data: rec,
        })
      )
    );
  }
  console.log(`   ✅ Successfully loaded ${histRecords.length} historical records into mock_grievance_history.`);

  console.log('\n📊 Verifying Loaded Table Counts:');
  const dCount = await prisma.departmentDirectory.count();
  const cCount = await prisma.grievanceCategoryMaster.count();
  const hCount = await prisma.mockGrievanceHistory.count();

  console.log(`   - DepartmentDirectory:     ${dCount} / 20 expected`);
  console.log(`   - GrievanceCategoryMaster: ${cCount} / 30 expected`);
  console.log(`   - MockGrievanceHistory:    ${hCount} / 800 expected`);

  if (dCount === 20 && cCount === 30 && hCount === 800) {
    console.log('\n🎉 ALL HACKFUSION DATASET PACK RECORDS LOADED AND VERIFIED PERFECTLY!');
  } else {
    console.warn('\n⚠️ Record count mismatch! Please review CSV parsing.');
  }
}

if (require.main === module) {
  importSyntheticDataset()
    .catch((err) => {
      console.error('Import failed with error:', err);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}

module.exports = { importSyntheticDataset };
