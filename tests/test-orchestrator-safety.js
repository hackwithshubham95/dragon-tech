// JanSahayak AI - Task 11 Part A: Sensitive & Identity-Hiding Orchestrator Safety Tests
// Forces Step 6 (createHumanReviewTask & NotificationService), Step 5 (DuplicateService),
// and Step 6b (auto-resolve category lookup) to fail for BOTH a sensitive complaint and
// an identity-hiding complaint inside CaseOrchestrator.confirmAndRegister.
// Verifies:
//   - Complaint remains in HUMAN_REVIEW_REQUIRED with sensitive_flag / identity_protection_flag preserved
//   - No AUTO_RESOLVED transition, ResolutionReport, or routine officer assignment occurs
//   - Swallowed failures are durably logged in AuditLog (actor_type='AI_SYSTEM', action='ORCHESTRATOR_STEP_FAILURE')
//     with step name and PII-scrubbed error text
//   - Routine cases continue working normally
// Uses isolated temp DB + fake SMTP transport only (zero dev.db mutation, zero live email).

const path = require('path');
const { createIsolatedTestDb, compileLibToTemp } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t11-safety-db-');

async function run() {
  console.log('🛡️ Starting Task 11 Sensitive & Identity-Hiding Orchestrator Safety Tests...\n');
  let passed = 0;
  let failed = 0;
  let libCtx = null;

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
    libCtx = compileLibToTemp('jansahayak-t11-safety-lib-');
    const outDir = libCtx.outDir;

    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { EmailService } = require(path.join(outDir, 'src/lib/services/email-service.js'));
    const { CaseOrchestrator } = require(path.join(outDir, 'src/lib/services/case-orchestrator.js'));
    const { ControlledToolActions } = require(path.join(outDir, 'src/lib/services/tool-actions.js'));
    const { NotificationService } = require(path.join(outDir, 'src/lib/services/notification-service.js'));
    const { DuplicateService } = require(path.join(outDir, 'src/lib/services/duplicate-service.js'));

    const fakeCalls = [];
    EmailService.setSmtpTransportOverride(async (payload) => {
      fakeCalls.push(payload);
      return { ok: true, messageId: `mock-t11-safety-${fakeCalls.length}` };
    });

    process.env.EMAIL_MODE = 'real';
    process.env.SMTP_HOST = 'smtp.test.invalid';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'mailer@nagarpalika-test.com';
    process.env.SMTP_PASS = 'Task11SafetyPass';
    process.env.ADMIN_NOTIFICATION_EMAIL = 'admin.t11@nagarpalika-test.com';
    process.env.APP_BASE_URL = 'http://127.0.0.1:3095';

    const pass = 'Task11Safe#2026';
    const citUser = await libPrisma.user.upsert({
      where: { email: 'cit.t11@nagarpalika-test.com' },
      update: { role: 'CITIZEN', password_hash: hashPassword(pass), name: 'Citizen T11', phone: '9822003344' },
      create: {
        name: 'Citizen T11',
        email: 'cit.t11@nagarpalika-test.com',
        phone: '9822003344',
        role: 'CITIZEN',
        password_hash: hashPassword(pass),
      },
    });

    const deptWtr = await libPrisma.department.findFirst({ where: { code: 'WTR' } });
    const deptPwd = await libPrisma.department.findFirst({ where: { code: 'PWD' } });
    await libPrisma.department.update({
      where: { id: deptWtr.id },
      data: {
        officer_name: 'WTR Verified T11',
        officer_email: 'wtr.verified.t11@nagarpalika-test.com',
        verified_at: new Date(),
      },
    });

    // Discover real master categories for sensitive vs identity-hiding
    const masters = await libPrisma.grievanceCategoryMaster.findMany();
    console.log(
      'ℹ️ Master sensitive/identity categories:',
      masters
        .filter((m) => m.sensitive || m.identity_hiding)
        .map((m) => `${m.category_id}:${m.category}/${m.subcategory}(sens=${m.sensitive},idHide=${m.identity_hiding})`)
    );
    const sensitiveCat =
      masters.find((m) => m.category_id === 'C030') ||
      masters.find((m) => m.category_id === 'C026') ||
      masters.find((m) => m.sensitive);
    const identityCat =
      masters.find((m) => m.category_id === 'C017') ||
      masters.find((m) => m.identity_hiding);

    assert(Boolean(sensitiveCat), `Found sensitive master category: ${sensitiveCat?.category_id} (${sensitiveCat?.category} / ${sensitiveCat?.subcategory})`);
    assert(Boolean(identityCat), `Found identity-hiding master category: ${identityCat?.category_id} (${identityCat?.category} / ${identityCat?.subcategory})`);

    const context = {
      actorId: citUser.id,
      actorRole: 'CITIZEN',
      ipAddress: '127.0.0.1',
    };

    async function registerProtectedCase(kind, catRow, seq) {
      const catName = catRow.category;
      const isIdentity = Boolean(catRow.identity_hiding);
      const text = isIdentity
        ? `Confidential ${catName} ${catRow.subcategory} whistleblower protect identity near Ward 4 test seq ${seq}`
        : `Confidential ${catName} ${catRow.subcategory} incident hazard near Ward 2 test seq ${seq}`;
      const depts = await libPrisma.department.findMany({ where: { is_active: true } });
      const targetDept =
        depts.find((d) => d.name === catRow.responsible_department) || deptPwd;

      return await CaseOrchestrator.confirmAndRegister(
        {
          citizenId: citUser.id,
          originalText: text,
          language: 'en',
          confirmedCategory: catName,
          confirmedSubcategory: catRow.subcategory || null,
          confirmedDescription: text,
          confirmedLocation: `Ward ${seq}, Civic Center`,
          confirmedUrgency: 'HIGH',
          confirmedDepartmentId: targetDept?.id || deptPwd.id,
          aiExtractedJson: {
            category: catName,
            subcategory: catRow.subcategory || null,
            urgency: 'HIGH',
            sensitive: true,
            confidence: 0.91,
            provider_mode: 'explicit_mock',
            model_used: 'deterministic-rules-v1',
            is_mock: true,
            summary: `${catName} confidential safety report`,
          },
        },
        context
      );
    }

    async function verifyProtectedInvariants(label, res, expectedStep, expectHumanReviewRowCount, expectedIdentityFlag) {
      assert(res && res.success && res.complaint?.id, `${label}: complaint saved despite swallowed failure (${res?.error || res?.message || 'ok'})`);
      const cid = res.complaint.id;

      const dbComp = await libPrisma.complaint.findUnique({
        where: { id: cid },
        include: {
          human_reviews: true,
          assignments: true,
          resolution_reports: true,
        },
      });

      assert(dbComp.status === 'HUMAN_REVIEW_REQUIRED', `${label}: status preserved as HUMAN_REVIEW_REQUIRED (got ${dbComp.status})`);
      assert(dbComp.sensitive_flag === true, `${label}: sensitive_flag is true`);
      if (expectedIdentityFlag) {
        assert(dbComp.identity_protection_flag === true, `${label}: identity_protection_flag is true`);
      }
      assert(dbComp.assigned_officer_id === null, `${label}: assigned_officer_id stays null (not auto-assigned as routine)`);
      assert(dbComp.assignments.length === 0, `${label}: 0 ComplaintAssignment rows created`);
      assert(dbComp.resolution_reports.length === 0, `${label}: 0 auto-resolve ResolutionReport rows created`);
      assert(
        dbComp.human_reviews.length === expectHumanReviewRowCount,
        `${label}: HumanReview rows = ${expectHumanReviewRowCount} (got ${dbComp.human_reviews.length})`
      );

      const failureAudits = await libPrisma.auditLog.findMany({
        where: {
          complaint_id: cid,
          actor_type: 'AI_SYSTEM',
          action: 'ORCHESTRATOR_STEP_FAILURE',
        },
        orderBy: { created_at: 'desc' },
      });
      assert(failureAudits.length >= 1, `${label}: AuditLog recorded AI_SYSTEM ORCHESTRATOR_STEP_FAILURE`);
      const payload = JSON.parse(failureAudits[0]?.new_values || '{}');
      assert(payload.step === expectedStep, `${label}: AuditLog records step=${expectedStep} (got ${payload.step})`);
      assert(
        failureAudits[0]?.reasoning &&
          !failureAudits[0].reasoning.includes('9876543210') &&
          !failureAudits[0].reasoning.includes('leak.person@example.com') &&
          !String(payload.error || '').includes('9876543210') &&
          !String(payload.error || '').includes('leak.person@example.com'),
        `${label}: AuditLog error text is PII-scrubbed (redacts phone/email)`
      );
    }

    // Preserve originals
    const origCreateHr = ControlledToolActions.createHumanReviewTask;
    const origSendNotif = NotificationService.sendNotification;
    const origDetectDup = DuplicateService.detectDuplicates;
    const origLinkRoot = DuplicateService.linkToRootIncident;
    const origComplaintUpdate = libPrisma.complaint.update.bind(libPrisma.complaint);

    // -------------------------------------------------------------------------
    // TEST 1: Step 6 createHumanReviewTask throws (both sensitive & identity-hiding)
    // -------------------------------------------------------------------------
    console.log('📋 A1.1: Force Step 6 (createHumanReviewTask) to throw');
    try {
      ControlledToolActions.createHumanReviewTask = async () => {
        throw new Error('Forced Step 6 HR failure contact leak.person@example.com or 9876543210');
      };

      const resSens = await registerProtectedCase('sensitive-step6-throw', sensitiveCat, 101);
      await verifyProtectedInvariants('Sensitive Step6 throw', resSens, 'STEP_6_HUMAN_REVIEW', 0, false);

      const resIdent = await registerProtectedCase('identity-step6-throw', identityCat, 102);
      await verifyProtectedInvariants('Identity-hiding Step6 throw', resIdent, 'STEP_6_HUMAN_REVIEW', 0, true);
    } finally {
      ControlledToolActions.createHumanReviewTask = origCreateHr;
    }

    // -------------------------------------------------------------------------
    // TEST 2: Step 6 NotificationService.sendNotification throws AFTER HR task created
    // -------------------------------------------------------------------------
    console.log('\n📋 A1.2: Force Step 6 (NotificationService.sendNotification) to throw');
    try {
      NotificationService.sendNotification = async (params) => {
        if (params?.event === 'HUMAN_REVIEW_REQUIRED') {
          throw new Error('Forced Step 6 notification failure leak.person@example.com 9876543210');
        }
        return await origSendNotif.call(NotificationService, params);
      };

      const resSens = await registerProtectedCase('sensitive-notif-throw', sensitiveCat, 103);
      await verifyProtectedInvariants('Sensitive Step6 notif throw', resSens, 'STEP_6_HUMAN_REVIEW', 1, false);

      const resIdent = await registerProtectedCase('identity-notif-throw', identityCat, 104);
      await verifyProtectedInvariants('Identity-hiding Step6 notif throw', resIdent, 'STEP_6_HUMAN_REVIEW', 1, true);
    } finally {
      NotificationService.sendNotification = origSendNotif;
    }

    // -------------------------------------------------------------------------
    // TEST 3: Step 5 Duplicate linking throws (both sensitive & identity-hiding)
    // -------------------------------------------------------------------------
    console.log('\n📋 A1.3: Force Step 5 (DuplicateService.linkToRootIncident) to throw');
    try {
      DuplicateService.detectDuplicates = async () => ({
        is_duplicate: true,
        confidence_score: 0.9,
        similarity_method: 'FALLBACK_WEIGHTED_TOKENS',
        recommendation: 'STRONG_DUPLICATE',
        explanation: 'Mock match for step 5 test',
        thresholds: { strong: 0.65, uncertain: 0.4 },
        matched_complaints: [{ id: 'dummy-other-complaint-id', similarity_score: 0.9 }],
        uncertain_candidates: [],
      });
      DuplicateService.linkToRootIncident = async () => {
        throw new Error('Forced Step 5 duplicate failure leak.person@example.com 9876543210');
      };

      const resSens = await registerProtectedCase('sensitive-step5-throw', sensitiveCat, 105);
      await verifyProtectedInvariants('Sensitive Step5 throw', resSens, 'STEP_5_DUPLICATE_LINKING', 1, false);

      const resIdent = await registerProtectedCase('identity-step5-throw', identityCat, 106);
      await verifyProtectedInvariants('Identity-hiding Step5 throw', resIdent, 'STEP_5_DUPLICATE_LINKING', 1, true);
    } finally {
      DuplicateService.detectDuplicates = origDetectDup;
      DuplicateService.linkToRootIncident = origLinkRoot;
    }

    // -------------------------------------------------------------------------
    // TEST 4: Step 6b Auto-Resolve throws (both sensitive & identity-hiding)
    // -------------------------------------------------------------------------
    console.log('\n📋 A1.4: Force Step 6b (recordAndApplySafeAutoResolve) to throw');
    try {
      libPrisma.complaint.update = async (args) => {
        if (args?.data && Object.prototype.hasOwnProperty.call(args.data, 'auto_resolve_verdict_json')) {
          throw new Error('Forced Step 6b auto-resolve failure leak.person@example.com 9876543210');
        }
        return await origComplaintUpdate(args);
      };

      const resSens = await registerProtectedCase('sensitive-step6b-throw', sensitiveCat, 107);
      await verifyProtectedInvariants('Sensitive Step6b throw', resSens, 'STEP_6B_AUTO_RESOLVE', 1, false);

      const resIdent = await registerProtectedCase('identity-step6b-throw', identityCat, 108);
      await verifyProtectedInvariants('Identity-hiding Step6b throw', resIdent, 'STEP_6B_AUTO_RESOLVE', 1, true);
    } finally {
      libPrisma.complaint.update = origComplaintUpdate;
    }

    // -------------------------------------------------------------------------
    // TEST 5: Routine case baseline still progresses normally without human review lock
    // -------------------------------------------------------------------------
    console.log('\n📋 A1.5: Routine case baseline behaves normally');
    const routineRes = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citUser.id,
        originalText: 'Water supply low pressure on Ward 9 main lane today',
        language: 'en',
        confirmedCategory: 'Water Supply',
        confirmedSubcategory: 'Low Pressure',
        confirmedDescription: 'Water supply low pressure on Ward 9 main lane today',
        confirmedLocation: 'Ward 9 Main Lane',
        confirmedUrgency: 'MEDIUM',
        confirmedDepartmentId: deptWtr.id,
        aiExtractedJson: {
          category: 'Water Supply',
          urgency: 'MEDIUM',
          sensitive: false,
          confidence: 0.9,
          provider_mode: 'explicit_mock',
          model_used: 'deterministic-rules-v1',
          is_mock: true,
          summary: 'Water supply low pressure on Ward 9',
        },
      },
      context
    );
    assert(routineRes.success && routineRes.complaint?.id, 'Routine complaint saved successfully');
    const routineDb = await libPrisma.complaint.findUnique({ where: { id: routineRes.complaint.id } });
    assert(
      routineDb.status !== 'HUMAN_REVIEW_REQUIRED',
      `Routine complaint is not forced into HUMAN_REVIEW_REQUIRED (status=${routineDb.status})`
    );
    assert(
      routineDb.sensitive_flag === false && routineDb.identity_protection_flag === false,
      'Routine complaint has sensitive_flag=false and identity_protection_flag=false'
    );

    await libPrisma.$disconnect();
    console.log(`\n📊 SUMMARY: Passed: ${passed} | Failed: ${failed}`);
    if (failed > 0) process.exit(1);
  } catch (err) {
    console.error('❌ Test error:', err);
    process.exit(1);
  } finally {
    dbCtx.cleanup();
    if (libCtx) libCtx.cleanup();
  }
}

run();
