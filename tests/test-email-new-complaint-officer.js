// JanSahayak AI - Task 1 Email Repair Verification Suite
// Verifies NEW_COMPLAINT_OFFICER notifications across all 3 complaint submission paths,
// isolated temp SQLite DB, and injected fake SMTP transport (zero live emails, zero dev.db mutation).
const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-newcomp-off-db-');

async function run() {
  console.log('📧 Starting Task 1 New-Complaint Verified Officer Email Tests...\n');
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
    libCtx = compileLibToTemp('jansahayak-newcomp-off-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { EmailService } = require(path.join(outDir, 'src/lib/services/email-service.js'));
    const { CaseOrchestrator } = require(path.join(outDir, 'src/lib/services/case-orchestrator.js'));
    const { AgentToolExecutor } = require(path.join(outDir, 'src/lib/services/agent-tool-executor.js'));

    let transportCalls = [];
    let transportHandler = async (payload) => {
      transportCalls.push(payload);
      return { ok: true, messageId: `mock-msg-${transportCalls.length}` };
    };
    EmailService.setSmtpTransportOverride((payload) => transportHandler(payload));

    const pass = 'Task1Email#2026';
    const citEmail = 'citizen.task1@nagarpalika-test.invalid';
    const adminNotifEmail = 'main.admin@nagarpalika-test.com';
    const wtrDeptEmail = 'wtr.verified@nagarpalika-test.com';
    const wtrChangedUnverifiedEmail = 'wtr.changed@nagarpalika-test.com';
    const swmDeptEmail = 'swm.verified@nagarpalika-test.com';
    const pwdDeptEmail = 'pwd.verified@nagarpalika-test.com';
    const wtrDirectOfficerEmail = 'wtr.direct.officer@nagarpalika-test.com';

    process.env.EMAIL_MODE = 'real';
    process.env.ADMIN_NOTIFICATION_EMAIL = adminNotifEmail;
    process.env.APP_BASE_URL = 'http://127.0.0.1:3095';
    process.env.SMTP_HOST = 'smtp.test.invalid';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'mailer@nagarpalika-test.com';
    process.env.SMTP_PASS = 'FAKE_TEST_SMTP_CREDENTIAL';
    process.env.EMAIL_FROM = 'JanSahayak <mailer@nagarpalika-test.com>';

    const citizen = await libPrisma.user.upsert({
      where: { email: citEmail },
      update: { password_hash: hashPassword(pass), role: 'CITIZEN', name: 'Ramesh Deshmukh', phone: '9822998877' },
      create: { name: 'Ramesh Deshmukh', email: citEmail, phone: '9822998877', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    const adminUser = await libPrisma.user.upsert({
      where: { email: 'admin.task1@nagarpalika-test.com' },
      update: { password_hash: hashPassword(pass), role: 'ADMIN' },
      create: { name: 'Task1 Admin', email: 'admin.task1@nagarpalika-test.com', role: 'ADMIN', password_hash: hashPassword(pass) },
    });

    const deptWtr = await libPrisma.department.findFirst({ where: { code: 'WTR' } });
    const deptSwm = await libPrisma.department.findFirst({ where: { code: 'SWM' } });
    const deptPwd = await libPrisma.department.findFirst({ where: { code: 'PWD' } });
    const deptSan = await libPrisma.department.findFirst({ where: { code: 'SAN' } });
    const firstZone = await libPrisma.departmentZone.findFirst({ where: { department_id: deptWtr.id } });

    // Reset all departments/officers to unverified, then verify WTR, SWM, PWD only (SAN stays unverified)
    await libPrisma.department.updateMany({
      data: { officer_email: null, verified_at: null, verification_token_hash: null, token_expires_at: null },
    });
    await libPrisma.officer.updateMany({
      data: { configured_email: null, verified_at: null, verification_token_hash: null, token_expires_at: null },
    });

    await libPrisma.department.update({
      where: { id: deptWtr.id },
      data: { officer_name: 'WTR Duty Officer', officer_email: wtrDeptEmail, verified_at: new Date() },
    });
    await libPrisma.department.update({
      where: { id: deptSwm.id },
      data: { officer_name: 'SWM Duty Officer', officer_email: swmDeptEmail, verified_at: new Date() },
    });
    await libPrisma.department.update({
      where: { id: deptPwd.id },
      data: { officer_name: 'PWD Duty Officer', officer_email: pwdDeptEmail, verified_at: new Date() },
    });

    // Helper: create complaint directly via Prisma (without running CaseOrchestrator Agent06 auto-assign)
    let complaintSeq = 0;
    async function createDirectComplaint(opts = {}) {
      const tok = `MH-MC-2026-T1${String(++complaintSeq).padStart(4, '0')}`;
      return libPrisma.complaint.create({
        data: {
          complaint_id: tok,
          citizen_id: citizen.id,
          original_text: opts.description || 'Water pipe leaking near Main Chowk',
          language: 'en',
          category: opts.category || 'Water Supply',
          description: opts.description || 'Water pipe leaking near Main Chowk',
          location: opts.location || 'House 19, Station Road Ward 4',
          urgency: opts.sensitive ? 'EMERGENCY' : 'HIGH',
          priority: opts.sensitive ? 'CRITICAL' : 'HIGH',
          status: opts.sensitive ? 'HUMAN_REVIEW_REQUIRED' : 'REGISTERED',
          department_id: opts.departmentId || deptWtr.id,
          zone_id: firstZone?.id || null,
          assigned_officer_id: opts.officerId || null,
          sensitive_flag: Boolean(opts.sensitive),
          identity_protection_flag: Boolean(opts.sensitive),
          sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
        },
      });
    }

    // -------------------------------------------------------------------------
    // TEST 1: Water Supply complaint -> 1 Admin email + 1 WTR officer email ONLY (no CC, no other dept)
    // -------------------------------------------------------------------------
    console.log('📋 Test 1: Verified Department Targeting & Zero Cross-Department Leakage');
    const cWtr = await createDirectComplaint({ departmentId: deptWtr.id, category: 'Pipeline leakage' });
    transportCalls = [];
    const adminRes1 = await EmailService.notifyNewComplaint(cWtr.id);
    const offRes1 = await EmailService.notifyNewComplaintOfficer(cWtr.id);

    const recipients1 = transportCalls.map((c) => c.to);
    const offMail1 = transportCalls.find((c) => c.to === wtrDeptEmail);
    assert(
      adminRes1.status === 'SENT' &&
        offRes1.status === 'SENT' &&
        transportCalls.length === 2 &&
        recipients1.includes(adminNotifEmail) &&
        recipients1.includes(wtrDeptEmail) &&
        !recipients1.includes(swmDeptEmail) &&
        !recipients1.includes(pwdDeptEmail) &&
        !offMail1.cc &&
        offMail1.html.includes(cWtr.complaint_id) &&
        offMail1.html.includes('Pipeline leakage') &&
        offMail1.html.includes(`/admin/case/${cWtr.id}`),
      'Water Supply complaint emails ADMIN + WTR verified officer only (no CC, zero emails to SWM/PWD)'
    );

    // -------------------------------------------------------------------------
    // TEST 2: Unconfigured / Unverified Officer -> SKIPPED_NO_OFFICER, needs_officer=true, admin still sent
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 2: Unconfigured / Unverified Officer Behaviour');
    const cSan = await createDirectComplaint({ departmentId: deptSan.id, category: 'Drain block' });
    transportCalls = [];
    const adminRes2 = await EmailService.notifyNewComplaint(cSan.id);
    const offRes2 = await EmailService.notifyNewComplaintOfficer(cSan.id);
    const cSanDb = await libPrisma.complaint.findUnique({ where: { id: cSan.id } });
    const skipLog2 = await libPrisma.emailNotificationLog.findFirst({
      where: { complaint_id: cSan.id, notification_type: 'NEW_COMPLAINT_OFFICER', status: 'SKIPPED_NO_OFFICER' },
    });
    assert(
      adminRes2.status === 'SENT' &&
        transportCalls.length === 1 &&
        transportCalls[0].to === adminNotifEmail &&
        offRes2.status === 'SKIPPED_NO_OFFICER' &&
        cSanDb.needs_officer === true &&
        Boolean(skipLog2),
      'Unconfigured officer logs SKIPPED_NO_OFFICER, sets needs_officer=true, and admin email still sends'
    );

    // Also unverified (email present, verified_at null) + ignore seeded Department.contact_email
    await libPrisma.department.update({
      where: { id: deptSan.id },
      data: { officer_email: 'unverified.san@nagarpalika-test.com', verified_at: null },
    });
    const cSanUnver = await createDirectComplaint({ departmentId: deptSan.id, category: 'Drain overflow' });
    transportCalls = [];
    await EmailService.notifyNewComplaint(cSanUnver.id);
    const offResUnver = await EmailService.notifyNewComplaintOfficer(cSanUnver.id);
    assert(
      offResUnver.status === 'SKIPPED_NO_OFFICER' &&
        transportCalls.length === 1 &&
        transportCalls[0].to === adminNotifEmail,
      'Unverified officer_email & seeded contact_email are never emailed; admin email still sends'
    );

    // -------------------------------------------------------------------------
    // TEST 3: Changed officer email not yet re-verified is NOT used
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 3: Changed Email Pending Re-Verification Never Used');
    await libPrisma.department.update({
      where: { id: deptWtr.id },
      data: { officer_email: wtrChangedUnverifiedEmail, verified_at: null },
    });
    const cWtrChanged = await createDirectComplaint({ departmentId: deptWtr.id, category: 'No water supply' });
    transportCalls = [];
    await EmailService.notifyNewComplaint(cWtrChanged.id);
    const offResChanged = await EmailService.notifyNewComplaintOfficer(cWtrChanged.id);
    assert(
      offResChanged.status === 'SKIPPED_NO_OFFICER' &&
        transportCalls.length === 1 &&
        !transportCalls.some((c) => c.to === wtrChangedUnverifiedEmail || c.to === wtrDeptEmail),
      'Changed unverified officer email is NOT used (falls back to SKIPPED_NO_OFFICER)'
    );
    // Restore WTR verified email for remaining tests
    await libPrisma.department.update({
      where: { id: deptWtr.id },
      data: { officer_email: wtrDeptEmail, verified_at: new Date() },
    });

    // -------------------------------------------------------------------------
    // TEST 4: Sensitive complaint -> officer email has no description or citizen details
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 4: Sensitive Complaint Redaction on Officer Email');
    const cSens = await createDirectComplaint({
      departmentId: deptWtr.id,
      category: 'Corruption & Bribery',
      description: 'SENSITIVE_SECRET_DETAILS Ramesh Deshmukh called 9822998877 from House 19 Station Road',
      sensitive: true,
    });
    transportCalls = [];
    await EmailService.notifyNewComplaint(cSens.id);
    const offSensRes = await EmailService.notifyNewComplaintOfficer(cSens.id);
    const offSensPayload = transportCalls.find((c) => c.to === wtrDeptEmail);
    assert(
      offSensRes.status === 'SENT' &&
        Boolean(offSensPayload) &&
        offSensPayload.html.includes(cSens.complaint_id) &&
        offSensPayload.html.includes('Corruption &amp; Bribery') &&
        offSensPayload.html.includes('CRITICAL') &&
        !offSensPayload.html.includes('SENSITIVE_SECRET_DETAILS') &&
        !offSensPayload.html.includes('Ramesh Deshmukh') &&
        !offSensPayload.html.includes('9822998877') &&
        !offSensPayload.html.includes(citEmail) &&
        !offSensPayload.html.includes('House 19'),
      'Sensitive complaint officer email withholds description and all citizen PII/address'
    );

    // -------------------------------------------------------------------------
    // TEST 5: Repeat calls and concurrent calls still send ONE email per recipient
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 5: Idempotency on Repeat & Concurrent Calls');
    const cConc = await createDirectComplaint({ departmentId: deptWtr.id, category: 'Valve breakage' });
    transportCalls = [];
    let slowCount = 0;
    const origHandler = transportHandler;
    transportHandler = async (payload) => {
      slowCount++;
      transportCalls.push(payload);
      await new Promise((r) => setTimeout(r, 40));
      return { ok: true, messageId: `mock-conc-${slowCount}` };
    };
    const [concA, concB] = await Promise.all([
      EmailService.notifyNewComplaintOfficer(cConc.id),
      EmailService.notifyNewComplaintOfficer(cConc.id),
    ]);
    const repeatSeq = await EmailService.notifyNewComplaintOfficer(cConc.id);
    transportHandler = origHandler;
    const concSends = transportCalls.filter((c) => c.to === wtrDeptEmail);
    assert(
      concSends.length === 1 &&
        (concA.status === 'SENT' || concB.status === 'SENT') &&
        (concA.deduplicated || concB.deduplicated) &&
        repeatSeq.deduplicated === true,
      'Concurrent and sequential repeat calls produce strictly ONE email to the verified officer'
    );

    // -------------------------------------------------------------------------
    // TEST 6: Creation followed by autonomous assignment to same officer -> 1 email, not 2
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 6: Creation + Autonomous Assignment Deduplication (One Email Only)');
    // Verify the WTR officer directly so autonomous assignment resolves to wtrDirectOfficerEmail
    const wtrOfficer = await libPrisma.officer.findFirst({ where: { department_id: deptWtr.id } });
    await libPrisma.officer.update({
      where: { id: wtrOfficer.id },
      data: { configured_email: wtrDirectOfficerEmail, verified_at: new Date() },
    });
    // Temporarily align deptWtr officer_email to the same address so creation + auto-assign share recipient
    await libPrisma.department.update({
      where: { id: deptWtr.id },
      data: { officer_email: wtrDirectOfficerEmail, verified_at: new Date() },
    });

    const cMaster = await libPrisma.grievanceCategoryMaster.findFirst({
      where: { sensitive: false, identity_hiding: false, responsible_department: { contains: 'Water' } },
    }) || (await libPrisma.grievanceCategoryMaster.findFirst({ where: { sensitive: false, identity_hiding: false } }));

    transportCalls = [];
    const orchReg = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: cMaster.category,
        confirmedSubcategory: cMaster.subcategory,
        confirmedDescription: 'Main water pipeline burst causing outage in Ward 3.',
        confirmedLocation: 'Ward 3 Main Pipe',
        confirmedUrgency: 'HIGH',
        confirmedDepartmentId: deptWtr.id,
        originalText: 'Main water pipeline burst causing outage in Ward 3.',
        language: 'en',
        requiresFieldWork: true,
        aiExtractedJson: { confidence: 0.94, provider_mode: 'MOCK_EXPLICIT', is_mock: true, model_used: 'mock-deterministic-v1' },
      },
      { actorId: citizen.id, actorRole: 'CITIZEN' }
    );
    const orchOfficerEmails = transportCalls.filter((c) => c.to === wtrDirectOfficerEmail);
    const orchAdminEmails = transportCalls.filter((c) => c.to === adminNotifEmail && !c.cc);
    const orchAssignThenNew = await EmailService.notifyNewComplaintOfficer(orchReg.complaint.id);
    assert(
      orchReg.success &&
        orchOfficerEmails.length === 1 &&
        orchAdminEmails.length >= 1 &&
        orchAssignThenNew.deduplicated === true,
      'CaseOrchestrator creation + autonomous assignment sends ONE officer email total (deduplicated)'
    );

    // Also verify creation notification followed sequentially by AgentToolExecutor.toolAutonomousAssignment
    const cCreateThenAuto = await createDirectComplaint({ departmentId: deptWtr.id, category: 'Valve leakage' });
    transportCalls = [];
    await EmailService.notifyNewComplaintOfficer(cCreateThenAuto.id);
    const autoAfterCreate = await AgentToolExecutor.toolAutonomousAssignment({
      complaintId: cCreateThenAuto.id,
      targetDepartmentId: deptWtr.id,
      targetOfficerId: wtrOfficer.id,
    });
    const seqOfficerCalls = transportCalls.filter((c) => c.to === wtrDirectOfficerEmail);
    assert(
      autoAfterCreate.success && seqOfficerCalls.length === 1,
      'Creation email followed by toolAutonomousAssignment to same officer produces 1 email, not 2'
    );

    // Restore deptWtr email
    await libPrisma.department.update({
      where: { id: deptWtr.id },
      data: { officer_email: wtrDeptEmail, verified_at: new Date() },
    });

    // -------------------------------------------------------------------------
    // TEST 7: Officer send fails -> complaint saved, admin still sent, failure logged & retryable
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 7: Officer Failure Isolation, Logging & Existing Retry Recovery');
    const cFailOff = await createDirectComplaint({ departmentId: deptWtr.id, category: 'Broken meter' });
    transportCalls = [];
    transportHandler = async (payload) => {
      transportCalls.push(payload);
      if (payload.to === wtrDeptEmail) {
        return { ok: false, error: 'Simulated 550 mailbox unavailable pass=FAKE_TEST_SMTP_CREDENTIAL' };
      }
      return { ok: true, messageId: `mock-admin-ok-${transportCalls.length}` };
    };
    const admOk7 = await EmailService.notifyNewComplaint(cFailOff.id);
    const offFail7 = await EmailService.notifyNewComplaintOfficer(cFailOff.id);
    const failedOffLog = await libPrisma.emailNotificationLog.findFirst({
      where: { complaint_id: cFailOff.id, notification_type: 'NEW_COMPLAINT_OFFICER', status: 'FAILED' },
    });
    assert(
      admOk7.status === 'SENT' &&
        offFail7.status === 'FAILED' &&
        Boolean(failedOffLog) &&
        !String(failedOffLog.error_message || '').includes('FAKE_TEST_SMTP_CREDENTIAL'),
      'Officer delivery failure does NOT stop admin email, logs FAILED safely'
    );

    // Recover SMTP and retry via existing retryEmailByLogId
    transportCalls = [];
    transportHandler = async (payload) => {
      transportCalls.push(payload);
      return { ok: true, messageId: `mock-retry-off-${transportCalls.length}` };
    };
    const retryOffRes = await EmailService.retryEmailByLogId(failedOffLog.id);
    const retryOffDup = await EmailService.retryEmailByLogId(failedOffLog.id);
    assert(
      retryOffRes.status === 'SENT' &&
        retryOffDup.deduplicated === true &&
        transportCalls.length === 1 &&
        transportCalls[0].to === wtrDeptEmail,
      'Failed NEW_COMPLAINT_OFFICER row recovers once via existing retryEmailByLogId and never double-sends'
    );

    // -------------------------------------------------------------------------
    // TEST 8: All 3 HTTP Submission Paths Trigger NEW_COMPLAINT_OFFICER Once Each
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 8: All 3 HTTP Submission Paths (/api/grievances, /api/complaints, /api/complaints/register-confirmed)');
    const PORT = 3095;
    const baseUrl = `http://127.0.0.1:${PORT}`;
    serverChild = spawn(
      process.execPath,
      [path.join(ROOT_DIR, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(PORT)],
      {
        cwd: ROOT_DIR,
        env: {
          ...process.env,
          DATABASE_URL: dbCtx.dbUrl,
          USE_MOCK_AI: 'true',
          AI_PROVIDER_MODE: 'mock',
          DEMO_MODE: 'true',
          SESSION_SECRET: 'task1-http-secret-key',
          EMAIL_MODE: 'simulated',
          ADMIN_NOTIFICATION_EMAIL: adminNotifEmail,
          APP_BASE_URL: baseUrl,
        },
        stdio: 'ignore',
      }
    );

    let ready = false;
    for (let i = 0; i < 45; i++) {
      try {
        const res = await httpRequest(`${baseUrl}/api/departments`);
        if (res && res.statusCode < 500) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 1000));
    }
    assert(ready, `Next.js isolated server ready on port ${PORT}`);

    const loginCit = await httpRequest(
      `${baseUrl}/api/auth/login`,
      { method: 'POST' },
      { email: citEmail, password: pass }
    );
    const citCookie = (loginCit.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    assert(loginCit.statusCode === 200 && Boolean(citCookie), 'Citizen login succeeded against isolated DB');

    // Path A: POST /api/grievances -> WTR complaint
    const rGriev = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        title: 'Task 1 Water Supply Test via Grievances API',
        description: 'Zero pressure in Ward 2 water tap',
        category: 'water',
        department_id: deptWtr.id,
        ward_id: firstZone?.id,
        location_text: 'Ward 2 Circle',
        priority: 'high',
        language: 'en',
      }
    );
    const grievOffLogs = rGriev.json?.id
      ? await libPrisma.emailNotificationLog.findMany({
          where: { complaint_id: rGriev.json.id, notification_type: 'NEW_COMPLAINT_OFFICER' },
        })
      : [];
    const grievAdmLogs = rGriev.json?.id
      ? await libPrisma.emailNotificationLog.findMany({
          where: { complaint_id: rGriev.json.id, notification_type: 'NEW_COMPLAINT' },
        })
      : [];
    assert(
      rGriev.statusCode === 201 &&
        grievOffLogs.length === 1 &&
        grievOffLogs[0].recipient_email === wtrDeptEmail &&
        grievOffLogs[0].status === 'SIMULATED' &&
        !grievOffLogs[0].cc &&
        grievAdmLogs.length === 1 &&
        grievAdmLogs[0].recipient_email === adminNotifEmail,
      'Path 1 (POST /api/grievances) logs 1 admin email and 1 WTR officer email only'
    );

    // Path B: POST /api/complaints -> WTR non-draft complaint (and verify is_draft sends 0)
    const rCompDraft = await httpRequest(
      `${baseUrl}/api/complaints`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        original_text: 'Draft leak complaint',
        category: 'Water Supply',
        description: 'Draft leak complaint',
        location: 'Ward 2 Draft Street',
        department_id: deptWtr.id,
        zone_id: firstZone?.id,
        is_draft: true,
      }
    );
    const draftOffCount = rCompDraft.json?.complaint?.id
      ? await libPrisma.emailNotificationLog.count({
          where: { complaint_id: rCompDraft.json.complaint.id, notification_type: 'NEW_COMPLAINT_OFFICER' },
        })
      : -1;

    const rCompLive = await httpRequest(
      `${baseUrl}/api/complaints`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        original_text: 'Water pipeline breakage in Ward 2',
        category: 'Water Supply',
        description: 'Water pipeline breakage in Ward 2',
        location: 'Ward 2 Main Road',
        department_id: deptWtr.id,
        zone_id: firstZone?.id,
        is_draft: false,
      }
    );
    const compOffLogs = rCompLive.json?.complaint?.id
      ? await libPrisma.emailNotificationLog.findMany({
          where: { complaint_id: rCompLive.json.complaint.id, notification_type: 'NEW_COMPLAINT_OFFICER' },
        })
      : [];
    const compAdmLogs = rCompLive.json?.complaint?.id
      ? await libPrisma.emailNotificationLog.findMany({
          where: { complaint_id: rCompLive.json.complaint.id, notification_type: 'NEW_COMPLAINT' },
        })
      : [];
    assert(
      rCompDraft.statusCode === 201 &&
        draftOffCount === 0 &&
        rCompLive.statusCode === 201 &&
        compOffLogs.length === 1 &&
        compOffLogs[0].recipient_email === wtrDeptEmail &&
        !compOffLogs[0].cc &&
        compAdmLogs.length === 1 &&
        compAdmLogs[0].recipient_email === adminNotifEmail,
      'Path 2 (POST /api/complaints) skips drafts and triggers 1 admin + 1 WTR officer email for non-draft'
    );

    // Path C: POST /api/complaints/register-confirmed (CaseOrchestrator) -> SWM complaint where SWM dept has verified email
    // Ensure SWM officer has no separate verified email so officer notifications resolve to swmDeptEmail once
    const rRegConfirmed = await httpRequest(
      `${baseUrl}/api/complaints/register-confirmed`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        citizenId: citizen.id,
        confirmedCategory: 'Garbage collection missed',
        confirmedSubcategory: 'Door to door',
        confirmedDescription: 'Garbage van did not arrive in Sector 3.',
        confirmedLocation: 'Sector 3 Market',
        confirmedUrgency: 'MEDIUM',
        confirmedDepartmentId: deptSwm.id,
        confirmedZoneId: firstZone?.id,
        originalText: 'Garbage van did not arrive in Sector 3.',
        language: 'en',
        requiresFieldWork: true,
        aiExtractedJson: {
          confidence: 0.91,
          provider_mode: 'MOCK_EXPLICIT',
          is_mock: true,
          model_used: 'mock-deterministic-v1',
        },
      }
    );
    const regCompId = rRegConfirmed.json?.complaint?.id;
    const regOfficerRelatedLogs = regCompId
      ? await libPrisma.emailNotificationLog.findMany({
          where: {
            complaint_id: regCompId,
            notification_type: { in: ['NEW_COMPLAINT_OFFICER', 'ASSIGN_OFFICER', 'ASSIGN_DEPARTMENT'] },
          },
        })
      : [];
    const regAdminLogs = regCompId
      ? await libPrisma.emailNotificationLog.findMany({
          where: { complaint_id: regCompId, notification_type: 'NEW_COMPLAINT' },
        })
      : [];
    assert(
      rRegConfirmed.statusCode === 200 &&
        rRegConfirmed.json?.success === true &&
        regAdminLogs.length === 1 &&
        regOfficerRelatedLogs.length === 1 &&
        regOfficerRelatedLogs[0].recipient_email === swmDeptEmail &&
        regOfficerRelatedLogs[0].recipient_email !== wtrDeptEmail &&
        regOfficerRelatedLogs[0].recipient_email !== pwdDeptEmail,
      'Path 3 (POST /api/complaints/register-confirmed -> CaseOrchestrator) triggers 1 admin + 1 SWM officer email (no duplicate on auto-assign)'
    );

    console.log(`\n📊 Task 1 New-Complaint Officer Email Suite: ${passed} Passed, ${failed} Failed`);
    process.exitCode = failed > 0 ? 1 : 0;
  } catch (err) {
    console.error('❌ Test suite fatal error:', err);
    process.exitCode = 1;
  } finally {
    if (serverChild) {
      try {
        serverChild.kill();
      } catch {}
    }
    if (libCtx) libCtx.cleanup();
    dbCtx.cleanup();
  }
}

run();
