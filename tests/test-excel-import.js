// Isolated test suite for Phase 5: Excel template download, hardened ZIP/XML security checks,
// validation rules, Devanagari language ambiguity detection, full-DB duplicate detection,
// sensitive Closed hold, Option A system account, zero emails/AI, and ADMIN-only RBAC.
// Uses isolated temp SQLite DB only — NEVER touches prisma/dev.db, data/gov-store.json, or Neon.

const assertModule = require('assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawn } = require('child_process');
const ExcelJS = require('exceljs-hardened');
const { createIsolatedTestDb, compileLibToTemp, httpRequest, ROOT_DIR } = require('./test-db-helper');

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    passed++;
    console.log(`  ✅ PASS: ${msg}`);
  } else {
    failed++;
    console.error(`  ❌ FAIL: ${msg}`);
  }
}

function buildMinimalZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const rawBuf = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const compBuf = e.store ? rawBuf : zlib.deflateRawSync(rawBuf);
    const method = e.store ? 0 : 8;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(0, 14);
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(rawBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    locals.push(lfh, nameBuf, compBuf);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt32LE(0, 16);
    cdh.writeUInt32LE(compBuf.length, 20);
    cdh.writeUInt32LE(rawBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);
    centrals.push(cdh, nameBuf);

    offset += lfh.length + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, cdBuf, eocd]);
}

