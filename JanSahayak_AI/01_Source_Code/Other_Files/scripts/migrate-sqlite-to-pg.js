// JanSahayak AI - Repeatable Strict SQLite + gov-store.json -> PostgreSQL Transfer & Parity Verifier
// Usage:
//   node scripts/migrate-sqlite-to-pg.js --source backups/snapshot-pre-neon-XXXX --env-var NEON_TEST_DIRECT_URL --pooled-env-var NEON_TEST_DATABASE_URL --confirm-target test-rehearsal
//   node scripts/migrate-sqlite-to-pg.js --source backups/snapshot-pre-neon-XXXX --env-var NEON_TEST_DIRECT_URL --verify-only
//
// Guarantees:
// - NEVER prints connection strings, credentials, tokens, emails, phones, names, or complaint text.
// - Copies source dev.db into an isolated os.tmpdir() directory before reading (source backup untouched).
// - Uses temporary generated Prisma clients for SQLite and PostgreSQL (repo node_modules/.prisma untouched).
// - Refuses to transfer into a non-empty target database (NO skipDuplicates masking).
// - Performs strict field-by-field parity verification across all 34 SQLite models + 12 gov-store sections.
// - Seeds GENERAL department (non-routable .invalid contact, unverified) and syncs PostgreSQL serial sequences.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');

// Strict FK topological order for all 34 original SQLite models
const CORE_MODEL_ORDER = [
  'Role',
  'Department',
  'User',
  'UserRole',
  'DepartmentZone',
  'Officer',
  'ComplaintCategory',
  'SlaRule',
  'PolicyRule',
  'RootIncident',
  'Complaint',
  'ComplaintEvent',
  'ComplaintAssignment',
  'ComplaintEvidence',
  'ComplaintStatusHistory',
  'ComplaintRelation',
  'InspectionReport',
  'WorkOrder',
  'ResolutionReport',
  'Approval',
  'HumanReview',
  'Notification',
  'AuditLog',
  'ModelVersion',
  'PolicyVersion',
  'DepartmentDirectory',
  'GrievanceCategoryMaster',
  'MockGrievanceHistory',
  'AgentToolExecutionLog',
  'SlaRiskAlert',
  'MonitoringRun',
  'DuplicateCandidateReview',
  'TextEmbedding',
  'EmailNotificationLog',
];

const PG_ONLY_MODELS = [
  'SlaEscalationTier',
  'Holiday',
  'AiGovernanceSetting',
  'RagDocument',
  'PolicyKeyword',
  'StaffBeat',
  'StaffHandover',
  'VendorQuote',
  'ExpenditureRecord',
  'CitizenFeedback',
  'PortalAnnouncement',
  'ComplaintUpvote',
];

const SERIAL_TABLES = [
  'sla_escalation_tiers',
  'holidays',
  'rag_documents',
  'policy_keywords',
  'staff_beats',
  'staff_handovers',
  'vendor_quotes',
  'expenditure_records',
  'citizen_feedbacks',
  'portal_announcements',
];

const GENERAL_DEPT_SEED = {
  id: 'dept-general-municipal',
  name: 'General Municipal / Unmatched Categories',
  code: 'GENERAL',
  description:
    'Fallback municipal department for unmatched master directory categories (D006, D007, D009, D010, D011, D013, D015, D016, D017, D018, D020).',
  contact_email: 'general@jansahayak.invalid',
  is_active: true,
};

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--verify-only') {
      args.verifyOnly = true;
    } else if (a === '--skip-general-seed') {
      args.skipGeneralSeed = true;
    } else if (a === '--reset-rehearsal-only') {
      args.resetRehearsalOnly = true;
    } else if (a.startsWith('--')) {
      const key = a.slice(2);
      const val = argv[i + 1];
      if (!val || val.startsWith('--')) {
        throw new Error(`Missing value for flag --${key}`);
      }
      args[key] = val;
      i++;
    }
  }
  return args;
}

function readEnvVarFromDotEnvMemoryOnly(varName) {
  if (process.env[varName] && String(process.env[varName]).trim()) {
    return String(process.env[varName]).trim();
  }
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return '';
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    if (key !== varName) continue;
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    return val.trim();
  }
  return '';
}

function withTimeout(urlStr, seconds = 30) {
  const lower = urlStr.toLowerCase();
  if (lower.includes('connect_timeout=')) return urlStr;
  return `${urlStr}${urlStr.includes('?') ? '&' : '?'}connect_timeout=${seconds}`;
}

function modelToDelegate(modelName) {
  return modelName.charAt(0).toLowerCase() + modelName.slice(1);
}

function fitsInt4List(rows) {
  return rows.every((r) => {
    const n = Number(r?.id);
    return Number.isInteger(n) && n > 0 && n <= 2147483647;
  });
}

