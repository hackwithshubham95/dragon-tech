// JanSahayak AI - Live Neon Excel Snapshot Export QA Suite (Phase 3)
// Targets Neon test-rehearsal ONLY (aborts if endpoint matches production).
// Overrides DATABASE_URL / DIRECT_URL / EMAIL_MODE=simulated / DISABLE_SLA_SCHEDULER=true / empty AI & SMTP keys in-process only.
// Never modifies .env, JanSahayak_AI_Master_Template.xlsx, or production data.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { spawn } = require('child_process');

const REPO = path.resolve(__dirname, '..');
const ExcelJS = require(path.join(REPO, 'node_modules', 'exceljs-hardened'));
const { PrismaClient } = require(path.join(REPO, 'node_modules', '@prisma', 'client'));

const PORT = Number(process.env.EXCEL_EXPORT_TEST_PORT || 3102);
const BASE = `http://127.0.0.1:${PORT}`;
const NON_NEON_PORT = PORT + 1;
const NON_NEON_BASE = `http://127.0.0.1:${NON_NEON_PORT}`;
const RUN_TAG = `EXPQA${Date.now().toString(36).toUpperCase()}`;
const SAMPLE_OUT =
  process.env.EXPORT_SAMPLE_OUT ||
  path.join(REPO, 'tmp', 'JanSahayak_AI_Live_Snapshot_SAMPLE_FAKE_DATA.xlsx');

function loadDotEnv() {
  const env = {};
  const p = path.join(REPO, '.env');
  if (!fs.existsSync(p)) return env;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    env[m[1]] = v;
  }
  return env;
}

function baseHostHash(urlStr) {
  const u = new URL(urlStr);
  return crypto.createHash('sha256').update(u.hostname.replace('-pooler', '')).digest('hex').slice(0, 8);
}

function withPoolerParams(urlStr) {
  if (!urlStr.includes('-pooler')) return urlStr;
  const u = new URL(urlStr);
  if (!u.searchParams.has('pgbouncer')) u.searchParams.set('pgbouncer', 'true');
  if (!u.searchParams.has('pool_timeout')) u.searchParams.set('pool_timeout', '30');
  if (!u.searchParams.has('connect_timeout')) u.searchParams.set('connect_timeout', '30');
  return u.toString();
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').toUpperCase();
}

function signSession(secret, user) {
  const payload = { ...user, exp: Date.now() + 1000 * 60 * 60 * 24 };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function extractSessionCookie(res) {
  const list =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers.get('set-cookie') || ''];
  for (const c of list) {
    const m = String(c).match(/jansahayak_session=([^;]+)/);
    if (m) return `jansahayak_session=${m[1]}`;
  }
  return '';
}

