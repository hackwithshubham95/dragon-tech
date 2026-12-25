// JanSahayak AI - Task 12 Part A3: Human-Review Visibility & Fallback Action Suite
// Tests:
// 1. Fail-once-then-succeed retry in CaseOrchestrator.confirmAndRegister recovers and creates 1 HumanReview row.
// 2. Forcing createHumanReviewTask to fail twice leaves complaint in HUMAN_REVIEW_REQUIRED (0 HumanReview rows)
//    for both a sensitive (C030) and an identity-hiding (C017) complaint.
// 3. Real HTTP GET /api/human-review returns both fallback items for authorized staff roles (ADMIN, SENIOR_OFFICER,
//    DEPARTMENT_SUPERVISOR) with read-only union (0 writes on GET), marked synthetic_review=true / missing_human_review_task=true.
// 4. Existing masking and access-control invariants remain intact: anonymous -> 401, CITIZEN -> 403, public
//    /api/grievances?is_public=true hides sensitive/identity-hiding cases, RAG precedents redact PII.
// 5. Acting on fallback queue entries via POST /api/human-review/[id]/action works cleanly and removes them from PENDING.
// Uses isolated temp SQLite DB + fake SMTP transport only (zero dev.db mutation, zero live email).

const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t12-hr-db-');

function extractCookie(res) {
  const sc = res?.headers?.['set-cookie'];
  if (!sc) return '';
  return (Array.isArray(sc) ? sc : [sc]).map((c) => String(c).split(';')[0]).join('; ');
}