async function buildWorkbookBuffer(headers, dataRows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Master_Complaints');
  ws.addRow(headers);
  for (const r of dataRows) {
    ws.addRow(r);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function makeRowObj(headers, overrides) {
  const row = headers.map(() => '');
  const set = (key, val) => {
    const idx = headers.indexOf(key);
    if (idx >= 0) row[idx] = val;
  };
  set('grievance_id', 'XLS-TEST-001');
  set('submission_date', '10-12-2026');
  set('complaint_text', 'Large pothole outside Shivaji Nagar bus stop needs patching.');
  set('category_id', 'C001');
  set('category', 'Roads and Infrastructure');
  set('subcategory', 'Potholes / damaged roads');
  set('department_id', 'D001');
  set('department_name', 'Public Works Department');
  set('broad_location_taluka', 'Nanded');
  set('broad_location_locality', 'Shivaji Nagar Ward 1');
  set('status', 'Submitted');
  set('priority', 'HIGH');
  set('default_priority', 'HIGH');
  set('sla_days', 5);
  set('sensitive', 'FALSE');
  set('identity_hiding', 'FALSE');
  set('auto_resolution_allowed', 'FALSE');
  set('resolution_actor', 'NOT_RESOLVED');
  set('ai_auto_closed', 'FALSE');
  set('data_origin', 'EXCEL_IMPORT');
  for (const [k, v] of Object.entries(overrides || {})) set(k, v);
  return row;
}

async function runHttpMultipart(urlStr, cookieHeader, fileBuffer, fileName, overrides) {
  const form = new FormData();
  form.append(
    'file',
    new Blob([fileBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    fileName
  );
  if (overrides !== undefined) {
    form.append('language_overrides', JSON.stringify(overrides));
  }
  const res = await fetch(urlStr, {
    method: 'POST',
    headers: cookieHeader ? { Cookie: cookieHeader } : {},
    body: form,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, json };
}

async function main() {
  const dbCtx = createIsolatedTestDb('jansahayak-excel-t5-');
  const libCtx = compileLibToTemp('jansahayak-excel-lib-');
  let child = null;

  try {
    const outDir = libCtx.outDir;
    const { prisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { EXCEL_HEADERS, detectComplaintLanguage, EXCEL_IMPORT_SYSTEM_EMAIL } = require(
      path.join(outDir, 'src/lib/excel/schema.js')
    );
    const { validateXlsxUploadBuffer } = require(path.join(outDir, 'src/lib/excel/security.js'));
    const { generateBlankMasterTemplateBuffer } = require(path.join(outDir, 'src/lib/excel/template.js'));
    const { previewExcelImport, commitExcelImport } = require(path.join(outDir, 'src/lib/excel/importer.js'));
    const { signSessionToken, SESSION_COOKIE_NAME } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const TEST_SESSION_SECRET = 'excel-test-session-secret-0123456789abcdef';
    process.env.SESSION_SECRET = TEST_SESSION_SECRET;

    // 1. Blank template verification (33 headers, 0 data rows, L2:L5000 status dropdown, compact size)
    const tplBuf = await generateBlankMasterTemplateBuffer();
    assert(tplBuf.length > 5000 && tplBuf.length < 50000, `Template size is compact (${tplBuf.length} bytes)`);
    validateXlsxUploadBuffer(tplBuf);
    assert(true, 'Generated template passes own pre-parse security check');

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(tplBuf);
    assert(wb.worksheets.length === 2, 'Template has exactly 2 worksheets');
    assert(
      wb.worksheets[0].name === 'Master_Complaints' && wb.worksheets[1].name === 'Data_Types',
      'Sheet names match Master_Complaints and Data_Types'
    );
    const s1 = wb.worksheets[0];
    assert(s1.rowCount === 1, 'Master_Complaints has 0 data rows (header row only)');
    const headersRead = Array.from({ length: 33 }, (_, i) => s1.getRow(1).getCell(i + 1).value);
    assert(
      headersRead.length === 33 && headersRead.every((h, idx) => h === EXCEL_HEADERS[idx]),
      'All 33 headers A1:AG1 match canonical template verbatim'
    );
    assert(s1.views?.[0]?.state === 'frozen' && s1.views?.[0]?.ySplit === 1, 'Master_Complaints row 1 is frozen');
    assert(s1.autoFilter === 'A1:AG1', 'Master_Complaints has autoFilter A1:AG1');

    // Inspect raw sheet1.xml for compact L2:L5000 dropdown
    const rawEntries = validateXlsxUploadBuffer(tplBuf).entries;
    assert(rawEntries.some((e) => e.name === 'xl/worksheets/sheet1.xml'), 'sheet1.xml exists in template archive');
    const sheet1Dv = s1.getCell('L2').dataValidation;
    const sheet1DvEnd = s1.getCell('L5000').dataValidation;
    assert(
      sheet1Dv?.type === 'list' &&
        String(sheet1Dv?.formulae?.[0] || '').includes('Submitted,In Progress,Resolved,Closed') &&
        sheet1DvEnd?.type === 'list',
      'Status dropdown enforced on L2:L5000 with Submitted,In Progress,Resolved,Closed'
    );

    // 2. Hardened pre-parse security tests
    const rejects = (buf, label, matchRe) => {
      let threw = false;
      let msg = '';
      try {
        validateXlsxUploadBuffer(buf);
      } catch (e) {
        threw = true;
        msg = String(e.message || '');
      }
      assert(threw && matchRe.test(msg), `${label} rejected (${msg.slice(0, 70)})`);
    };

    rejects(Buffer.from('not a zip file at all 1234567890'), 'Non-ZIP fake .xlsx', /signature/i);
    rejects(
      buildMinimalZip([
        { name: '[Content_Types].xml', data: '<Types/>' },
        { name: 'xl/workbook.xml', data: '<!DOCTYPE x [<!ENTITY lol "boom">]><workbook/>' },
      ]),
      'XXE <!DOCTYPE>/<!ENTITY> payload',
      /DTD|ENTITY/i
    );
    rejects(
      buildMinimalZip([
        { name: '[Content_Types].xml', data: '<Types/>' },
        { name: 'xl/workbook.xml', data: '<workbook/>' },
        { name: 'xl/worksheets/sheet1.xml', data: '<worksheet><cols><col min="1" max="1000000"/></cols></worksheet>' },
      ]),
      'Unbounded <col max="1000000"> (CVE-2026-128338)',
      /unbounded column/i
    );
    rejects(
      buildMinimalZip([
        { name: '[Content_Types].xml', data: '<Types/>' },
        { name: 'xl/workbook.xml', data: '<workbook/>' },
        { name: 'xl/worksheets/sheet1.xml', data: '<worksheet><sheetData><row r="1"><c r="A1"><f>1+1</f></c></row></sheetData></worksheet>' },
      ]),
      'Formula <f> injection payload',
      /formulas/i
    );
    rejects(
      buildMinimalZip([
        { name: '[Content_Types].xml', data: '<Types/>' },
        { name: 'xl/workbook.xml', data: '<workbook/>' },
        { name: 'xl/vbaProject.bin', data: 'macro' },
      ]),
      'Embedded VBA macro binary',
      /disallowed embedded/i
    );
    rejects(
      buildMinimalZip([
        { name: '[Content_Types].xml', data: '<Types/>' },
        { name: 'xl/workbook.xml', data: '<workbook/>' },
        { name: 'xl/worksheets/sheet1.xml', data: '<worksheet>' + 'A'.repeat(250000) + '</worksheet>' },
      ]),
      'High compression ratio zip-bomb payload',
      /zip bomb|compression ratio/i
    );

    // 3. Language detection unit tests
    assert(detectComplaintLanguage('Broken streetlight on Main Road').language === 'en', 'English detected cleanly');
    assert(
      detectComplaintLanguage('माझ्या प्रभागात पाणीपुरवठा बंद आहे आणि रस्त्यावर खड्डे आहेत').language === 'mr',
      'Marathi detected cleanly'
    );
    assert(
      detectComplaintLanguage('मेरी गली में पानी नहीं आ रहा है और नाली बंद है').language === 'hi',
      'Hindi detected cleanly'
    );
    const amb = detectComplaintLanguage('कचरा समस्या बाजार');
    assert(amb.ambiguous === true && amb.language === null, 'Ambiguous Devanagari flagged without guessing');

    // 4. Seed one existing non-imported complaint for full-DB duplicate content testing
    const deptPwd = await prisma.department.findFirst({ where: { code: 'PWD' } });
    const citizen = await prisma.user.findFirst({ where: { role: 'CITIZEN' } });
    const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
    const existingCountBefore = await prisma.complaint.count();
    const emailCountBefore = await prisma.emailNotificationLog.count();
    const masterRowBefore = await prisma.grievanceCategoryMaster.findFirst({ where: { category_id: 'C001' } });

    const existCreated = new Date(Date.UTC(2026, 11, 10)); // 10-12-2026
    await prisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-EXISTING-DUP-1',
        citizen_id: citizen.id,
        original_text: 'Drain pipe burst near Station Road market gate',
        language: 'en',
        category: 'road',
        description: 'Drain pipe burst near Station Road market gate',
        location: 'Station Road, Nanded',
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'REGISTERED',
        department_id: deptPwd.id,
        sla_deadline: new Date(existCreated.getTime() + 48 * 3600 * 1000),
        created_at: existCreated,
      },
    });

    // Build test workbook covering every rule
    const rows = [
      // R2: Valid English row (reference mismatch warns, does NOT overwrite master)
      makeRowObj(EXCEL_HEADERS, {
        grievance_id: 'XLS-OK-EN-1',
        category: 'Wrong Ref Category Label',
        data_origin: 'SYNTHETIC_DEMO',
      }),
      // R3: Valid sensitive Closed row -> held at HUMAN_REVIEW_REQUIRED + HumanReview + ResolutionReport
      makeRowObj(EXCEL_HEADERS, {
        grievance_id: 'XLS-SENS-CLOSED-1',
        complaint_text: 'Bribery allegation reported at Ward 2 permit counter',
        category_id: 'C017',
        category: 'Vigilance',
        subcategory: 'Confidential',
        department_id: 'D017',
        status: 'Closed',
        sensitive: 'TRUE',
        identity_hiding: 'TRUE',
        resolution_date: '12-12-2026',
        resolution_text: 'Internal inquiry summary submitted.',
        resolution_actor: 'HUMAN_OFFICER',
      }),
      // R4: Ambiguous Devanagari row -> NEEDS_LANGUAGE unless overridden
      makeRowObj(EXCEL_HEADERS, {
        grievance_id: 'XLS-AMB-DEV-1',
        complaint_text: 'कचरा समस्या बाजार',
        broad_location_locality: 'Sarafa Market',
        department_id: 'D003',
        category_id: 'C006',
        category: 'Sanitation',
      }),
      // R5: Blank grievance_id -> REJECTED
      makeRowObj(EXCEL_HEADERS, { grievance_id: '' }),
      // R6: ai_auto_closed = TRUE -> REJECTED
      makeRowObj(EXCEL_HEADERS, {
        grievance_id: 'XLS-BAD-AI-1',
        ai_auto_closed: 'TRUE',
        complaint_text: 'Unique garbage issue near Old Bridge',
      }),
      // R7: Resolved missing resolution_date & resolution_text -> REJECTED
      makeRowObj(EXCEL_HEADERS, {
        grievance_id: 'XLS-BAD-RES-1',
        status: 'Resolved',
        complaint_text: 'Unique water issue near Anand Nagar',
        resolution_date: '',
        resolution_text: '',
      }),
      // R8: Intra-file duplicate grievance_id matching R2 -> REJECTED
      makeRowObj(EXCEL_HEADERS, {
        grievance_id: 'XLS-OK-EN-1',
        complaint_text: 'Different text same ID',
      }),
      // R9: Duplicate content under DIFFERENT grievance_id matching existing NON-IMPORTED DB complaint -> REJECTED
      makeRowObj(EXCEL_HEADERS, {
        grievance_id: 'XLS-DUP-DB-CONTENT-1',
        submission_date: '10-12-2026',
        complaint_text: 'Drain pipe burst near Station Road market gate!',
        broad_location_locality: 'Station Road',
        broad_location_taluka: 'Nanded',
        category: 'Roads and Infrastructure',
      }),
    ];
    const testXlsxBuf = await buildWorkbookBuffer(EXCEL_HEADERS, rows);

    // 5. Preview (zero writes!)
    const prev = await previewExcelImport(testXlsxBuf, {});
    assert(prev.summary.total_rows_read === 8, `Preview read 8 data rows (${prev.summary.total_rows_read})`);
    assert(prev.summary.valid_count === 2, `Preview found 2 valid rows (${prev.summary.valid_count})`);
    assert(prev.summary.held_for_review_count === 1, 'Sensitive Closed row flagged held_for_review');
    assert(prev.summary.needs_language_count === 1, 'Ambiguous Devanagari row flagged NEEDS_LANGUAGE');
    assert(prev.summary.rejected_count === 5, `Preview rejected 5 invalid/duplicate rows (${prev.summary.rejected_count})`);
    assert(prev.summary.warning_count >= 2, 'Reference mismatch & data_origin override produced warnings');
    assert(
      prev.rows.find((r) => r.grievance_id === 'XLS-DUP-DB-CONTENT-1')?.errors.some((e) => e.includes('MH-MC-EXISTING-DUP-1')),
      'Full-DB non-imported duplicate complaint detected under different ID'
    );
    assert(
      (await prisma.complaint.count()) === existingCountBefore + 1,
      'Preview performed zero writes to Complaint table'
    );

    // 6. Commit WITHOUT language override -> ambiguous row skipped, 2 valid rows imported!
    const imp1 = await commitExcelImport(
      testXlsxBuf,
      { id: admin.id, name: admin.name, email: admin.email, role: 'ADMIN' },
      {}
    );
    assert(imp1.imported_count === 2, `Commit imported 2 valid rows (${imp1.imported_count})`);
    assert(imp1.skipped_ambiguous_count === 1, 'Ambiguous Devanagari row NOT silently guessed on commit');
    assert(imp1.emails_sent === 0 && imp1.ai_calls_made === 0, 'Zero emails and zero AI calls reported');

    // Verify DB records
    const cOk = await prisma.complaint.findUnique({ where: { complaint_id: 'XLS-OK-EN-1' } });
    const cSens = await prisma.complaint.findUnique({
      where: { complaint_id: 'XLS-SENS-CLOSED-1' },
      include: { human_reviews: true, resolution_reports: true },
    });
    const sysUser = await prisma.user.findUnique({ where: { email: EXCEL_IMPORT_SYSTEM_EMAIL } });
    assert(Boolean(sysUser) && sysUser.password_hash === null && sysUser.role === 'CITIZEN', 'System citizen account created cleanly (no password)');
    assert(cOk?.citizen_id === sysUser?.id, 'Imported complaint linked to system citizen account');
    assert(cOk?.ai_extracted_json?.includes('"data_origin":"EXCEL_IMPORT"'), 'data_origin forced to EXCEL_IMPORT');
    assert(cOk?.language === 'en', 'English row saved with language=en');
    assert(cSens?.status === 'HUMAN_REVIEW_REQUIRED', 'Sensitive Closed row held at HUMAN_REVIEW_REQUIRED');
    assert(cSens?.human_reviews.length === 1 && cSens.human_reviews[0].status === 'PENDING', 'Pending HumanReview created for held sensitive Closed row');
    assert(cSens?.resolution_reports.length === 1 && cSens.resolution_reports[0].actions_taken.includes('Internal inquiry'), 'ResolutionReport preserved for held sensitive Closed row');
    assert(
      (await prisma.emailNotificationLog.count()) === emailCountBefore,
      'Zero EmailNotificationLog rows created during Excel import'
    );
    const masterRowAfter = await prisma.grievanceCategoryMaster.findFirst({ where: { category_id: 'C001' } });
    assert(masterRowAfter?.category === masterRowBefore?.category, 'Master category table was NEVER overwritten');

    // 7. Re-submit with admin override for ambiguous row -> only R4 imports (R2/R3 now rejected as DB dupes!)
    const imp2 = await commitExcelImport(
      testXlsxBuf,
      { id: admin.id, name: admin.name, email: admin.email, role: 'ADMIN' },
      { '4': 'mr' }
    );
    assert(imp2.imported_count === 1 && imp2.imported_ids[0] === 'XLS-AMB-DEV-1', 'Re-import with admin override imports only the ambiguous row');
    const cAmb = await prisma.complaint.findUnique({ where: { complaint_id: 'XLS-AMB-DEV-1' } });
    assert(cAmb?.language === 'mr', 'Admin language override (mr) persisted accurately');

    // AuditLog hygiene check (no raw complaint text leaked!)
    const audits = await prisma.auditLog.findMany({ where: { action: 'EXCEL_IMPORT' } });
    assert(
      audits.length === 2 && audits.every((a) => !String(a.new_values || '').includes('Shivaji Nagar')),
      'AuditLog recorded EXCEL_IMPORT counts without leaking complaint text'
    );

    // 8. HTTP RBAC checks against isolated Next.js server (401 anon, 403 non-admin, 200/201 ADMIN)
    const testPort = '3194';
    const nextBin = path.join(ROOT_DIR, 'node_modules/next/dist/bin/next');
    const hasBuild = fs.existsSync(path.join(ROOT_DIR, '.next', 'BUILD_ID'));
    if (!hasBuild) {
      assert(false, 'Production .next build exists for HTTP RBAC checks');
    } else {
      child = spawn(process.execPath, [nextBin, 'start', '-p', testPort], {
        cwd: ROOT_DIR,
        env: {
          ...process.env,
          DATABASE_URL: dbCtx.dbUrl,
          DIRECT_URL: '',
          EMAIL_MODE: 'simulated',
          DISABLE_SLA_SCHEDULER: 'true',
          SESSION_SECRET: TEST_SESSION_SECRET,
          NODE_ENV: 'production',
        },
        stdio: 'ignore',
      });

      const baseUrl = `http://127.0.0.1:${testPort}`;
      for (let i = 0; i < 40; i++) {
        try {
          const r = await httpRequest(`${baseUrl}/api/admin/excel/template`);
          if (r.statusCode === 401) break;
        } catch {}
        await new Promise((res) => setTimeout(res, 250));
      }

      const mkCookie = (role, id = 'u-test') =>
        `${SESSION_COOKIE_NAME}=${signSessionToken({ id, name: role, email: `${role.toLowerCase()}@jansahayak.invalid`, role })}`;

      const anonTpl = await httpRequest(`${baseUrl}/api/admin/excel/template`);
      assert(anonTpl.statusCode === 401, 'GET /api/admin/excel/template returns 401 anonymous');

      const audTpl = await httpRequest(`${baseUrl}/api/admin/excel/template`, {
        headers: { Cookie: mkCookie('AUDITOR') },
      });
      assert(audTpl.statusCode === 403, 'GET /api/admin/excel/template returns 403 for AUDITOR');

      const srTpl = await httpRequest(`${baseUrl}/api/admin/excel/template`, {
        headers: { Cookie: mkCookie('SENIOR_OFFICER') },
      });
      assert(srTpl.statusCode === 403, 'GET /api/admin/excel/template returns 403 for SENIOR_OFFICER');

      const admTpl = await httpRequest(`${baseUrl}/api/admin/excel/template`, {
        headers: { Cookie: mkCookie('ADMIN', admin.id) },
      });
      assert(
        admTpl.statusCode === 200 &&
          String(admTpl.headers['content-type'] || '').includes('spreadsheetml.sheet'),
        'GET /api/admin/excel/template returns 200 xlsx for ADMIN'
      );

      const citPrev = await runHttpMultipart(`${baseUrl}/api/admin/excel/preview`, mkCookie('CITIZEN'), tplBuf, 't.xlsx');
      assert(citPrev.status === 403, 'POST /api/admin/excel/preview returns 403 for CITIZEN');

      const audImp = await runHttpMultipart(`${baseUrl}/api/admin/excel/import`, mkCookie('AUDITOR'), tplBuf, 't.xlsx');
      assert(audImp.status === 403, 'POST /api/admin/excel/import returns 403 for AUDITOR');

      const admPrev = await runHttpMultipart(`${baseUrl}/api/admin/excel/preview`, mkCookie('ADMIN', admin.id), tplBuf, 't.xlsx');
      assert(admPrev.status === 200 && admPrev.json?.summary?.total_rows_read === 0, 'POST /api/admin/excel/preview returns 200 for blank template (ADMIN)');
    }

    console.log(`\n📊 Phase 5 Excel Suite Results: ${passed} Passed, ${failed} Failed`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    if (child) {
      try {
        child.kill();
      } catch {}
    }
    libCtx.cleanup();
    dbCtx.cleanup();
  }
}

main().catch((err) => {
  console.error('TEST_EXCEL_ERROR:', err);
  process.exit(1);
});