function startServer(port, envOverrides) {
  const nextBin = path.join(REPO, 'node_modules', 'next', 'dist', 'bin', 'next');
  const child = spawn(process.execPath, [nextBin, 'dev', '-p', String(port), '-H', '127.0.0.1'], {
    cwd: REPO,
    env: { ...process.env, ...envOverrides },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const logs = [];
  child.stdout.on('data', (d) => logs.push(d.toString()));
  child.stderr.on('data', (d) => logs.push(d.toString()));
  return { child, logs };
}

async function waitForServer(baseUrl, timeoutMs = 90000) {
  const dl = Date.now() + timeoutMs;
  while (Date.now() < dl) {
    try {
      const r = await fetch(`${baseUrl}/api/auth/me`, { cache: 'no-store' });
      if (r.status === 200 || r.status === 401) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Server at ${baseUrl} did not respond within ${timeoutMs}ms`);
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  try {
    child.kill('SIGTERM');
  } catch {}
  await new Promise((resolve) => {
    const t = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {}
      resolve();
    }, 5000);
    child.once('exit', () => {
      clearTimeout(t);
      resolve();
    });
  });
  await new Promise((r) => setTimeout(r, 1000));
}

function inspectZipXml(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('Missing ZIP EOCD');
  const entries = buf.readUInt16LE(eocd + 10);
  const cdOff = buf.readUInt32LE(eocd + 16);
  let cursor = cdOff;
  const names = [];
  let sheet1DvCount = -1;
  let formulaTagCount = 0;
  for (let i = 0; i < entries; i++) {
    const method = buf.readUInt16LE(cursor + 10);
    const cSz = buf.readUInt32LE(cursor + 20);
    const nl = buf.readUInt16LE(cursor + 28);
    const el = buf.readUInt16LE(cursor + 30);
    const cl = buf.readUInt16LE(cursor + 32);
    const lho = buf.readUInt32LE(cursor + 42);
    const name = buf.toString('utf8', cursor + 46, cursor + 46 + nl);
    names.push(name);
    cursor += 46 + nl + el + cl;
    if (name.startsWith('xl/worksheets/') && name.endsWith('.xml')) {
      const lnl = buf.readUInt16LE(lho + 26);
      const lel = buf.readUInt16LE(lho + 28);
      const raw = buf.subarray(lho + 30 + lnl + lel, lho + 30 + lnl + lel + cSz);
      const xml = (method === 8 ? zlib.inflateRawSync(raw) : raw).toString('utf8');
      formulaTagCount += (xml.match(/<(?:[a-z0-9_]+:)?f(?:\s|>|\/)/gi) || []).length;
      if (name === 'xl/worksheets/sheet1.xml') {
        sheet1DvCount = (xml.match(/<dataValidation\b/g) || []).length;
      }
    }
  }
  return { entries, names, sheet1DvCount, formulaTagCount };
}

function sheetToObjects(ws) {
  const headers = [];
  for (let c = 1; c <= ws.columnCount; c++) {
    headers.push(String(ws.getRow(1).getCell(c).value ?? ''));
  }
  const rows = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const obj = {};
    let hasAny = false;
    for (let c = 1; c <= headers.length; c++) {
      const v = row.getCell(c).value;
      if (v !== null && v !== undefined && v !== '') hasAny = true;
      obj[headers[c - 1]] = v;
    }
    if (hasAny) rows.push(obj);
  }
  return { headers, rows };
}

async function downloadExport(baseUrl, cookie) {
  const res = await fetch(`${baseUrl}/api/admin/excel/export`, {
    headers: cookie ? { Cookie: cookie } : {},
    cache: 'no-store',
  });
  const buf = res.status === 200 ? Buffer.from(await res.arrayBuffer()) : Buffer.alloc(0);
  const text = res.status !== 200 ? await res.text() : '';
  return { res, buf, text };
}

async function main() {
  const fileEnv = loadDotEnv();
  const prodDb = fileEnv.DATABASE_URL || '';
  const testDb = process.env.NEON_TEST_DATABASE_URL || fileEnv.NEON_TEST_DATABASE_URL || '';
  const testDir = process.env.NEON_TEST_DIRECT_URL || fileEnv.NEON_TEST_DIRECT_URL || '';
  const sessionSecret = process.env.SESSION_SECRET || fileEnv.SESSION_SECRET || '';

  if (!testDb || !testDir) {
    console.log('SKIP: NEON_TEST_DATABASE_URL / NEON_TEST_DIRECT_URL not configured.');
    return;
  }
  if (prodDb) {
    const prodH = baseHostHash(prodDb);
    const testH = baseHostHash(testDb);
    const testDirH = baseHostHash(testDir);
    if (testH === prodH || testDirH === prodH || testH !== testDirH) {
      throw new Error(`SAFETY ABORT: test branch hash (${testH}/${testDirH}) conflicts with production (${prodH})`);
    }
    console.log('SAFETY_CONFIRMED:', { prodH, testH, testDirH });
  }
  if (sessionSecret.length < 16) {
    throw new Error('SESSION_SECRET missing or shorter than 16 characters.');
  }

  const templatePath = path.join(REPO, 'JanSahayak_AI_Master_Template.xlsx');
  const templateHashBefore = sha256File(templatePath);
  const testPoolUrl = withPoolerParams(testDb);
  const prisma = new PrismaClient({ datasources: { db: { url: testPoolUrl } } });

  const results = [];
  let passed = 0;
  let failed = 0;
  const assert = (name, ok, expected, actual) => {
    if (ok) passed++;
    else failed++;
    results.push({ name, status: ok ? 'PASS' : 'FAIL', expected, actual });
    console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name} :: ${actual}`);
  };

  let srv = null;
  let nonNeonSrv = null;
  const createdBulkPrefix = `BULK-${RUN_TAG}-`;
  let bulkCleaned = false;
  let testComplaintIds = [];

  try {
    const [adminUser, swmDept, pwdDept, wtrDept, swmOfficer, pwdOfficer, unlinkedFbSample] = await Promise.all([
      prisma.user.findFirst({ where: { role: 'ADMIN' } }),
      prisma.department.findFirst({ where: { code: 'SWM' } }),
      prisma.department.findFirst({ where: { code: 'PWD' } }),
      prisma.department.findFirst({ where: { code: 'WTR' } }),
      prisma.officer.findFirst({ where: { department: { code: 'SWM' } }, include: { user: true } }),
      prisma.officer.findFirst({ where: { department: { code: 'PWD' } }, include: { user: true } }),
      prisma.citizenFeedback.findFirst({ where: { complaint_id: null } }),
    ]);

    if (!adminUser || !swmDept || !pwdDept || !wtrDept || !swmOfficer || !pwdOfficer) {
      throw new Error('Missing expected seeded records in test-rehearsal');
    }

    const adminCookie = `jansahayak_session=${signSession(sessionSecret, {
      id: adminUser.id,
      name: adminUser.name,
      email: adminUser.email,
      role: 'ADMIN',
    })}`;
    const officerCookie = `jansahayak_session=${signSession(sessionSecret, {
      id: swmOfficer.user.id,
      name: swmOfficer.user.name,
      email: swmOfficer.user.email,
      role: swmOfficer.user.role,
      department_id: swmOfficer.department_id,
      officer_id: swmOfficer.id,
    })}`;

    const envOverrides = {
      DATABASE_URL: testPoolUrl,
      DIRECT_URL: testDir,
      PORT: String(PORT),
      EMAIL_MODE: 'simulated',
      DISABLE_SLA_SCHEDULER: 'true',
      DEMO_MODE: 'false',
      GEMINI_API_KEY: '',
      AI_PROVIDER_KEY: '',
      EMBEDDING_API_KEY: '',
      SMTP_HOST: '',
      SMTP_USER: '',
      SMTP_PASS: '',
      APP_BASE_URL: BASE,
      NEXT_PUBLIC_APP_URL: BASE,
    };

    srv = startServer(PORT, envOverrides);
    await waitForServer(BASE);

    const auditCountBefore = await prisma.auditLog.count({ where: { action: 'EXCEL_LIVE_EXPORT' } });

    // Create 2 synthetic citizens (simulating two teammates / separate sessions)
    const cit1Email = `exp-qa-1-${RUN_TAG.toLowerCase()}@example.invalid`;
    const cit2Email = `exp-qa-2-${RUN_TAG.toLowerCase()}@example.invalid`;
    const fakePass = `FakeExp-${RUN_TAG}!`;
    const reg1 = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ signup: true, email: cit1Email, password: fakePass, full_name: `Fake Export Citizen 1 ${RUN_TAG}` }),
    });
    const cit1Cookie = extractSessionCookie(reg1);
    const cit1User = (await reg1.json()).user;

    const reg2 = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ signup: true, email: cit2Email, password: fakePass, full_name: `Fake Export Citizen 2 ${RUN_TAG}` }),
    });
    const cit2Cookie = extractSessionCookie(reg2);
    const cit2User = (await reg2.json()).user;

    // TEST 8: Auth check (anon -> 401, citizen + all non-ADMIN staff roles -> 403)
    const anonExp = await downloadExport(BASE, '');
    const citExp = await downloadExport(BASE, cit1Cookie);
    const offExp = await downloadExport(BASE, officerCookie);
    const extraNonAdminChecks = [];
    for (const roleName of ['SENIOR_OFFICER', 'DEPARTMENT_SUPERVISOR', 'CFC_CLERK', 'GRIEVANCE_DESK_OPERATOR', 'AUDITOR']) {
      const fakeRoleCookie = `jansahayak_session=${signSession(sessionSecret, {
        id: `fake-${roleName.toLowerCase()}`,
        name: `Fake ${roleName}`,
        email: `fake-${roleName.toLowerCase()}@example.invalid`,
        role: roleName,
      })}`;
      const r = await downloadExport(BASE, fakeRoleCookie);
      extraNonAdminChecks.push({ role: roleName, status: r.res.status });
    }
    assert(
      '8. Unauthorized downloads blocked for anon & all non-ADMIN roles',
      anonExp.res.status === 401 &&
        citExp.res.status === 403 &&
        offExp.res.status === 403 &&
        extraNonAdminChecks.every((c) => c.status === 403),
      'anon=401, citizen/officer/senior/supervisor/clerk/desk/auditor=403',
      `anon=${anonExp.res.status}, citizen=${citExp.res.status}, officer=${offExp.res.status}, others=${JSON.stringify(extraNonAdminChecks)}`
    );

    // TEST 1: Create complaint #1 (Teammate A, WTR unambiguous D002) with formula-injection payload & Nanded taluka
    const sub1Res = await fetch(`${BASE}/api/grievances`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cit1Cookie },
      body: JSON.stringify({
        category: 'water',
        department_id: wtrDept.id,
        title: `=SUM(1,2) Fake QA Water Pipe ${RUN_TAG}`,
        description: `=HYPERLINK("http://evil.invalid","click") Fake QA pipeline leak ${RUN_TAG}`,
        location_text: 'Station Road, Nanded',
        priority: 'high',
        language: 'en',
      }),
    });
    const c1 = await sub1Res.json();
    testComplaintIds.push(c1.id);

    // TEST 5: Create complaint #2 (Teammate B, PWD ambiguous D codes) + complaint #3 (sensitive identity-hidden)
    const sub2Res = await fetch(`${BASE}/api/grievances`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cit2Cookie },
      body: JSON.stringify({
        category: 'road',
        department_id: pwdDept.id,
        title: `Fake QA Pothole by Teammate B ${RUN_TAG}`,
        description: `Synthetic teammate B pothole complaint ${RUN_TAG}`,
        location_text: 'Unnamed Lane Without Comma',
        priority: 'medium',
        language: 'en',
      }),
    });
    const c2 = await sub2Res.json();
    testComplaintIds.push(c2.id);

    const sub3Res = await fetch(`${BASE}/api/grievances`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cit1Cookie },
      body: JSON.stringify({
        category: 'other',
        department_id: swmDept.id,
        title: `SECRET_PHRASE_${RUN_TAG} bribery harassment complaint`,
        description: `SECRET_CITIZEN_DETAIL_${RUN_TAG} officer demanding bribe at SecretWard99`,
        location_text: 'SecretSpot99, Nanded',
        priority: 'critical',
        language: 'en',
      }),
    });
    const c3 = await sub3Res.json();
    testComplaintIds.push(c3.id);
    // Ensure c3 specifically tests sensitive_flag=true, identity_protection_flag=false
    await prisma.complaint.update({
      where: { id: c3.id },
      data: { sensitive_flag: true, identity_protection_flag: false },
    });

    // Also create c4: identity_protection_flag=true (whistleblower case with self-declared name/phone/email in free text)
    const whistleToken = `WHISTLE-${RUN_TAG}-01`;
    const whistleName = `SelfDeclaredName${RUN_TAG}`;
    const c4 = await prisma.complaint.create({
      data: {
        complaint_id: whistleToken,
        citizen_id: cit2User.id,
        original_text: `WHISTLE_TEXT_${RUN_TAG} Myself ${whistleName} phone 9876543210 mail leak-${RUN_TAG}@example.invalid`,
        language: 'en',
        category: 'Corruption & Bribery',
        description: `WHISTLE_TEXT_${RUN_TAG}`,
        location: `PrivateSpot99_${RUN_TAG}, Nanded`,
        urgency: 'EMERGENCY',
        priority: 'CRITICAL',
        status: 'HUMAN_REVIEW_REQUIRED',
        department_id: swmDept.id,
        sensitive_flag: true,
        identity_protection_flag: true,
        sla_deadline: new Date(Date.now() + 2 * 86400000),
      },
    });
    testComplaintIds.push(c4.id);

    // Seed synthetic Approval, Inspection, HumanReview, StatusHistory & Feedback on c1, c3, c4
    await prisma.approval.createMany({
      data: [
        { complaint_id: c1.id, approver_id: adminUser.id, approval_type: 'ESTIMATE_SANCTION', status: 'APPROVED', comments: `OK_APPROVAL_${RUN_TAG}` },
        { complaint_id: c3.id, approver_id: adminUser.id, approval_type: 'SENSITIVE_CLOSURE', status: 'PENDING', comments: `SECRET_APPROVAL_${RUN_TAG}` },
        { complaint_id: c4.id, approver_id: adminUser.id, approval_type: 'WHISTLE_CLOSURE', status: 'PENDING', comments: `WHISTLE_APPROVAL_${RUN_TAG}` },
      ],
    });
    await prisma.inspectionReport.createMany({
      data: [
        { complaint_id: c1.id, inspector_id: swmOfficer.user_id, findings: `OK_INSPECTION_${RUN_TAG}`, estimated_cost: 12000, recommended_action: 'Replace clamp' },
        { complaint_id: c3.id, inspector_id: swmOfficer.user_id, findings: `SECRET_INSPECTION_${RUN_TAG}`, estimated_cost: 99999, recommended_action: `SECRET_ACTION_${RUN_TAG}` },
        { complaint_id: c4.id, inspector_id: swmOfficer.user_id, findings: `WHISTLE_INSPECTION_${RUN_TAG}`, estimated_cost: 55555, recommended_action: `WHISTLE_ACTION_${RUN_TAG}` },
      ],
    });
    await prisma.humanReview.createMany({
      data: [
        { complaint_id: c3.id, reviewer_id: adminUser.id, status: 'PENDING', review_reason: `SECRET_HR_REASON_${RUN_TAG}`, findings: `SECRET_HR_FINDING_${RUN_TAG}`, recommendation: `SECRET_HR_REC_${RUN_TAG}` },
        { complaint_id: c4.id, reviewer_id: adminUser.id, status: 'PENDING', review_reason: `WHISTLE_HR_REASON_${RUN_TAG}`, findings: `WHISTLE_HR_FINDING_${RUN_TAG}`, recommendation: `WHISTLE_HR_REC_${RUN_TAG}` },
      ],
    });
    await prisma.complaintStatusHistory.create({
      data: { complaint_id: c4.id, from_status: 'DRAFT', to_status: 'HUMAN_REVIEW_REQUIRED', changed_by_id: cit2User.id, remarks: `WHISTLE_HIST_REMARK_${RUN_TAG}` },
    });
    await prisma.citizenFeedback.create({
      data: { grievance_id: c4.complaint_id, complaint_id: c4.id, citizen_name: whistleName, rating: 1, comment: `WHISTLE_FB_${RUN_TAG}`, reopened: true },
    });
    await prisma.complaintUpvote.create({
      data: { complaint_id: c4.id, user_id: cit2User.id },
    });
    await prisma.complaintEvidence.create({
      data: {
        complaint_id: c4.id,
        file_url: `https://example.invalid/evidence-${RUN_TAG}.jpg`,
        file_type: 'IMAGE',
        caption: `WHISTLE_EVIDENCE_${RUN_TAG}`,
        uploaded_by_id: cit2User.id,
        is_internal: false,
      },
    });

    // TEST 1 & 2: Download #1 and verify c1 & c2 appear in correct sheets & columns
    const exp1 = await downloadExport(BASE, adminCookie);
    const cacheCtrl = String(exp1.res.headers.get('cache-control') || '');
    assert('1. New complaint saved & export HTTP 200 (private no-store)', sub1Res.status === 201 && exp1.res.status === 200 && exp1.buf.length > 0 && cacheCtrl.includes('private') && cacheCtrl.includes('no-store'), '201 + 200 xlsx + private no-store', `sub1=${sub1Res.status}, exp1=${exp1.res.status}, bytes=${exp1.buf.length}, cc=${cacheCtrl}`);

    const zip1 = inspectZipXml(exp1.buf);
    const wb1 = new ExcelJS.Workbook();
    await wb1.xlsx.load(exp1.buf);
    const expectedSheets = [
      'Master_Complaints', 'Data_Types', 'Snapshot_Info', 'Complaint_Meta',
      'Assignments', 'Status_History', 'Approvals', 'Inspections',
      'Human_Reviews', 'Departments', 'Officers', 'Feedback', 'Upvotes', 'Evidence',
      'Category_Policy_Master',
      'Policy_State', 'Intake_Answers', 'Escalations', 'Work_Orders', 'Policy_Version_Log',
    ];
    const sheetNames1 = wb1.worksheets.map((w) => w.name);
    const mc1 = sheetToObjects(wb1.getWorksheet('Master_Complaints'));
    const cm1 = sheetToObjects(wb1.getWorksheet('Complaint_Meta'));
    const c1Row = mc1.rows.find((r) => r.grievance_id === c1.token);
    const c2Row = mc1.rows.find((r) => r.grievance_id === c2.token);
    const c3Row = mc1.rows.find((r) => r.grievance_id === c3.token);
    const c3Meta = cm1.rows.find((r) => r.grievance_id === c3.token);

    assert(
      '2. Appears in Master_Complaints with template formatting, 20 sheets, 0 formulas, compact validations',
      JSON.stringify(sheetNames1) === JSON.stringify(expectedSheets) &&
        mc1.headers.length === 33 &&
        zip1.formulaTagCount === 0 &&
        zip1.sheet1DvCount === 10 &&
        Boolean(c1Row) &&
        c1Row.category_id === 'C004' &&
        c1Row.department_id === 'D002' &&
        c1Row.broad_location_taluka === 'Nanded' &&
        c1Row.broad_location_locality === 'Station Road' &&
        c1Row.data_origin === 'NEON_LIVE_EXPORT' &&
        String(c1Row.complaint_text).startsWith("'") &&
        wb1.getWorksheet('Master_Complaints').autoFilter === 'A1:AG1',
      '20 sheets, 33 cols, 0 formulas, 10 compact validations, C004, WTR->D002, taluka=Nanded, formula neutralized',
      `sheets=${sheetNames1.length}, cols=${mc1.headers.length}, formulas=${zip1.formulaTagCount}, dvs=${zip1.sheet1DvCount}, c1Cat=${c1Row?.category_id}, c1Dept=${c1Row?.department_id}, c1Taluka=${c1Row?.broad_location_taluka}, c1Origin=${c1Row?.data_origin}, c1SafeFormula=${String(c1Row?.complaint_text || '').startsWith("'")}`
    );

    // Verify the 4 policy master columns across Master_Complaints & Category_Policy_Master
    const cpm1 = sheetToObjects(wb1.getWorksheet('Category_Policy_Master'));
    const unsafeMasterRows = mc1.rows.filter(
      (r) => (r.sensitive === 'TRUE' || r.identity_hiding === 'TRUE') && r.auto_resolution_allowed === 'TRUE'
    );
    const unsafeCpmRows = cpm1.rows.filter(
      (r) => (r.sensitive === 'TRUE' || r.identity_hiding === 'TRUE') && r.auto_resolution_allowed === 'TRUE'
    );
    const cpmC010 = cpm1.rows.find((r) => r.category_id === 'C010');
    const cpmC001 = cpm1.rows.find((r) => r.category_id === 'C001');
    const nonBlank4ColRows = mc1.rows.filter(
      (r) => r.sensitive && r.identity_hiding && r.default_priority && r.auto_resolution_allowed
    ).length;
    const maskedBadPriorityRows = mc1.rows.filter(
      (r) =>
        (r.sensitive === 'TRUE' || r.identity_hiding === 'TRUE') &&
        (r.default_priority !== null || r.auto_resolution_allowed !== 'FALSE')
    );
    const nonMaskedCategorizedMissing4 = mc1.rows.filter(
      (r) =>
        r.sensitive === 'FALSE' &&
        r.identity_hiding === 'FALSE' &&
        Boolean(r.category_id) &&
        !(r.default_priority && r.auto_resolution_allowed)
    );
    const expectedCatMasterCount = await prisma.grievanceCategoryMaster.count();
    assert(
      '4 Policy Columns: sensitive, identity_hiding, default_priority, auto_resolution_allowed enforced & synced with Category_Policy_Master',
      cpm1.rows.length === expectedCatMasterCount &&
        cpm1.rows.length >= 30 &&
        cpmC001?.sensitive === 'FALSE' &&
        cpmC001?.identity_hiding === 'FALSE' &&
        cpmC001?.default_priority === 'HIGH' &&
        cpmC001?.auto_resolution_allowed === 'TRUE' &&
        cpmC010?.sensitive === 'TRUE' &&
        cpmC010?.identity_hiding === 'TRUE' &&
        cpmC010?.default_priority === 'CRITICAL' &&
        cpmC010?.auto_resolution_allowed === 'FALSE' &&
        unsafeMasterRows.length === 0 &&
        unsafeCpmRows.length === 0 &&
        maskedBadPriorityRows.length === 0 &&
        nonMaskedCategorizedMissing4.length === 0 &&
        c1Row?.sensitive === 'FALSE' &&
        c1Row?.identity_hiding === 'FALSE' &&
        c1Row?.default_priority === 'MEDIUM' &&
        c1Row?.auto_resolution_allowed === 'TRUE' &&
        c2Row?.category_id === 'C001' &&
        c2Row?.default_priority === 'HIGH' &&
        c2Row?.auto_resolution_allowed === 'TRUE' &&
        c3Row?.sensitive === 'TRUE' &&
        c3Row?.default_priority === null &&
        c3Row?.auto_resolution_allowed === 'FALSE',
      `master rows=${expectedCatMasterCount}, 0 unsafe auto-res rows, 0 masked priority leaks, 0 unmasked categorized rows missing 4 cols`,
      `cpmRows=${cpm1.rows.length}, unsafeMc=${unsafeMasterRows.length}, unsafeCpm=${unsafeCpmRows.length}, maskedBad=${maskedBadPriorityRows.length}, nonMaskedCatMissing=${nonMaskedCategorizedMissing4.length}, c1=[${c1Row?.sensitive},${c1Row?.identity_hiding},${c1Row?.default_priority},${c1Row?.auto_resolution_allowed}], c2=[${c2Row?.category_id},${c2Row?.default_priority},${c2Row?.auto_resolution_allowed}], c3=[${c3Row?.sensitive},${c3Row?.default_priority},${c3Row?.auto_resolution_allowed}], populated4Cols=${nonBlank4ColRows}/${mc1.rows.length}`
    );

    // Verify sla_days rounded up (no 0-day rows for positive durations) + exact_sla_hours & master_sla_days in Complaint_Meta
    const zeroSlaRows = mc1.rows.filter((r) => r.sla_days === 0);
    const shortSlaRow = mc1.rows.find((r) => r.grievance_id === 'MH-MC-2026-00105');
    const shortSlaMeta = cm1.rows.find((r) => r.grievance_id === 'MH-MC-2026-00105');
    const c1Meta = cm1.rows.find((r) => r.grievance_id === c1.token);
    const cmHeaders1 = sheetToObjects(wb1.getWorksheet('Complaint_Meta')).headers;
    assert(
      'SLA Days: rounded UP (0 zero-day rows), exact_sla_hours & master_sla_days exposed in Complaint_Meta',
      zeroSlaRows.length === 0 &&
        cmHeaders1.includes('exact_sla_hours') &&
        cmHeaders1.includes('master_sla_days') &&
        cmHeaders1.includes('sla_matches_master') &&
        c1Row?.sla_days === 5 &&
        c1Meta?.exact_sla_hours === 120 &&
        c1Meta?.master_sla_days === 5 &&
        c1Meta?.sla_matches_master === 'TRUE' &&
        (!shortSlaRow || (shortSlaRow.sla_days === 1 && shortSlaMeta?.exact_sla_hours === 6)),
      '0 zero-day rows, 6h->1d with exact_sla_hours=6, c1=5d/120h matching master',
      `zeroRows=${zeroSlaRows.length}, c1=[${c1Row?.sla_days}d,${c1Meta?.exact_sla_hours}h,master=${c1Meta?.master_sla_days},match=${c1Meta?.sla_matches_master}], 00105=[${shortSlaRow?.sla_days}d,${shortSlaMeta?.exact_sla_hours}h]`
    );

    // Check Part B direct D-code routing (C001 -> D001) + missing taluka NEVER guessed
    assert(
      'Part B Routing & No Guessing: C001 routed to D001 & missing taluka left blank',
      c2Row &&
        c2Row.department_id === 'D001' &&
        Boolean(c2Row.service_scope) &&
        Boolean(c2Row.mock_webhook_id) &&
        (c2Row.broad_location_taluka === null || c2Row.broad_location_taluka === '') &&
        c2Row.broad_location_locality === 'Unnamed Lane Without Comma',
      'C001 routed directly to D001 with directory fields, missing taluka blank',
      `deptId=${JSON.stringify(c2Row?.department_id)}, scope=${JSON.stringify(c2Row?.service_scope)}, webhook=${JSON.stringify(c2Row?.mock_webhook_id)}, taluka=${JSON.stringify(c2Row?.broad_location_taluka)}`
    );

    // TEST 5: Teammate B complaint present
    assert(
      '5. Data entered by another user/teammate appears',
      Boolean(c2Row) && String(c2Row.complaint_text).includes(RUN_TAG),
      'c2 present in export',
      `found=${Boolean(c2Row)}, token=${c2.token}`
    );

    // Strict Step 1 privacy policy: ALL sensitive & identity-protected data masked across ALL sheets
    // (including for ADMIN), ALL citizen names/phones/emails omitted on normal AND protected rows,
    // unlinked feedback masked with [REDACTED - UNLINKED], zero auth secrets leaked.
    let fullTextAllSheets = '';
    for (const ws of wb1.worksheets) {
      ws.eachRow((row) => {
        row.eachCell((cell) => {
          fullTextAllSheets += ' ' + String(cell.value ?? '');
        });
      });
    }
    const leakedAuthSecrets = ['scrypt$', 'verification_token_hash', 'password_hash', 'AIza'].filter((s) =>
      fullTextAllSheets.includes(s)
    );
    const forbiddenPlaintext = [
      `SECRET_PHRASE_${RUN_TAG}`,
      `SECRET_CITIZEN_DETAIL_${RUN_TAG}`,
      'SecretSpot99',
      'SecretWard99',
      `SECRET_APPROVAL_${RUN_TAG}`,
      `SECRET_INSPECTION_${RUN_TAG}`,
      `SECRET_ACTION_${RUN_TAG}`,
      `SECRET_HR_REASON_${RUN_TAG}`,
      `SECRET_HR_FINDING_${RUN_TAG}`,
      `SECRET_HR_REC_${RUN_TAG}`,
      `WHISTLE_TEXT_${RUN_TAG}`,
      whistleName,
      '9876543210',
      `leak-${RUN_TAG}@example.invalid`,
      `PrivateSpot99_${RUN_TAG}`,
      `WHISTLE_APPROVAL_${RUN_TAG}`,
      `WHISTLE_INSPECTION_${RUN_TAG}`,
      `WHISTLE_ACTION_${RUN_TAG}`,
      `WHISTLE_HR_REASON_${RUN_TAG}`,
      `WHISTLE_HR_FINDING_${RUN_TAG}`,
      `WHISTLE_HR_REC_${RUN_TAG}`,
      `WHISTLE_HIST_REMARK_${RUN_TAG}`,
      `WHISTLE_FB_${RUN_TAG}`,
      `WHISTLE_EVIDENCE_${RUN_TAG}`,
      `evidence-${RUN_TAG}.jpg`,
      `Fake Export Citizen 1 ${RUN_TAG}`,
      `Fake Export Citizen 2 ${RUN_TAG}`,
      cit1Email,
      cit2Email,
    ].filter((s) => fullTextAllSheets.includes(s));

    const c4Row = mc1.rows.find((r) => r.grievance_id === c4.complaint_id);
    const c4Meta = cm1.rows.find((r) => r.grievance_id === c4.complaint_id);
    const c1MetaCheck = cm1.rows.find((r) => r.grievance_id === c1.token);
    const shRows1 = sheetToObjects(wb1.getWorksheet('Status_History')).rows;
    const c4Sh = shRows1.filter((r) => r.grievance_id === c4.complaint_id);
    const hrRows1 = sheetToObjects(wb1.getWorksheet('Human_Reviews')).rows;
    const c3Hr = hrRows1.filter((r) => r.grievance_id === c3.token);
    const c4Hr = hrRows1.filter((r) => r.grievance_id === c4.complaint_id);
    const apRows1 = sheetToObjects(wb1.getWorksheet('Approvals')).rows;
    const c3Ap = apRows1.filter((r) => r.grievance_id === c3.token);
    const c4Ap = apRows1.filter((r) => r.grievance_id === c4.complaint_id);
    const insRows1 = sheetToObjects(wb1.getWorksheet('Inspections')).rows;
    const c3Ins = insRows1.filter((r) => r.grievance_id === c3.token);
    const c4Ins = insRows1.filter((r) => r.grievance_id === c4.complaint_id);
    const fbRows1 = sheetToObjects(wb1.getWorksheet('Feedback')).rows;
    const c4Fb = fbRows1.find((r) => r.complaint_id === c4.id);
    const upRows1 = sheetToObjects(wb1.getWorksheet('Upvotes')).rows;
    const c4Up = upRows1.find((r) => r.complaint_id === c4.id);
    const evRows1 = sheetToObjects(wb1.getWorksheet('Evidence')).rows;
    const c4Ev = evRows1.find((r) => r.complaint_id === c4.id);
    const unlinkedOut = fbRows1.filter((r) => r.is_linked_to_complaint === 'FALSE');
    const unlinkedMaskedOk = unlinkedOut.every(
      (r) =>
        (r.citizen_name === null || r.citizen_name === '') &&
        (!r.comment || r.comment === '[REDACTED - UNLINKED]')
    );
    const allCitizenFieldsEmpty =
      cm1.rows.every((r) => !r.citizen_name && !r.citizen_phone && !r.citizen_email) &&
      fbRows1.every((r) => !r.citizen_name) &&
      upRows1.every((r) => !r.user_name && !r.user_email);

    const c3Tok = c3Row?.identity_hiding === 'TRUE' ? '[REDACTED - IDENTITY PROTECTED]' : '[REDACTED - SENSITIVE]';
    const ps1 = sheetToObjects(wb1.getWorksheet('Policy_State'));
    const ia1 = sheetToObjects(wb1.getWorksheet('Intake_Answers'));
    const c1Ps = ps1.rows.find((r) => r.grievance_id === c1.token);
    const c3Ps = ps1.rows.find((r) => r.grievance_id === c3.token);
    const c4Ps = ps1.rows.find((r) => r.grievance_id === c4.complaint_id);
    const c4Ia = ia1.rows.find((r) => r.grievance_id === c4.complaint_id);
    assert(
      'Step 1 Privacy: ALL sensitive/identity-protected rows masked & ZERO citizen names/phones/emails across 20 sheets (incl. ADMIN)',
      leakedAuthSecrets.length === 0 &&
        forbiddenPlaintext.length === 0 &&
        allCitizenFieldsEmpty &&
        c1MetaCheck?.citizen_id === '[REDACTED]' &&
        c3Row?.complaint_text === c3Tok &&
        c3Meta?.description === c3Tok &&
        c3Row?.broad_location_locality === c3Tok &&
        c3Ps?.category_master_id === c3Tok &&
        c3Ap.every((r) => !r.comments || r.comments === c3Tok) &&
        c3Ins.every((r) => r.findings === c3Tok && r.estimated_cost === null) &&
        c3Hr.every((r) => r.review_reason === c3Tok) &&
        c4Row?.complaint_text === '[REDACTED - IDENTITY PROTECTED]' &&
        c4Row?.broad_location_locality === '[REDACTED - IDENTITY PROTECTED]' &&
        c4Meta?.citizen_id === '[REDACTED - IDENTITY PROTECTED]' &&
        c4Ps?.category_master_id === '[REDACTED - IDENTITY PROTECTED]' &&
        c4Ia?.category_master_id === '[REDACTED - IDENTITY PROTECTED]' &&
        c1Ps?.exact_sla_hours === 120 &&
        c4Sh.every((r) => r.changed_by_name === '[REDACTED - IDENTITY PROTECTED]' && (!r.remarks || r.remarks === '[REDACTED - IDENTITY PROTECTED]')) &&
        c4Ap.every((r) => !r.comments || r.comments === '[REDACTED - IDENTITY PROTECTED]') &&
        c4Ins.every((r) => r.findings === '[REDACTED - IDENTITY PROTECTED]') &&
        c4Hr.every((r) => r.review_reason === '[REDACTED - IDENTITY PROTECTED]') &&
        c4Fb?.comment === '[REDACTED - IDENTITY PROTECTED]' &&
        c4Up?.user_id === '[REDACTED - IDENTITY PROTECTED]' &&
        c4Ev?.caption === '[REDACTED - IDENTITY PROTECTED]' &&
        c4Ev?.file_url === '[REDACTED - IDENTITY PROTECTED]' &&
        (!unlinkedFbSample || unlinkedOut.length > 0) &&
        unlinkedMaskedOk,
      '0 auth secrets, 0 forbidden plaintext, 0 citizen PII fields, c3/c4/unlinked strictly masked across 20 sheets + exact_sla_hours in Policy_State',
      `authLeaks=${JSON.stringify(leakedAuthSecrets)}, plaintextLeaks=${JSON.stringify(forbiddenPlaintext)}, allCitizenFieldsEmpty=${allCitizenFieldsEmpty}, unlinkedMaskedOk=${unlinkedMaskedOk}, c3Tok=${c3Tok}, c1PsHrs=${c1Ps?.exact_sla_hours}`
    );

    // Check Officers & Departments sheets exclude emails, phones & tokens
    const deptHeaders = sheetToObjects(wb1.getWorksheet('Departments')).headers;
    const offHeaders = sheetToObjects(wb1.getWorksheet('Officers')).headers;
    const badHeaders = [...deptHeaders, ...offHeaders].filter((h) => /email|phone|token|password|hash/i.test(h));
    assert(
      'Security: Departments & Officers omit email/phone/token/password columns',
      badHeaders.length === 0,
      '0 sensitive columns',
      `badHeaders=${JSON.stringify(badHeaders)}`
    );

    // TEST 3 & 4: Assign officer + change department + change status + resolve + feedback + upvote on c1
    const asgn = await fetch(`${BASE}/api/complaints/${c1.id}/assign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ officer_id: pwdOfficer.id, notes: `Assigned ${RUN_TAG}` }),
    });
    const deptPut = await fetch(`${BASE}/api/grievances`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ id: c1.id, department_id: pwdDept.id, toggle_upvote: true }),
    });
    const stPut = await fetch(`${BASE}/api/complaints/${c1.id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ to_status: 'WORK_ASSIGNED', remarks: `Status change ${RUN_TAG}` }),
    });
    const resPost = await fetch(`${BASE}/api/complaints/${c1.id}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ actions_taken: `Repaired leak ${RUN_TAG}`, is_verified: true, auto_notify_citizen: true }),
    });
    const fbPost = await fetch(`${BASE}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cit1Cookie },
      body: JSON.stringify({ grievance_id: c1.id, action: 'CONFIRM', rating: 5, comment: `Great fix ${RUN_TAG}`, reopened: false }),
    });

    const exp2 = await downloadExport(BASE, adminCookie);
    const wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load(exp2.buf);
    const mc2 = sheetToObjects(wb2.getWorksheet('Master_Complaints')).rows;
    const cm2 = sheetToObjects(wb2.getWorksheet('Complaint_Meta')).rows;
    const as2 = sheetToObjects(wb2.getWorksheet('Assignments')).rows;
    const sh2 = sheetToObjects(wb2.getWorksheet('Status_History')).rows;
    const fb2 = sheetToObjects(wb2.getWorksheet('Feedback')).rows;
    const up2 = sheetToObjects(wb2.getWorksheet('Upvotes')).rows;

    const c1After = mc2.find((r) => r.grievance_id === c1.token);
    const c1MetaAfter = cm2.find((r) => r.grievance_id === c1.token);
    const c1Assign = as2.find((r) => r.grievance_id === c1.token);
    const c1Hist = sh2.filter((r) => r.grievance_id === c1.token);
    const c1Fb = fb2.find((r) => r.grievance_id === c1.id || r.complaint_id === c1.id);
    const c1Up = up2.filter((r) => r.complaint_id === c1.id);

    assert(
      '3. Status change & resolution & feedback appear in next download',
      asgn.status === 200 && deptPut.status === 200 && stPut.status === 200 && resPost.status === 200 && fbPost.status === 201 &&
        c1After?.status === 'Closed' &&
        c1MetaAfter?.raw_status === 'CLOSED' &&
        String(c1After?.resolution_text || '').includes(RUN_TAG) &&
        String(c1After?.citizen_feedback || '').includes(`5/5 - Great fix ${RUN_TAG}`) &&
        c1Hist.some((h) => h.to_status === 'CLOSED') &&
        Boolean(c1Fb),
      'Closed + resolution + 5/5 feedback + status history',
      `statuses=${asgn.status}/${deptPut.status}/${stPut.status}/${resPost.status}/${fbPost.status}, excelStatus=${c1After?.status}, raw=${c1MetaAfter?.raw_status}, histCount=${c1Hist.length}, fb=${Boolean(c1Fb)}`
    );

    assert(
      '4. Assignment & department change & upvote appear in next download',
      Boolean(c1Assign) &&
        c1MetaAfter?.department_code === 'PWD' &&
        c1After?.department_id === null && // PWD is ambiguous -> blank!
        c1Up.length === 1 &&
        c1MetaAfter?.upvote_count === 1,
      'assignment row present, dept changed to PWD (D col blanked), upvote=1',
      `assign=${Boolean(c1Assign)}, deptCode=${c1MetaAfter?.department_code}, excelDeptId=${JSON.stringify(c1After?.department_id)}, upvotes=${c1Up.length}`
    );

    // Save clean sample workbook for user review
    fs.mkdirSync(path.dirname(SAMPLE_OUT), { recursive: true });
    fs.writeFileSync(SAMPLE_OUT, exp2.buf);

    // TEST 6: Repeated downloads create no duplicate DB rows or workbook rows
    const dbCountBeforeRepeat = await prisma.complaint.count();
    const exp3 = await downloadExport(BASE, adminCookie);
    const dbCountAfterRepeat = await prisma.complaint.count();
    const wb3 = new ExcelJS.Workbook();
    await wb3.xlsx.load(exp3.buf);
    const mc3 = sheetToObjects(wb3.getWorksheet('Master_Complaints')).rows;
    const uniqueTokens = new Set(mc3.map((r) => r.grievance_id));
    assert(
      '6. Repeated downloads create no duplicate DB rows or workbook rows',
      dbCountBeforeRepeat === dbCountAfterRepeat && mc3.length === uniqueTokens.size && mc3.length === mc2.length,
      `DB unchanged, unique tokens == row count (${mc2.length})`,
      `db=${dbCountBeforeRepeat}->${dbCountAfterRepeat}, rows=${mc3.length}, unique=${uniqueTokens.size}`
    );

    // TEST 7: Re-import exported snapshot MUST NOT create or overwrite records (also test renamed grievance_id!)
    const reimpForm = new FormData();
    reimpForm.append('file', new Blob([exp2.buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'snapshot.xlsx');
    const rePrev = await fetch(`${BASE}/api/admin/excel/preview`, { method: 'POST', headers: { Cookie: adminCookie }, body: reimpForm });
    const rePrevBody = await rePrev.json();
    const reImpForm2 = new FormData();
    reImpForm2.append('file', new Blob([exp2.buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'snapshot.xlsx');
    const reImp = await fetch(`${BASE}/api/admin/excel/import`, { method: 'POST', headers: { Cookie: adminCookie }, body: reImpForm2 });
    const reImpBody = await reImp.json();
    const dbAfterReimp = await prisma.complaint.count();

    // Also rename grievance_id on first exported row to test NEON_LIVE_EXPORT guard alone
    const wbRenamed = new ExcelJS.Workbook();
    await wbRenamed.xlsx.load(exp2.buf);
    const wsRen = wbRenamed.getWorksheet('Master_Complaints');
    wsRen.getRow(2).getCell(1).value = `RENAMED-${RUN_TAG}-01`;
    const renBuf = Buffer.from(await wbRenamed.xlsx.writeBuffer());
    const renForm = new FormData();
    renForm.append('file', new Blob([renBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'renamed-export.xlsx');
    const renPrev = await fetch(`${BASE}/api/admin/excel/preview`, { method: 'POST', headers: { Cookie: adminCookie }, body: renForm });
    const renPrevBody = await renPrev.json();
    const renRow2 = (renPrevBody?.rows || []).find((r) => r.rowNumber === 2);

    assert(
      '7a. Re-importing exported snapshot rejected (0 created/overwritten, renamed ID also blocked)',
      rePrev.status === 200 &&
        rePrevBody?.summary?.valid_count === 0 &&
        reImpBody?.imported_count === 0 &&
        dbAfterReimp === dbCountAfterRepeat &&
        (renRow2?.errors || []).some((e) => e.includes('NEON_LIVE_EXPORT')),
      'valid=0, imported=0, renamed row blocked by NEON_LIVE_EXPORT guard',
      `rePrevValid=${rePrevBody?.summary?.valid_count}, reImp=${reImpBody?.imported_count}, db=${dbCountAfterRepeat}->${dbAfterReimp}, renErr=${JSON.stringify(renRow2?.errors || [])}`
    );

    // 7b. Existing normal blank template + valid import flow still works
    const tplRes = await fetch(`${BASE}/api/admin/excel/template`, { headers: { Cookie: adminCookie } });
    const tplBuf = Buffer.from(await tplRes.arrayBuffer());
    const wbValid = new ExcelJS.Workbook();
    await wbValid.xlsx.load(tplBuf);
    const wsValid = wbValid.getWorksheet('Master_Complaints');
    const cat6 = await prisma.grievanceCategoryMaster.findUnique({ where: { category_id: 'C006' } });
    const dir3 = await prisma.departmentDirectory.findUnique({ where: { department_id: 'D003' } });
    const validRow = {
      grievance_id: `IMP-${RUN_TAG}-01`,
      submission_date: '28-12-2026',
      complaint_text: `Fake QA normal import after export feature (${RUN_TAG}).`,
      category_id: 'C006',
      category: cat6.category,
      subcategory: cat6.subcategory,
      department_id: 'D003',
      department_name: dir3.department_name,
      broad_location_taluka: 'Nanded',
      broad_location_locality: 'QA Normal Import Locality',
      status: 'Submitted',
      priority: 'MEDIUM',
      sla_days: 2,
      sensitive: 'FALSE',
      identity_hiding: 'FALSE',
      ai_auto_closed: 'FALSE',
      resolution_actor: 'NOT_RESOLVED',
      data_origin: 'MANUAL',
    };
    const hdrs = [];
    for (let i = 1; i <= 33; i++) hdrs.push(String(wsValid.getRow(1).getCell(i).value));
    hdrs.forEach((h, i) => {
      if (validRow[h] !== undefined) wsValid.getRow(2).getCell(i + 1).value = validRow[h];
    });
    const validBuf = Buffer.from(await wbValid.xlsx.writeBuffer());
    const valForm = new FormData();
    valForm.append('file', new Blob([validBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'valid.xlsx');
    const valImp = await fetch(`${BASE}/api/admin/excel/import`, { method: 'POST', headers: { Cookie: adminCookie }, body: valForm });
    const valImpBody = await valImp.json();
    assert(
      '7b. Normal Excel import still works',
      valImp.status === 201 && valImpBody?.imported_count === 1,
      'HTTP 201, imported=1',
      `status=${valImp.status}, imported=${valImpBody?.imported_count}`
    );

    // Check AuditLog entries written (1 per successful admin export)
    const auditCountAfter = await prisma.auditLog.count({ where: { action: 'EXCEL_LIVE_EXPORT' } });
    assert(
      'AuditLog: one EXCEL_LIVE_EXPORT row written per download',
      auditCountAfter - auditCountBefore === 3,
      '+3 audit entries (exp1, exp2, exp3)',
      `delta=${auditCountAfter - auditCountBefore}`
    );

    // Large batched data test: insert 1,050 fake rows (3 cursor batches of 500), export, assert 0 duplicates & 0 missing, then delete them
    const countPreBulk = await prisma.complaint.count();
    const baseMs = Date.now() - 86400000;
    const bulkData = Array.from({ length: 1050 }, (_, i) => ({
      complaint_id: `${createdBulkPrefix}${String(i + 1).padStart(4, '0')}`,
      citizen_id: cit1User.id,
      original_text: `Synthetic bulk QA row ${i + 1} (${RUN_TAG})`,
      language: 'en',
      category: 'Garbage not collected',
      description: `Synthetic bulk QA row ${i + 1}`,
      location: 'Bulk Test Ward, Nanded',
      urgency: 'LOW',
      priority: 'LOW',
      status: 'REGISTERED',
      department_id: swmDept.id,
      sensitive_flag: false,
      identity_protection_flag: false,
      sla_deadline: new Date(baseMs + 2 * 86400000),
      created_at: new Date(baseMs + i * 1000),
    }));
    await prisma.complaint.createMany({ data: bulkData });
    const tBulk0 = Date.now();
    const expBulk = await downloadExport(BASE, adminCookie);
    const bulkMs = Date.now() - tBulk0;
    const wbBulk = new ExcelJS.Workbook();
    await wbBulk.xlsx.load(expBulk.buf);
    const mcBulk = sheetToObjects(wbBulk.getWorksheet('Master_Complaints')).rows;
    const bulkTokens = new Set(mcBulk.map((r) => r.grievance_id).filter((t) => String(t).startsWith(createdBulkPrefix)));
    const allUniqueBulk = new Set(mcBulk.map((r) => r.grievance_id));

    await prisma.complaint.deleteMany({ where: { complaint_id: { startsWith: createdBulkPrefix } } });
    bulkCleaned = true;

    assert(
      'Large data: 1,050+ rows exported cleanly across 3 cursor batches (0 duplicates, 0 missing)',
      expBulk.res.status === 200 &&
        mcBulk.length === countPreBulk + 1050 &&
        bulkTokens.size === 1050 &&
        allUniqueBulk.size === mcBulk.length,
      `rows=${countPreBulk + 1050}, bulkUnique=1050, allUnique=true`,
      `status=${expBulk.res.status}, rows=${mcBulk.length}, bulkUnique=${bulkTokens.size}, bytes=${expBulk.buf.length}, ms=${bulkMs}`
    );

    // Non-Neon guard check (spawn brief server with non-Neon local Postgres URL)
    await stopServer(srv.child);
    srv = null;
    nonNeonSrv = startServer(NON_NEON_PORT, {
      ...envOverrides,
      PORT: String(NON_NEON_PORT),
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/local_fake_db',
      DIRECT_URL: 'postgresql://user:pass@localhost:5432/local_fake_db',
      APP_BASE_URL: NON_NEON_BASE,
      NEXT_PUBLIC_APP_URL: NON_NEON_BASE,
    });
    await waitForServer(NON_NEON_BASE);
    const nnExp = await downloadExport(NON_NEON_BASE, adminCookie);
    assert(
      'Neon-only guard: non-Neon host rejected with HTTP 503 (no URL leaked)',
      nnExp.res.status === 503 && !nnExp.text.includes('localhost:5432') && !nnExp.text.includes('pass'),
      'HTTP 503 without leaking URL/credentials',
      `status=${nnExp.res.status}, body=${nnExp.text}`
    );

    // Original template SHA-256 unchanged
    const templateHashAfter = sha256File(templatePath);
    assert(
      'Original JanSahayak_AI_Master_Template.xlsx untouched (SHA-256 unchanged)',
      templateHashBefore === templateHashAfter,
      templateHashBefore,
      templateHashAfter
    );

    // Clean up temporary bulk check already done; check zero real SMTP
    const realSmtp = await prisma.emailNotificationLog.count({
      where: { created_at: { gte: new Date(Date.now() - 20 * 60 * 1000) }, status: 'SENT', provider: 'smtp' },
    });
    assert('Safety: zero real SMTP emails sent', realSmtp === 0, '0', String(realSmtp));

    console.log(`\nSUMMARY: ${passed} Passed, ${failed} Failed`);
    console.log(`SAMPLE_EXPORT_PATH: ${SAMPLE_OUT}`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    if (!bulkCleaned) {
      await prisma.complaint.deleteMany({ where: { complaint_id: { startsWith: createdBulkPrefix } } }).catch(() => {});
    }
    if (srv) await stopServer(srv.child);
    if (nonNeonSrv) await stopServer(nonNeonSrv.child);
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('TEST_ERROR:', err);
  process.exit(1);
});