async function run() {
  console.log('🛡️ Starting Task 12 Part A3 Human-Review Visibility Tests...\n');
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
    libCtx = compileLibToTemp('jansahayak-t12-hr-lib-');
    const outDir = libCtx.outDir;

    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { EmailService } = require(path.join(outDir, 'src/lib/services/email-service.js'));
    const { CaseOrchestrator } = require(path.join(outDir, 'src/lib/services/case-orchestrator.js'));
    const { ControlledToolActions } = require(path.join(outDir, 'src/lib/services/tool-actions.js'));

    EmailService.setSmtpTransportOverride(async () => ({ ok: true, messageId: 'mock-t12-hr' }));
    process.env.EMAIL_MODE = 'simulated';

    const pass = 'Task12Hr#2026';
    const citUser = await libPrisma.user.upsert({
      where: { email: 'cit.t12hr@nagarpalika-test.com' },
      update: { role: 'CITIZEN', password_hash: hashPassword(pass), name: 'Citizen T12HR', phone: '9822110099' },
      create: {
        name: 'Citizen T12HR',
        email: 'cit.t12hr@nagarpalika-test.com',
        phone: '9822110099',
        role: 'CITIZEN',
        password_hash: hashPassword(pass),
      },
    });
    const adminUser = await libPrisma.user.upsert({
      where: { email: 'admin.t12hr@nagarpalika-test.com' },
      update: { role: 'ADMIN', password_hash: hashPassword(pass), name: 'Admin T12HR' },
      create: { name: 'Admin T12HR', email: 'admin.t12hr@nagarpalika-test.com', role: 'ADMIN', password_hash: hashPassword(pass) },
    });
    const seniorUser = await libPrisma.user.upsert({
      where: { email: 'senior.t12hr@nagarpalika-test.com' },
      update: { role: 'SENIOR_OFFICER', password_hash: hashPassword(pass), name: 'Senior T12HR' },
      create: { name: 'Senior T12HR', email: 'senior.t12hr@nagarpalika-test.com', role: 'SENIOR_OFFICER', password_hash: hashPassword(pass) },
    });
    const supUser = await libPrisma.user.upsert({
      where: { email: 'sup.t12hr@nagarpalika-test.com' },
      update: { role: 'DEPARTMENT_SUPERVISOR', password_hash: hashPassword(pass), name: 'Supervisor T12HR' },
      create: { name: 'Supervisor T12HR', email: 'sup.t12hr@nagarpalika-test.com', role: 'DEPARTMENT_SUPERVISOR', password_hash: hashPassword(pass) },
    });

    const masters = await libPrisma.grievanceCategoryMaster.findMany();
    const sensitiveCat = masters.find((m) => m.category_id === 'C030') || masters.find((m) => m.sensitive);
    const identityCat = masters.find((m) => m.category_id === 'C017') || masters.find((m) => m.identity_hiding);
    const depts = await libPrisma.department.findMany({ where: { is_active: true } });

    const origCreateHr = ControlledToolActions.createHumanReviewTask;
    const context = { actorId: citUser.id, actorRole: 'CITIZEN', ipAddress: '127.0.0.1' };

    async function registerCase(catRow, seq) {
      const targetDept = depts.find((d) => d.name === catRow.responsible_department) || depts[0];
      const text = `Confidential ${catRow.category} ${catRow.subcategory} protect identity near Ward ${seq} contact cit.t12hr@nagarpalika-test.com 9822110099`;
      return await CaseOrchestrator.confirmAndRegister(
        {
          citizenId: citUser.id,
          originalText: text,
          language: 'en',
          confirmedCategory: catRow.category,
          confirmedSubcategory: catRow.subcategory || null,
          confirmedDescription: text,
          confirmedLocation: `Ward ${seq}, Sector B`,
          confirmedUrgency: 'HIGH',
          confirmedDepartmentId: targetDept.id,
          aiExtractedJson: {
            category: catRow.category,
            subcategory: catRow.subcategory || null,
            urgency: 'HIGH',
            sensitive: true,
            confidence: 0.9,
            provider_mode: 'explicit_mock',
            model_used: 'deterministic-rules-v1',
            is_mock: true,
            summary: `Protected ${catRow.category} report`,
          },
        },
        context
      );
    }

    // 1. Fail-once-then-succeed: retry once recovers cleanly with 1 HumanReview row
    console.log('📋 1. Retry once immediately when createHumanReviewTask fails once');
    let onceCalls = 0;
    try {
      ControlledToolActions.createHumanReviewTask = async (params, ctx) => {
        onceCalls++;
        if (onceCalls === 1) {
          return { success: false, error: 'Transient failure attempt 1', message: 'Transient error' };
        }
        return await origCreateHr.call(ControlledToolActions, params, ctx);
      };
      const recovered = await registerCase(sensitiveCat, 201);
      const hrRows = await libPrisma.humanReview.findMany({ where: { complaint_id: recovered.complaint.id } });
      assert(onceCalls === 2, `createHumanReviewTask called twice (retry once immediately) [calls=${onceCalls}]`);
      assert(hrRows.length === 1, `Immediate retry recovered and persisted 1 HumanReview row [count=${hrRows.length}]`);
    } finally {
      ControlledToolActions.createHumanReviewTask = origCreateHr;
    }

    // 2. Force createHumanReviewTask to fail twice for BOTH sensitive (C030) and identity-hiding (C017)
    console.log('\n📋 2. Fail twice leaves HUMAN_REVIEW_REQUIRED with 0 HumanReview rows');
    let sensComplaint = null;
    let identComplaint = null;
    try {
      let callCount = 0;
      ControlledToolActions.createHumanReviewTask = async () => {
        callCount++;
        throw new Error(`Forced persistent HR failure attempt #${callCount}`);
      };
      const rSens = await registerCase(sensitiveCat, 202);
      const rIdent = await registerCase(identityCat, 203);
      sensComplaint = rSens.complaint;
      identComplaint = rIdent.complaint;

      const hrCountZero = await libPrisma.humanReview.count({
        where: { complaint_id: { in: [sensComplaint.id, identComplaint.id] } },
      });
      assert(callCount === 4, `2 cases * (1 initial + 1 retry) = 4 createHumanReviewTask attempts [got=${callCount}]`);
      assert(hrCountZero === 0, `0 HumanReview rows created for both failed cases [got=${hrCountZero}]`);
      assert(
        sensComplaint.status === 'HUMAN_REVIEW_REQUIRED' &&
          sensComplaint.sensitive_flag === true &&
          identComplaint.status === 'HUMAN_REVIEW_REQUIRED' &&
          identComplaint.identity_protection_flag === true,
        'Both cases saved as HUMAN_REVIEW_REQUIRED with sensitive/identity flags intact'
      );
    } finally {
      ControlledToolActions.createHumanReviewTask = origCreateHr;
    }

    // Clear pre-existing HumanReview rows? No—keep DB realistic and check specifically for sensComplaint.id & identComplaint.id
    await libPrisma.$disconnect();

    // 3. Spawn HTTP server and check visibility, RBAC, masking, zero-writes-on-GET, and actions
    console.log('\n📋 3. HTTP GET /api/human-review & POST /api/human-review/[id]/action');
    const PORT = 3103;
    const baseUrl = `http://127.0.0.1:${PORT}`;
    serverChild = spawn(
      process.execPath,
      [path.join(ROOT_DIR, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(PORT)],
      {
        cwd: ROOT_DIR,
        env: {
          ...process.env,
          PORT: String(PORT),
          DATABASE_URL: dbCtx.dbUrl,
          DEMO_MODE: 'false',
          SESSION_SECRET: 'task12-hr-visibility-secret-key',
          EMAIL_MODE: 'simulated',
        },
        stdio: 'ignore',
      }
    );

    let ready = false;
    for (let i = 0; i < 60; i++) {
      try {
        const res = await httpRequest(`${baseUrl}/api/departments`);
        if (res && res.statusCode === 200) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }
    assert(ready, `Isolated Next.js server ready on port ${PORT}`);

    const rAnon = await httpRequest(`${baseUrl}/api/human-review`);
    assert(rAnon.statusCode === 401, `Anonymous GET /api/human-review rejected with 401 [got=${rAnon.statusCode}]`);

    const citLogin = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: citUser.email, password: pass });
    const citCookie = extractCookie(citLogin);
    const rCit = await httpRequest(`${baseUrl}/api/human-review`, { method: 'GET', headers: { Cookie: citCookie } });
    assert(rCit.statusCode === 403, `Citizen GET /api/human-review rejected with 403 [got=${rCit.statusCode}]`);

    const rPublicGriev = await httpRequest(`${baseUrl}/api/grievances?is_public=true`);
    const pubList = JSON.parse(rPublicGriev.body || '[]');
    assert(
      !pubList.some((g) => g.id === sensComplaint.id || g.id === identComplaint.id),
      'Public /api/grievances?is_public=true hides both sensitive and identity-hiding fallback cases'
    );

    const roleLogins = [
      { label: 'ADMIN', email: adminUser.email },
      { label: 'SENIOR_OFFICER', email: seniorUser.email },
      { label: 'DEPARTMENT_SUPERVISOR', email: supUser.email },
    ];
    let adminCookie = '';
    let seniorCookie = '';

    for (const role of roleLogins) {
      const lr = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: role.email, password: pass });
      const ck = extractCookie(lr);
      if (role.label === 'ADMIN') adminCookie = ck;
      if (role.label === 'SENIOR_OFFICER') seniorCookie = ck;

      const hrRes = await httpRequest(`${baseUrl}/api/human-review`, { method: 'GET', headers: { Cookie: ck } });
      const hrData = JSON.parse(hrRes.body || '{}');
      const items = hrData.reviews || [];
      const sensItem = items.find((x) => x.complaint_id === sensComplaint.id);
      const identItem = items.find((x) => x.complaint_id === identComplaint.id);
      assert(
        hrRes.statusCode === 200 &&
          Boolean(sensItem) &&
          Boolean(identItem) &&
          sensItem.synthetic_review === true &&
          sensItem.missing_human_review_task === true &&
          identItem.synthetic_review === true &&
          identItem.missing_human_review_task === true,
        `${role.label} sees both HUMAN_REVIEW_REQUIRED fallback items marked clearly in GET /api/human-review`
      );
      assert(
        sensItem?.complaint?.sensitive_flag === true &&
          identItem?.complaint?.identity_protection_flag === true &&
          (identItem.historical_precedents || []).every(
            (p) => !String(p.snippet || '').includes('9822110099') && !String(p.snippet || '').includes('cit.t12hr@nagarpalika-test.com')
          ),
        `${role.label}: sensitive/identity-hiding flags & PII-redacted precedent rules remain intact`
      );
    }

    // Confirm GET /api/human-review performed ZERO DB writes
    const { prisma: pCheck } = require(path.join(outDir, 'src/lib/prisma.js'));
    const hrBeforeAction = await pCheck.humanReview.count({
      where: { complaint_id: { in: [sensComplaint.id, identComplaint.id] } },
    });
    assert(hrBeforeAction === 0, `GET /api/human-review performed 0 DB writes [HumanReview count=${hrBeforeAction}]`);

    // 4. Act on fallback queue entries via POST /api/human-review/[id]/action
    const actSens = await httpRequest(
      `${baseUrl}/api/human-review/${sensComplaint.id}/action`,
      { method: 'POST', headers: { Cookie: seniorCookie } },
      { action: 'APPROVE', recommendation: 'Approved by senior officer after fallback queue review' }
    );
    const actSensData = JSON.parse(actSens.body || '{}');
    assert(
      actSens.statusCode === 200 && actSensData.success === true && actSensData.new_status === 'TRIAGED',
      `Senior officer can APPROVE sensitive fallback item via POST /api/human-review/[id]/action [status=${actSens.statusCode}, new_status=${actSensData.new_status}]`
    );

    const actIdent = await httpRequest(
      `${baseUrl}/api/human-review/${identComplaint.id}/action`,
      { method: 'POST', headers: { Cookie: adminCookie } },
      { action: 'ESCALATE', findings: 'Escalated protected case via fallback queue action' }
    );
    const actIdentData = JSON.parse(actIdent.body || '{}');
    assert(
      actIdent.statusCode === 200 && actIdentData.success === true && actIdentData.new_status === 'ESCALATED',
      `Admin can ESCALATE identity-hiding fallback item via POST /api/human-review/[id]/action [status=${actIdent.statusCode}, new_status=${actIdentData.new_status}]`
    );

    // Citizen cannot act on fallback queue entries
    const citAct = await httpRequest(
      `${baseUrl}/api/human-review/${sensComplaint.id}/action`,
      { method: 'POST', headers: { Cookie: citCookie } },
      { action: 'APPROVE' }
    );
    assert(citAct.statusCode === 403, `Citizen POST /api/human-review/[id]/action rejected with 403 [got=${citAct.statusCode}]`);

    // Pending queue no longer lists acted items
    const hrAfter = await httpRequest(`${baseUrl}/api/human-review`, { method: 'GET', headers: { Cookie: adminCookie } });
    const afterItems = (JSON.parse(hrAfter.body || '{}').reviews || []).filter(
      (x) => x.complaint_id === sensComplaint.id || x.complaint_id === identComplaint.id
    );
    assert(afterItems.length === 0, `Both acted fallback items leave PENDING queue [remaining=${afterItems.length}]`);

    await pCheck.$disconnect();
    console.log(`\n📊 Task 12 Human-Review Visibility Suite: ${passed} Passed, ${failed} Failed`);
    if (failed > 0) process.exit(1);
  } catch (err) {
    console.error('FATAL:', err);
    process.exit(1);
  } finally {
    if (serverChild) {
      try { serverChild.kill(); } catch {}
    }
    dbCtx.cleanup();
    if (libCtx) libCtx.cleanup();
  }
}

run();
