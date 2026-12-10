// T6 Verification Suite: Citizen Confirm or Dispute, Ownership & State Machine Guards
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t6-db-');
const GOV_STORE_PATH = path.join(ROOT_DIR, 'data', 'gov-store.json');
const ORIGINAL_GOV_STORE = fs.existsSync(GOV_STORE_PATH) ? fs.readFileSync(GOV_STORE_PATH, 'utf8') : null;

async function run() {
  console.log('🔄 Starting T6 Citizen Confirm / Dispute Verification Suite (Isolated Temp DB)...\n');
  let passed = 0;
  let failed = 0;
  let libCtx = null;
  let serverChild = null;

  function assert(cond, msg) {
    if (cond) {
      console.log(`  ✅ PASS: ${msg}`);
      passed++;
    } else {
      console.error(`  ❌ FAIL: ${msg}`);
      failed++;
    }
  }

  try {
    libCtx = compileLibToTemp('jansahayak-t6-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));

    // Prepare owner & non-owner citizen accounts
    const ownerEmail = 't6.owner@jansahayak.gov.in';
    const otherEmail = 't6.other@jansahayak.gov.in';
    const citPass = 'T6CitizenPass#2026';
    const dept = await libPrisma.department.findFirst({ where: { code: 'SWM' } });

    const ownerUser = await libPrisma.user.upsert({
      where: { email: ownerEmail },
      update: { password_hash: hashPassword(citPass), role: 'CITIZEN' },
      create: { name: 'T6 Owner Citizen', email: ownerEmail, role: 'CITIZEN', password_hash: hashPassword(citPass) },
    });
    const otherUser = await libPrisma.user.upsert({
      where: { email: otherEmail },
      update: { password_hash: hashPassword(citPass), role: 'CITIZEN' },
      create: { name: 'T6 Other Citizen', email: otherEmail, role: 'CITIZEN', password_hash: hashPassword(citPass) },
    });

    // Seed test complaints: 1) wrong state REGISTERED, 2) routine CITIZEN_NOTIFIED, 3) sensitive RESOLUTION_REPORTED
    const cReg = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-T6-REG',
        citizen_id: ownerUser.id,
        original_text: 'Drainage cover loose',
        language: 'en',
        category: 'Blocked drainage',
        description: 'Drainage cover loose',
        location: 'Ward 1',
        status: 'REGISTERED',
        department_id: dept.id,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
      },
    });
    const cRoutine = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-T6-RTN',
        citizen_id: ownerUser.id,
        original_text: 'Missed waste pickup in lane 2',
        language: 'en',
        category: 'Garbage not collected',
        description: 'Missed waste pickup',
        location: 'Ward 2',
        status: 'CITIZEN_NOTIFIED',
        department_id: dept.id,
        sla_deadline: new Date(Date.now() + 24 * 3600 * 1000),
      },
    });
    const cSensitive = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-T6-SEN',
        citizen_id: ownerUser.id,
        original_text: 'Sensitive whistleblower complaint resolution check',
        language: 'en',
        category: 'Bribe / Corruption',
        description: 'Sensitive vigilance dispute test',
        location: 'Ward 3',
        status: 'RESOLUTION_REPORTED',
        sensitive_flag: true,
        identity_protection_flag: true,
        department_id: dept.id,
        sla_deadline: new Date(Date.now() + 24 * 3600 * 1000),
      },
    });

    const port = 3092;
    serverChild = spawn(process.execPath, [path.join(ROOT_DIR, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(port)], {
      cwd: ROOT_DIR,
      stdio: 'pipe',
      env: {
        ...process.env,
        DATABASE_URL: dbCtx.dbUrl,
        DEMO_MODE: 'false',
        SESSION_SECRET: 't6_confirm_dispute_strong_secret_key_123456',
        DISABLE_SLA_SCHEDULER: 'true',
      },
    });

    let ready = false;
    for (let i = 0; i < 45; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const ping = await httpRequest(`http://127.0.0.1:${port}/api/auth/me`);
        if (ping.statusCode === 200) {
          ready = true;
          break;
        }
      } catch {}
    }
    assert(ready, `Next.js test server ready on port ${port}`);

    if (ready) {
      const l1 = await httpRequest(`http://127.0.0.1:${port}/api/auth/login`, { method: 'POST' }, { email: ownerEmail, password: citPass });
      const ownerCookie = (l1.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
      const l2 = await httpRequest(`http://127.0.0.1:${port}/api/auth/login`, { method: 'POST' }, { email: otherEmail, password: citPass });
      const otherCookie = (l2.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');

      // 1. Wrong owner blocked -> 403
      const wrongOwnerRes = await httpRequest(
        `http://127.0.0.1:${port}/api/feedback`,
        { method: 'POST', headers: { Cookie: otherCookie } },
        { grievance_id: cRoutine.id, action: 'CONFIRM', rating: 5, comment: 'Hijack attempt' }
      );
      assert(wrongOwnerRes.statusCode === 403, `Other citizen confirm/dispute rejected with 403 (got ${wrongOwnerRes.statusCode})`);

      // 2. Invalid state (REGISTERED) -> 409
      const wrongStateConfirm = await httpRequest(
        `http://127.0.0.1:${port}/api/feedback`,
        { method: 'POST', headers: { Cookie: ownerCookie } },
        { grievance_id: cReg.id, action: 'CONFIRM', rating: 5 }
      );
      assert(wrongStateConfirm.statusCode === 409, `Confirm from REGISTERED returns 409 Conflict (got ${wrongStateConfirm.statusCode})`);

      const wrongStateDispute = await httpRequest(
        `http://127.0.0.1:${port}/api/feedback`,
        { method: 'POST', headers: { Cookie: ownerCookie } },
        { grievance_id: cReg.id, action: 'DISPUTE', reason: 'Not resolved yet' }
      );
      assert(wrongStateDispute.statusCode === 409, `Dispute from REGISTERED returns 409 Conflict (got ${wrongStateDispute.statusCode})`);

      // 3. Dispute without reason -> 400
      const noReasonDispute = await httpRequest(
        `http://127.0.0.1:${port}/api/feedback`,
        { method: 'POST', headers: { Cookie: ownerCookie } },
        { grievance_id: cRoutine.id, action: 'DISPUTE', reason: '' }
      );
      assert(noReasonDispute.statusCode === 400, `Dispute without reason rejected with 400 (got ${noReasonDispute.statusCode})`);

      // 4. Owning citizen confirms routine CITIZEN_NOTIFIED -> CLOSED + history/event/notif/audit
      const confirmRes = await httpRequest(
        `http://127.0.0.1:${port}/api/feedback`,
        { method: 'POST', headers: { Cookie: ownerCookie } },
        { grievance_id: cRoutine.id, action: 'CONFIRM', rating: 5, comment: 'Cleaned properly' }
      );
      assert(confirmRes.statusCode === 201 && confirmRes.json?.status === 'CLOSED', `Confirm transitions routine case to CLOSED (${confirmRes.json?.status})`);

      // Idempotent confirm replay
      const confirmReplay = await httpRequest(
        `http://127.0.0.1:${port}/api/feedback`,
        { method: 'POST', headers: { Cookie: ownerCookie } },
        { grievance_id: cRoutine.id, action: 'CONFIRM', rating: 5, comment: 'Duplicate click' }
      );
      assert(confirmReplay.statusCode === 200 && confirmReplay.json?.idempotent === true, 'Duplicate confirm call is idempotent');

      // 5. Owning citizen disputes CLOSED routine case -> REOPENED + reopen_count=1 + all records written
      const disputeRes = await httpRequest(
        `http://127.0.0.1:${port}/api/feedback`,
        { method: 'POST', headers: { Cookie: ownerCookie } },
        { grievance_id: cRoutine.id, action: 'DISPUTE', reopened: true, reason: 'Garbage re-accumulated next morning' }
      );
      assert(
        disputeRes.statusCode === 201 &&
          disputeRes.json?.status === 'REOPENED' &&
          disputeRes.json?.reopen_count === 1,
        `Dispute moves CLOSED case to REOPENED with reopen_count=1`
      );

      // Idempotent dispute replay
      const disputeReplay = await httpRequest(
        `http://127.0.0.1:${port}/api/feedback`,
        { method: 'POST', headers: { Cookie: ownerCookie } },
        { grievance_id: cRoutine.id, action: 'DISPUTE', reopened: true, reason: 'Accidental double submit' }
      );
      assert(
        disputeReplay.statusCode === 200 && disputeReplay.json?.idempotent === true && disputeReplay.json?.reopen_count === 1,
        'Duplicate dispute call is idempotent and preserves reopen_count=1'
      );

      const [histRows, evRows, notifRows, auditRows] = await Promise.all([
        libPrisma.complaintStatusHistory.findMany({ where: { complaint_id: cRoutine.id }, orderBy: { created_at: 'asc' } }),
        libPrisma.complaintEvent.findMany({ where: { complaint_id: cRoutine.id } }),
        libPrisma.notification.findMany({ where: { complaint_id: cRoutine.id } }),
        libPrisma.auditLog.findMany({ where: { entity_id: cRoutine.id, action: { in: ['CITIZEN_CONFIRM_CLOSE', 'CITIZEN_DISPUTE_REOPEN'] } } }),
      ]);
      assert(histRows.some((h) => h.to_status === 'CLOSED') && histRows.some((h) => h.to_status === 'REOPENED'), 'ComplaintStatusHistory recorded CLOSED and REOPENED transitions');
      assert(evRows.some((e) => e.event_type === 'COMPLAINT_DISPUTED_REOPENED'), 'ComplaintEvent recorded COMPLAINT_DISPUTED_REOPENED');
      assert(notifRows.some((n) => n.title.includes('[SIMULATED]') && n.title.includes('Disputed')), 'Simulated Notification written on dispute');
      assert(auditRows.length === 2, `AuditLog recorded both confirm & dispute actions (${auditRows.length})`);

      // 6. Sensitive case dispute -> REOPENED -> HUMAN_REVIEW_REQUIRED + pending HumanReview task
      const sensDispute = await httpRequest(
        `http://127.0.0.1:${port}/api/feedback`,
        { method: 'POST', headers: { Cookie: ownerCookie } },
        { grievance_id: cSensitive.id, action: 'DISPUTE', reopened: true, reason: 'Threat continues despite report' }
      );
      assert(
        sensDispute.statusCode === 201 &&
          sensDispute.json?.status === 'HUMAN_REVIEW_REQUIRED' &&
          sensDispute.json?.reopen_count === 1,
        `Sensitive dispute reopened to HUMAN_REVIEW_REQUIRED (reopen_count=${sensDispute.json?.reopen_count})`
      );
      const [sensHist, sensHr] = await Promise.all([
        libPrisma.complaintStatusHistory.findMany({ where: { complaint_id: cSensitive.id }, orderBy: { created_at: 'asc' } }),
        libPrisma.humanReview.findFirst({ where: { complaint_id: cSensitive.id, status: 'PENDING' } }),
      ]);
      assert(
        sensHist.some((h) => h.to_status === 'REOPENED') &&
          sensHist.some((h) => h.from_status === 'REOPENED' && h.to_status === 'HUMAN_REVIEW_REQUIRED') &&
          sensHr !== null,
        'Sensitive dispute wrote REOPENED -> HUMAN_REVIEW_REQUIRED status history and pending HumanReview task'
      );
    }

    await libPrisma.$disconnect();
    console.log('\n======================================================');
    console.log(`T6 CONFIRM & DISPUTE TESTS: ${passed} Passed, ${failed} Failed`);
    console.log('======================================================\n');
    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('❌ T6 fatal error:', err);
    process.exitCode = 1;
  } finally {
    if (serverChild) serverChild.kill('SIGTERM');
    if (ORIGINAL_GOV_STORE !== null) fs.writeFileSync(GOV_STORE_PATH, ORIGINAL_GOV_STORE);
    if (libCtx) libCtx.cleanup();
    dbCtx.cleanup();
  }
}

run();