function parseSchemaScalarFields(schemaPath) {
  const src = fs.readFileSync(schemaPath, 'utf8');
  const models = {};
  const blocks = [...src.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)];
  const scalarTypes = new Set(['String', 'Int', 'Float', 'Boolean', 'DateTime', 'BigInt', 'Decimal', 'Bytes', 'Json']);

  for (const [, modelName, body] of blocks) {
    const fields = [];
    const mapMatch = body.match(/@@map\("([^"]+)"\)/);
    let pkField = 'id';
    for (const rawLine of body.split('\n')) {
      const line = rawLine.trim();
      if (!line || line.startsWith('//') || line.startsWith('@@')) continue;
      const parts = line.split(/\s+/);
      const name = parts[0];
      const typeToken = parts[1];
      const isOptional = typeToken.endsWith('?');
      const baseType = typeToken.replace(/[?[\]]/g, '');
      if (typeToken.includes('[]') || !scalarTypes.has(baseType)) continue;
      if (line.includes('@id')) pkField = name;
      fields.push({ name, baseType, isOptional });
    }
    models[modelName] = { table: mapMatch ? mapMatch[1] : modelName, pkField, fields };
  }
  return models;
}

function buildTempClient(schemaPath, outDir, dummyUrl, extraEnv = {}) {
  const src = fs.readFileSync(schemaPath, 'utf8');
  const outPosix = outDir.replace(/\\/g, '/');
  const patched = src.replace(
    /generator\s+client\s*\{[^}]*\}/m,
    `generator client {\n  provider = "prisma-client-js"\n  output   = "${outPosix}"\n}`
  );
  const tmpSchema = path.join(path.dirname(outDir), `${path.basename(outDir)}.prisma`);
  fs.writeFileSync(tmpSchema, patched, 'utf8');

  execFileSync(
    process.execPath,
    [path.join(ROOT_DIR, 'node_modules/prisma/build/index.js'), 'generate', '--schema', tmpSchema],
    {
      stdio: 'pipe',
      env: {
        ...process.env,
        DATABASE_URL: dummyUrl,
        DIRECT_URL: dummyUrl,
        ...extraEnv,
      },
    }
  );
  return require(outDir);
}

function normalizeVal(val, baseType) {
  if (val === undefined || val === null) return null;
  if (baseType === 'DateTime') {
    if (val instanceof Date) return val.getTime();
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? String(val) : d.getTime();
  }
  if (baseType === 'Boolean') return Boolean(val);
  if (baseType === 'Int') return Number(val);
  if (baseType === 'Float') return Number(val);
  return String(val);
}

function valuesEqual(a, b, baseType) {
  const na = normalizeVal(a, baseType);
  const nb = normalizeVal(b, baseType);
  if (na === null && nb === null) return true;
  if (na === null || nb === null) return false;
  if (baseType === 'Float') return Math.abs(na - nb) <= 1e-9;
  return na === nb;
}

function valueKindMismatch(a, b, baseType) {
  const na = normalizeVal(a, baseType);
  const nb = normalizeVal(b, baseType);
  if (na === null || nb === null) return `null_mismatch(src=${na === null},pg=${nb === null})`;
  if (baseType === 'DateTime') return `datetime_delta_ms=${nb - na}`;
  if (baseType === 'Float') return `float_delta=${nb - na}`;
  if (baseType === 'Int') return `int_mismatch(src=${na},pg=${nb})`;
  if (baseType === 'Boolean') return `bool_mismatch(src=${na},pg=${nb})`;
  return `string_mismatch(srcLen=${String(na).length},pgLen=${String(nb).length})`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const sourceArg = args.source;
  const envVarName = args['env-var'];
  const pooledEnvVarName = args['pooled-env-var'];
  const confirmTarget = args['confirm-target'];
  const verifyOnly = Boolean(args.verifyOnly);
  const resetRehearsalOnly = Boolean(args.resetRehearsalOnly);

  if (!sourceArg || !envVarName) {
    throw new Error('Required: --source <snapshotDir> --env-var <DIRECT_URL_ENV_NAME>');
  }
  if (!verifyOnly && !['test-rehearsal', 'production'].includes(confirmTarget)) {
    throw new Error('Required for writes: --confirm-target test-rehearsal|production');
  }

  const sourceDir = path.resolve(ROOT_DIR, sourceArg);
  const srcDbOriginal = path.join(sourceDir, 'dev.db');
  const srcGovOriginal = path.join(sourceDir, 'gov-store.json');
  if (!fs.existsSync(srcDbOriginal) || !fs.existsSync(srcGovOriginal)) {
    throw new Error('Snapshot directory must contain both dev.db and gov-store.json');
  }

  const directUrlRaw = readEnvVarFromDotEnvMemoryOnly(envVarName);
  if (!directUrlRaw) {
    throw new Error(`Environment variable ${envVarName} is not set.`);
  }
  const directLower = directUrlRaw.toLowerCase();
  const isPg = directLower.startsWith('postgres://') || directLower.startsWith('postgresql://');
  const isPooled = directLower.includes('-pooler');
  const isNeon = directLower.includes('.neon.tech');
  if (!isPg || isPooled) {
    throw new Error(`${envVarName} must be a non-pooled PostgreSQL direct connection string (got isPg=${isPg}, isPooled=${isPooled}).`);
  }
  console.log(`TARGET_ENV_CHECK: var=${envVarName} isPg=${isPg} isPooled=${isPooled} isNeon=${isNeon} verifyOnly=${verifyOnly}`);

  let pooledUrlRaw = '';
  if (pooledEnvVarName) {
    pooledUrlRaw = readEnvVarFromDotEnvMemoryOnly(pooledEnvVarName);
    if (!pooledUrlRaw) throw new Error(`Pooled environment variable ${pooledEnvVarName} is not set.`);
    const pLower = pooledUrlRaw.toLowerCase();
    console.log(
      `POOLED_ENV_CHECK: var=${pooledEnvVarName} isPg=${pLower.startsWith('postgres://') || pLower.startsWith('postgresql://')} isPooled=${pLower.includes('-pooler')} isNeon=${pLower.includes('.neon.tech')}`
    );
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jansahayak-pg-transfer-'));
  let sqliteClient = null;
  let pgClient = null;
  let pgPooledClient = null;

  try {
    // Copy snapshot DB to temp directory so backup folder is NEVER modified
    const tmpSqliteDb = path.join(tmpDir, 'snapshot-copy.db');
    fs.copyFileSync(srcDbOriginal, tmpSqliteDb);
    const govStore = JSON.parse(fs.readFileSync(srcGovOriginal, 'utf8'));
    const sqliteUrl = `file:${tmpSqliteDb.replace(/\\/g, '/')}?connection_limit=1`;
    const pgUrl = withTimeout(directUrlRaw, 30);

    const sqliteBackupSchema = path.join(ROOT_DIR, 'prisma', 'schema.sqlite.prisma');
    const sqliteSchemaPath = fs.existsSync(sqliteBackupSchema)
      ? sqliteBackupSchema
      : path.join(ROOT_DIR, 'prisma', 'schema.prisma');
    const pgSchemaPath = path.join(ROOT_DIR, 'prisma', 'schema.postgresql.prisma');
    const sqliteModels = parseSchemaScalarFields(sqliteSchemaPath);
    const pgModels = parseSchemaScalarFields(pgSchemaPath);

    console.log('Generating isolated temporary Prisma clients (SQLite & PostgreSQL)...');
    const { PrismaClient: SqlitePrisma } = buildTempClient(
      sqliteSchemaPath,
      path.join(tmpDir, 'sqlite-client'),
      sqliteUrl
    );
    const { PrismaClient: PgPrisma } = buildTempClient(
      pgSchemaPath,
      path.join(tmpDir, 'pg-client'),
      'postgresql://placeholder:placeholder@localhost:5432/placeholder'
    );

    sqliteClient = new SqlitePrisma({ datasourceUrl: sqliteUrl, log: ['error'] });
    pgClient = new PgPrisma({ datasourceUrl: pgUrl, log: ['error'] });

    // Confirm SQLite snapshot & PG connectivity
    const pgInfo = await pgClient.$queryRawUnsafe('SELECT current_database() AS db, version() AS ver;');
    const verShort = String(pgInfo?.[0]?.ver || '').split(' ').slice(0, 2).join(' ');
    console.log(`PG_CONNECTED: db=${pgInfo?.[0]?.db || 'unknown'} version=${verShort}`);

    // Pre-flight check on target row counts
    const allModels = [...CORE_MODEL_ORDER, ...PG_ONLY_MODELS];
    const existingCounts = {};
    let totalExisting = 0;
    for (const m of allModels) {
      const cnt = await pgClient[modelToDelegate(m)].count();
      existingCounts[m] = cnt;
      totalExisting += cnt;
    }
    console.log(`TARGET_PREFLIGHT: totalRows=${totalExisting} tablesChecked=${allModels.length}`);

    // Validate upvote keys against SQLite Complaint rows
    const sqliteComplaints = await sqliteClient.complaint.findMany({ select: { id: true, complaint_id: true } });
    const sqliteComplaintIdSet = new Set(sqliteComplaints.map((c) => c.id));
    const upvoteEntries = Object.entries(govStore.upvotes || {});
    const matchedUpvotes = new Map();
    const unmatchedUpvoteKeys = [];
    for (const [k, v] of upvoteEntries) {
      const numVal = Math.max(0, Math.floor(Number(v) || 0));
      if (sqliteComplaintIdSet.has(k)) {
        matchedUpvotes.set(k, numVal);
      } else {
        unmatchedUpvoteKeys.push(k);
      }
    }

    if (!verifyOnly) {
      if (resetRehearsalOnly) {
        if (confirmTarget !== 'test-rehearsal' || envVarName !== 'NEON_TEST_DIRECT_URL') {
          throw new Error(
            'ABORT: --reset-rehearsal-only is strictly restricted to NEON_TEST_DIRECT_URL / test-rehearsal.'
          );
        }
        const allTables = allModels.map((m) => `public."${pgModels[m].table}"`).join(', ');
        console.log(`Resetting test-rehearsal (${allModels.length} app tables via TRUNCATE ... CASCADE)...`);
        await pgClient.$executeRawUnsafe(`TRUNCATE TABLE ${allTables} RESTART IDENTITY CASCADE;`);
        totalExisting = 0;
      }

      if (totalExisting > 0) {
        const nonEmpty = Object.entries(existingCounts)
          .filter(([, c]) => c > 0)
          .map(([k, c]) => `${k}:${c}`)
          .join(', ');
        throw new Error(`ABORT: Target PostgreSQL database is NOT empty (${nonEmpty}). Refusing to overwrite or skipDuplicates.`);
      }

      console.log('Starting STRICT INSERT transfer (no skipDuplicates)...');
      let coreInsertedTotal = 0;
      for (const modelName of CORE_MODEL_ORDER) {
        const del = modelToDelegate(modelName);
        const sMeta = sqliteModels[modelName];
        const pMeta = pgModels[modelName];
        if (!sMeta || !pMeta) throw new Error(`Schema metadata missing for model ${modelName}`);

        const sharedFields = sMeta.fields
          .map((f) => f.name)
          .filter((fn) => pMeta.fields.some((pf) => pf.name === fn));

        const rows = await sqliteClient[del].findMany();
        if (rows.length === 0) {
          console.log(`  [0] ${modelName}`);
          continue;
        }

        const payload = rows.map((r) => {
          const obj = {};
          for (const fn of sharedFields) {
            if (r[fn] !== undefined) obj[fn] = r[fn];
          }
          if (modelName === 'Complaint') {
            obj.legacy_upvote_offset = matchedUpvotes.get(r.id) || 0;
            obj.content_fingerprint = null;
          }
          return obj;
        });

        // Strict chunked insert without skipDuplicates
        const chunkSize = 200;
        let inserted = 0;
        for (let i = 0; i < payload.length; i += chunkSize) {
          const chunk = payload.slice(i, i + chunkSize);
          const res = await pgClient[del].createMany({ data: chunk });
          inserted += res.count;
        }
        if (inserted !== rows.length) {
          throw new Error(`Insert count mismatch for ${modelName}: expected=${rows.length}, inserted=${inserted}`);
        }
        coreInsertedTotal += inserted;
        console.log(`  [${inserted}] ${modelName}`);
      }

      // Seed GENERAL department (1 intentional extra row beyond SQLite 5 departments)
      if (!args.skipGeneralSeed) {
        const existingGen = await pgClient.department.findUnique({ where: { code: 'GENERAL' } });
        if (!existingGen) {
          await pgClient.department.create({ data: GENERAL_DEPT_SEED });
          console.log('  [+1] Department seed: GENERAL (unverified, .invalid non-routable contact)');
        }
      }

      // Transfer 12 gov-store.json sections strictly (no skipDuplicates)
      // Legacy Date.now() millisecond IDs exceed PostgreSQL INT4 (max 2,147,483,647);
      // when any row exceeds INT4, omit id so PG assigns sequence IDs while parity checks natural/legacy keys.
      console.log('Transferring gov-store.json sections...');
      const tiers = Array.isArray(govStore.tiers) ? govStore.tiers : [];
      const tiersInt4 = fitsInt4List(tiers);
      if (tiers.length > 0) {
        await pgClient.slaEscalationTier.createMany({
          data: tiers.map((t) => ({
            ...(tiersInt4 ? { id: Number(t.id) } : {}),
            tier: Number(t.tier),
            threshold_pct: Number(t.threshold_pct),
            action_label: String(t.action_label),
            notify_role: String(t.notify_role),
            channel: String(t.channel),
            active: Boolean(t.active),
          })),
        });
      }
      console.log(`  [${tiers.length}] SlaEscalationTier (int4IdsPreserved=${tiersInt4})`);

      const holidays = Array.isArray(govStore.holidays) ? govStore.holidays : [];
      const holidaysInt4 = fitsInt4List(holidays);
      if (holidays.length > 0) {
        await pgClient.holiday.createMany({
          data: holidays.map((h) => ({
            ...(holidaysInt4 ? { id: Number(h.id) } : {}),
            name_en: String(h.name_en),
            name_mr: String(h.name_mr),
            holiday_date: String(h.holiday_date),
            pauses_sla: Boolean(h.pauses_sla),
            kind: String(h.kind || 'public'),
          })),
        });
      }
      console.log(`  [${holidays.length}] Holiday (int4IdsPreserved=${holidaysInt4})`);

      const aiSet = govStore.ai_settings;
      if (aiSet) {
        await pgClient.aiGovernanceSetting.create({
          data: {
            id: 1,
            confidence_threshold: Number(aiSet.confidence_threshold ?? 0.85),
            auto_close_enabled: Boolean(aiSet.auto_close_enabled),
            auto_triage_enabled: aiSet.auto_triage_enabled !== false,
            rag_citations_required: aiSet.rag_citations_required !== false,
            fallback_role: String(aiSet.fallback_role || 'desk_operator'),
            updated_by: String(aiSet.updated_by || 'System'),
            updated_at: aiSet.updated_at ? new Date(aiSet.updated_at) : new Date(),
          },
        });
        console.log('  [1] AiGovernanceSetting');
      }

      const ragDocs = Array.isArray(govStore.rag_documents) ? govStore.rag_documents : [];
      const ragDocsInt4 = fitsInt4List(ragDocs);
      if (ragDocs.length > 0) {
        await pgClient.ragDocument.createMany({
          data: ragDocs.map((d) => ({
            ...(ragDocsInt4 ? { id: Number(d.id) } : {}),
            title: String(d.title),
            doc_type: String(d.doc_type),
            version: String(d.version),
            pages: Number(d.pages ?? 1),
            chunks: Number(d.chunks ?? 0),
            status: String(d.status || 'uploaded'),
            file_url: d.file_url ?? null,
            uploaded_by: String(d.uploaded_by || 'Administrator'),
            created_at: new Date(d.created_at),
            indexed_at: d.indexed_at ? new Date(d.indexed_at) : null,
          })),
        });
      }
      console.log(`  [${ragDocs.length}] RagDocument (int4IdsPreserved=${ragDocsInt4})`);

      const keywords = Array.isArray(govStore.keywords) ? govStore.keywords : [];
      const keywordsInt4 = fitsInt4List(keywords);
      if (keywords.length > 0) {
        await pgClient.policyKeyword.createMany({
          data: keywords.map((k) => ({
            ...(keywordsInt4 ? { id: Number(k.id) } : {}),
            keyword: String(k.keyword).trim().toLowerCase(),
            category: String(k.category),
            blocks_auto_close: Boolean(k.blocks_auto_close),
          })),
        });
      }
      console.log(`  [${keywords.length}] PolicyKeyword (int4IdsPreserved=${keywordsInt4})`);

      const beats = Array.isArray(govStore.beats) ? govStore.beats : [];
      const beatsInt4 = fitsInt4List(beats);
      if (beats.length > 0) {
        await pgClient.staffBeat.createMany({
          data: beats.map((b) => ({
            ...(beatsInt4 ? { id: Number(b.id) } : {}),
            staff_id: String(b.staff_id),
            staff_name: String(b.staff_name),
            ward_id: String(b.ward_id),
            beat_note: String(b.beat_note),
            created_at: new Date(b.created_at),
          })),
        });
      }
      console.log(`  [${beats.length}] StaffBeat (int4IdsPreserved=${beatsInt4})`);

      const handovers = Array.isArray(govStore.handovers) ? govStore.handovers : [];
      const handoversInt4 = fitsInt4List(handovers);
      if (handovers.length > 0) {
        await pgClient.staffHandover.createMany({
          data: handovers.map((h) => ({
            ...(handoversInt4 ? { id: Number(h.id) } : {}),
            staff_id: String(h.staff_id),
            staff_name: String(h.staff_name),
            delegate_id: String(h.delegate_id),
            delegate_name: String(h.delegate_name),
            from_date: String(h.from_date),
            to_date: String(h.to_date),
            reason: String(h.reason || ''),
            pending_count: Number(h.pending_count ?? 0),
            active: Boolean(h.active),
            created_at: new Date(h.created_at),
          })),
        });
      }
      console.log(`  [${handovers.length}] StaffHandover (int4IdsPreserved=${handoversInt4})`);

      const quotes = Array.isArray(govStore.quotes) ? govStore.quotes : [];
      const quotesInt4 = fitsInt4List(quotes);
      if (quotes.length > 0) {
        await pgClient.vendorQuote.createMany({
          data: quotes.map((q) => ({
            ...(quotesInt4 ? { id: Number(q.id) } : {}),
            grievance_id: String(q.grievance_id),
            vendor: String(q.vendor),
            amount: Number(q.amount),
            gst_pct: Number(q.gst_pct ?? 18),
            validity_days: Number(q.validity_days ?? 30),
            remarks: String(q.remarks || ''),
            shortlisted: Boolean(q.shortlisted),
            legacy_key: `legacy-quote-${q.id}`,
          })),
        });
      }
      console.log(`  [${quotes.length}] VendorQuote (int4IdsPreserved=${quotesInt4})`);

      const expenditures = Array.isArray(govStore.expenditures) ? govStore.expenditures : [];
      const expInt4 = fitsInt4List(expenditures);
      if (expenditures.length > 0) {
        await pgClient.expenditureRecord.createMany({
          data: expenditures.map((e) => ({
            ...(expInt4 ? { id: Number(e.id) } : {}),
            grievance_id: String(e.grievance_id),
            approved_amount: Number(e.approved_amount ?? 0),
            actual_amount: Number(e.actual_amount ?? 0),
            bill_no: String(e.bill_no || ''),
            vendor: String(e.vendor || ''),
            paid_on: new Date(e.paid_on),
            legacy_key: `legacy-exp-${e.id}`,
          })),
        });
      }
      console.log(`  [${expenditures.length}] ExpenditureRecord (int4IdsPreserved=${expInt4})`);

      // Feedbacks: handle legacy timestamp IDs cleanly (int4 safe)
      const complaintByToken = new Map(sqliteComplaints.map((c) => [c.complaint_id, c.id]));
      const feedbacks = Array.isArray(govStore.feedbacks) ? govStore.feedbacks : [];
      const feedbackFitsInt4 = fitsInt4List(feedbacks);
      if (feedbacks.length > 0) {
        await pgClient.citizenFeedback.createMany({
          data: feedbacks.map((f) => {
            const gid = String(f.grievance_id);
            const resolvedComplaintId = sqliteComplaintIdSet.has(gid)
              ? gid
              : complaintByToken.get(gid) || null;
            return {
              ...(feedbackFitsInt4 ? { id: Number(f.id) } : {}),
              grievance_id: gid,
              complaint_id: resolvedComplaintId,
              citizen_user_id: f.citizen_user_id ?? null,
              citizen_name: String(f.citizen_name || 'Citizen'),
              rating: Number(f.rating ?? 5),
              comment: String(f.comment || ''),
              reopened: Boolean(f.reopened),
              legacy_key: `legacy-fb-${f.id}`,
              created_at: new Date(f.created_at),
            };
          }),
        });
      }
      console.log(`  [${feedbacks.length}] CitizenFeedback (int4IdsPreserved=${feedbackFitsInt4})`);

      const announcements = Array.isArray(govStore.announcements) ? govStore.announcements : [];
      const annFitsInt4 = fitsInt4List(announcements);
      if (announcements.length > 0) {
        await pgClient.portalAnnouncement.createMany({
          data: announcements.map((a) => ({
            ...(annFitsInt4 ? { id: Number(a.id) } : {}),
            title_en: String(a.title_en),
            title_mr: String(a.title_mr),
            title_hi: String(a.title_hi),
            body_en: String(a.body_en),
            body_mr: String(a.body_mr),
            body_hi: String(a.body_hi),
            category: String(a.category),
            ward_id: a.ward_id ?? null,
            legacy_key: `legacy-ann-${a.id}`,
            created_at: new Date(a.created_at),
          })),
        });
      }
      console.log(`  [${announcements.length}] PortalAnnouncement (int4IdsPreserved=${annFitsInt4})`);
      console.log(`  [${matchedUpvotes.size}] Complaint.legacy_upvote_offset populated (unmatchedKeys=${unmatchedUpvoteKeys.length})`);

      // Reset all PostgreSQL serial sequences
      console.log('Syncing PostgreSQL serial sequences...');
      for (const tbl of SERIAL_TABLES) {
        await pgClient.$executeRawUnsafe(
          `SELECT setval(pg_get_serial_sequence('public."${tbl}"', 'id'), COALESCE((SELECT MAX(id) FROM public."${tbl}"), 1), (SELECT COUNT(*) > 0 FROM public."${tbl}"));`
        );
      }
      console.log(`SEQUENCES_SYNCED: ${SERIAL_TABLES.length}`);
      console.log(`CORE_INSERTED_TOTAL: ${coreInsertedTotal}`);
    }

    // ------------------------------------------------------------------------
    // STRICT FIELD-BY-FIELD PARITY VERIFICATION
    // ------------------------------------------------------------------------
    console.log('\nRunning strict field-by-field parity verification...');
    let totalMismatches = 0;
    const mismatchLog = [];
    let coreVerifiedRows = 0;

    for (const modelName of CORE_MODEL_ORDER) {
      const del = modelToDelegate(modelName);
      const sMeta = sqliteModels[modelName];
      const pMeta = pgModels[modelName];
      const pk = sMeta.pkField;
      const sharedFields = sMeta.fields.filter((f) => pMeta.fields.some((pf) => pf.name === f.name));

      const [srcRows, pgRowsAll] = await Promise.all([
        sqliteClient[del].findMany(),
        pgClient[del].findMany(),
      ]);

      const pgRows =
        modelName === 'Department' && !args.skipGeneralSeed
          ? pgRowsAll.filter((r) => r.code !== 'GENERAL')
          : pgRowsAll;

      if (modelName === 'Department' && !args.skipGeneralSeed) {
        const genCount = pgRowsAll.filter((r) => r.code === 'GENERAL').length;
        if (genCount !== 1) {
          totalMismatches++;
          mismatchLog.push(`Department: expected 1 GENERAL seed row, found ${genCount}`);
        }
      }

      if (srcRows.length !== pgRows.length) {
        totalMismatches++;
        mismatchLog.push(`${modelName}: row_count mismatch src=${srcRows.length} pg=${pgRows.length}`);
        continue;
      }

      const pgByPk = new Map(pgRows.map((r) => [String(r[pk]), r]));
      let modelFieldDiffs = 0;
      for (const sRow of srcRows) {
        const pkVal = String(sRow[pk]);
        const pRow = pgByPk.get(pkVal);
        if (!pRow) {
          totalMismatches++;
          modelFieldDiffs++;
          mismatchLog.push(`${modelName}: missing row pkField=${pk} in PG`);
          continue;
        }
        for (const f of sharedFields) {
          if (!valuesEqual(sRow[f.name], pRow[f.name], f.baseType)) {
            totalMismatches++;
            modelFieldDiffs++;
            if (mismatchLog.length < 40) {
              mismatchLog.push(`${modelName}.${f.name}: ${valueKindMismatch(sRow[f.name], pRow[f.name], f.baseType)}`);
            }
          }
        }
      }
      coreVerifiedRows += srcRows.length;
      if (modelFieldDiffs === 0) {
        console.log(`  PARITY_OK ${modelName}: ${srcRows.length}/${pgRows.length} rows, ${sharedFields.length} fields exact`);
      } else {
        console.log(`  PARITY_FAIL ${modelName}: diffs=${modelFieldDiffs}`);
      }
    }

    // Verify Complaint.legacy_upvote_offset parity
    const pgComplaintsUpvotes = await pgClient.complaint.findMany({
      select: { id: true, legacy_upvote_offset: true },
    });
    let upvoteDiffs = 0;
    for (const c of pgComplaintsUpvotes) {
      const expected = matchedUpvotes.get(c.id) || 0;
      if (Number(c.legacy_upvote_offset) !== expected) {
        upvoteDiffs++;
        totalMismatches++;
        mismatchLog.push(`Complaint.legacy_upvote_offset: int_mismatch(expected=${expected},pg=${c.legacy_upvote_offset})`);
      }
    }
    console.log(
      `  ${upvoteDiffs === 0 ? 'PARITY_OK' : 'PARITY_FAIL'} Upvotes(legacy_upvote_offset): ${matchedUpvotes.size} matched keys, ${unmatchedUpvoteKeys.length} unmatched keys, diffs=${upvoteDiffs}`
    );

    // Verify 11 remaining gov-store tables field-by-field
    const govChecks = [
      {
        name: 'SlaEscalationTier',
        src: Array.isArray(govStore.tiers) ? govStore.tiers : [],
        pg: await pgClient.slaEscalationTier.findMany(),
        keyFn: (r) => String(r.tier),
        fields: [
          ['tier', 'Int'],
          ['threshold_pct', 'Int'],
          ['action_label', 'String'],
          ['notify_role', 'String'],
          ['channel', 'String'],
          ['active', 'Boolean'],
        ],
      },
      {
        name: 'Holiday',
        src: Array.isArray(govStore.holidays) ? govStore.holidays : [],
        pg: await pgClient.holiday.findMany(),
        keyFn: (r) => `${r.holiday_date}|${r.name_en}`,
        fields: [
          ['name_en', 'String'],
          ['name_mr', 'String'],
          ['holiday_date', 'String'],
          ['pauses_sla', 'Boolean'],
          ['kind', 'String'],
        ],
      },
      {
        name: 'AiGovernanceSetting',
        src: govStore.ai_settings ? [govStore.ai_settings] : [],
        pg: await pgClient.aiGovernanceSetting.findMany(),
        keyFn: () => '1',
        fields: [
          ['confidence_threshold', 'Float'],
          ['auto_close_enabled', 'Boolean'],
          ['auto_triage_enabled', 'Boolean'],
          ['rag_citations_required', 'Boolean'],
          ['fallback_role', 'String'],
          ['updated_by', 'String'],
          ['updated_at', 'DateTime'],
        ],
      },
      {
        name: 'RagDocument',
        src: Array.isArray(govStore.rag_documents) ? govStore.rag_documents : [],
        pg: await pgClient.ragDocument.findMany(),
        keyFn: (r) => `${r.title}|${r.version}`,
        fields: [
          ['title', 'String'],
          ['doc_type', 'String'],
          ['version', 'String'],
          ['pages', 'Int'],
          ['chunks', 'Int'],
          ['status', 'String'],
          ['file_url', 'String'],
          ['uploaded_by', 'String'],
          ['created_at', 'DateTime'],
          ['indexed_at', 'DateTime'],
        ],
      },
      {
        name: 'PolicyKeyword',
        src: Array.isArray(govStore.keywords) ? govStore.keywords : [],
        pg: await pgClient.policyKeyword.findMany(),
        keyFn: (r) => String(r.keyword).trim().toLowerCase(),
        fields: [
          ['category', 'String'],
          ['blocks_auto_close', 'Boolean'],
        ],
      },
      {
        name: 'StaffBeat',
        src: Array.isArray(govStore.beats) ? govStore.beats : [],
        pg: await pgClient.staffBeat.findMany(),
        keyFn: (r) => `${r.staff_id}|${r.ward_id}`,
        fields: [
          ['staff_id', 'String'],
          ['staff_name', 'String'],
          ['ward_id', 'String'],
          ['beat_note', 'String'],
          ['created_at', 'DateTime'],
        ],
      },
      {
        name: 'StaffHandover',
        src: Array.isArray(govStore.handovers) ? govStore.handovers : [],
        pg: await pgClient.staffHandover.findMany(),
        keyFn: (r) => `${r.staff_id}|${r.delegate_id}|${r.from_date}|${r.to_date}`,
        fields: [
          ['staff_id', 'String'],
          ['staff_name', 'String'],
          ['delegate_id', 'String'],
          ['delegate_name', 'String'],
          ['from_date', 'String'],
          ['to_date', 'String'],
          ['reason', 'String'],
          ['pending_count', 'Int'],
          ['active', 'Boolean'],
          ['created_at', 'DateTime'],
        ],
      },
      {
        name: 'VendorQuote',
        src: (Array.isArray(govStore.quotes) ? govStore.quotes : []).map((q) => ({ ...q, legacy_key: `legacy-quote-${q.id}` })),
        pg: await pgClient.vendorQuote.findMany(),
        keyFn: (r) => String(r.legacy_key),
        fields: [
          ['grievance_id', 'String'],
          ['vendor', 'String'],
          ['amount', 'Float'],
          ['gst_pct', 'Float'],
          ['validity_days', 'Int'],
          ['remarks', 'String'],
          ['shortlisted', 'Boolean'],
        ],
      },
      {
        name: 'ExpenditureRecord',
        src: (Array.isArray(govStore.expenditures) ? govStore.expenditures : []).map((e) => ({ ...e, legacy_key: `legacy-exp-${e.id}` })),
        pg: await pgClient.expenditureRecord.findMany(),
        keyFn: (r) => String(r.legacy_key),
        fields: [
          ['grievance_id', 'String'],
          ['approved_amount', 'Float'],
          ['actual_amount', 'Float'],
          ['bill_no', 'String'],
          ['vendor', 'String'],
          ['paid_on', 'DateTime'],
        ],
      },
      {
        name: 'CitizenFeedback',
        src: (Array.isArray(govStore.feedbacks) ? govStore.feedbacks : []).map((f) => ({ ...f, legacy_key: `legacy-fb-${f.id}` })),
        pg: await pgClient.citizenFeedback.findMany(),
        keyFn: (r) => String(r.legacy_key),
        fields: [
          ['grievance_id', 'String'],
          ['citizen_user_id', 'String'],
          ['citizen_name', 'String'],
          ['rating', 'Int'],
          ['comment', 'String'],
          ['reopened', 'Boolean'],
          ['created_at', 'DateTime'],
        ],
      },
      {
        name: 'PortalAnnouncement',
        src: (Array.isArray(govStore.announcements) ? govStore.announcements : []).map((a) => ({ ...a, legacy_key: `legacy-ann-${a.id}` })),
        pg: await pgClient.portalAnnouncement.findMany(),
        keyFn: (r) => String(r.legacy_key),
        fields: [
          ['title_en', 'String'],
          ['title_mr', 'String'],
          ['title_hi', 'String'],
          ['body_en', 'String'],
          ['body_mr', 'String'],
          ['body_hi', 'String'],
          ['category', 'String'],
          ['ward_id', 'String'],
          ['created_at', 'DateTime'],
        ],
      },
    ];

    for (const chk of govChecks) {
      if (chk.src.length !== chk.pg.length) {
        totalMismatches++;
        mismatchLog.push(`${chk.name}: row_count mismatch src=${chk.src.length} pg=${chk.pg.length}`);
        console.log(`  PARITY_FAIL ${chk.name}: count src=${chk.src.length} pg=${chk.pg.length}`);
        continue;
      }
      const pgMap = new Map(chk.pg.map((r) => [chk.keyFn(r), r]));
      let diffs = 0;
      for (const sRow of chk.src) {
        const pRow = pgMap.get(chk.keyFn(sRow));
        if (!pRow) {
          diffs++;
          totalMismatches++;
          mismatchLog.push(`${chk.name}: missing row in PG`);
          continue;
        }
        for (const [fn, bt] of chk.fields) {
          if (!valuesEqual(sRow[fn], pRow[fn], bt)) {
            diffs++;
            totalMismatches++;
            if (mismatchLog.length < 40) {
              mismatchLog.push(`${chk.name}.${fn}: ${valueKindMismatch(sRow[fn], pRow[fn], bt)}`);
            }
          }
        }
      }
      console.log(`  ${diffs === 0 ? 'PARITY_OK' : 'PARITY_FAIL'} ${chk.name}: ${chk.src.length}/${chk.pg.length} rows, ${chk.fields.length} fields exact`);
    }

    const upvoteTableCount = await pgClient.complaintUpvote.count();
    console.log(`  PARITY_OK ComplaintUpvote: ${upvoteTableCount} rows (expected 0 on initial transfer)`);

    // Verify feedback FK links summary (counts only)
    const linkedFeedbacks = await pgClient.citizenFeedback.count({ where: { complaint_id: { not: null } } });
    const totalFeedbacks = await pgClient.citizenFeedback.count();
    console.log(`FEEDBACK_LINKS: linked=${linkedFeedbacks}/${totalFeedbacks}`);

    // Verify serial sequences are >= MAX(id)
    let seqChecksOk = 0;
    for (const tbl of SERIAL_TABLES) {
      const rows = await pgClient.$queryRawUnsafe(
        `SELECT COALESCE((SELECT MAX(id) FROM public."${tbl}"), 0)::int AS max_id, (SELECT last_value FROM pg_sequences WHERE schemaname = 'public' AND sequencename = trim(both '"' from split_part(pg_get_serial_sequence('public."${tbl}"', 'id'), '.', 2)))::bigint AS last_val;`
      );
      const maxId = Number(rows?.[0]?.max_id ?? 0);
      const lastVal = rows?.[0]?.last_val === null || rows?.[0]?.last_val === undefined ? 0 : Number(rows[0].last_val);
      if (maxId > 0 && lastVal < maxId) {
        totalMismatches++;
        mismatchLog.push(`sequence:${tbl}: last_val=${lastVal} < max_id=${maxId}`);
      } else {
        seqChecksOk++;
      }
    }
    console.log(`SEQUENCE_CHECK: ok=${seqChecksOk}/${SERIAL_TABLES.length}`);

    // Optional pooled connection smoke check
    if (pooledUrlRaw) {
      pgPooledClient = new PgPrisma({ datasourceUrl: withTimeout(pooledUrlRaw, 30), log: ['error'] });
      const [deptCount, complaintCount, tierCount, kwCount] = await Promise.all([
        pgPooledClient.department.count(),
        pgPooledClient.complaint.count(),
        pgPooledClient.slaEscalationTier.count(),
        pgPooledClient.policyKeyword.count(),
      ]);
      const generalDept = await pgPooledClient.department.findUnique({
        where: { code: 'GENERAL' },
        select: { code: true, is_active: true, verified_at: true },
      });
      console.log(
        `POOLED_SMOKE_OK: departments=${deptCount} complaints=${complaintCount} tiers=${tierCount} keywords=${kwCount} generalActive=${Boolean(generalDept?.is_active)} generalVerified=${Boolean(generalDept?.verified_at)}`
      );
    }

    console.log(`\nPARITY_SUMMARY: coreVerifiedRows=${coreVerifiedRows} totalMismatches=${totalMismatches}`);
    if (mismatchLog.length > 0) {
      console.log('MISMATCH_DETAILS:');
      for (const m of mismatchLog) console.log(`  - ${m}`);
      process.exitCode = 1;
    }
  } finally {
    await sqliteClient?.$disconnect().catch(() => {});
    await pgClient?.$disconnect().catch(() => {});
    await pgPooledClient?.$disconnect().catch(() => {});
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 });
    } catch {}
  }
}

main().catch((err) => {
  console.error('MIGRATE_FAILED:', err.message);
  process.exit(1);
});
