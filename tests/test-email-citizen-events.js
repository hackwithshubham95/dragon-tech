// JanSahayak AI - Task 5 Citizen Assignment, Info Request & Escalation Email Suite
// Covers:
// 1. First post-creation assignment & department changes email once; same-dept officer swaps & creation-time assignments send none
// 2. INFO_REQUESTED & ESCALATED (manual + SLA escalation) email once with /g/<id>, no staff free text, no officer name, no in-app reply promise
// 3. Priority ordering & strict 1-email-per-request rule when multiple citizen events happen together
// 4. Repeat & concurrent idempotency; later genuine escalation level sends a new email
// 5. Sensitive & identity-hiding privacy (no category/department name/description/"confidential")
// 6. English, Marathi, Hindi (fixed जनसहायक footer) & unknown->English fallback
// 7. Send failure tolerance, secret scrubbing, retry recovery & IN_APP/webhook preservation
// Runs on isolated temp SQLite DB + fake SMTP transport only.

const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-citizen-events-db-');

async function run() {
  console.log('📧 Starting Task 5 Citizen Assignment / Info Request / Escalation Email Tests...\n');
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
    libCtx = compileLibToTemp('jansahayak-citizen-events-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { EmailService } = require(path.join(outDir, 'src/lib/services/email-service.js'));
    const { CITIZEN_RECEIVED_EMAIL_COPY, CITIZEN_STATUS_CHANGE_COPY } = require(path.join(outDir, 'src/lib/services/email-templates.js'));
    const { ControlledToolActions } = require(path.join(outDir, 'src/lib/services/tool-actions.js'));
    const { AgentToolExecutor } = require(path.join(outDir, 'src/lib/services/agent-tool-executor.js'));
    const { SlaRiskService } = require(path.join(outDir, 'src/lib/services/sla-risk-service.js'));

    let transportCalls = [];
    let transportHandler = async (payload) => {
      transportCalls.push(payload);
      return { ok: true, messageId: `mock-t5-${transportCalls.length}` };
    };
    const origHandler = transportHandler;
    EmailService.setSmtpTransportOverride((payload) => transportHandler(payload));

    const pass = 'Task5Events#2026';
    const citEmail = 'citizen.events.t5@nagarpalika-test.com';
    const adminNotifEmail = 'main.admin.t5@nagarpalika-test.com';
    const adminLoginEmail = 'admin.login.t5@jansahayak.gov.in';
    const smtpSecret = 'TOP_SECRET_TASK5_SMTP_PASS';

    process.env.EMAIL_MODE = 'real';
    process.env.ADMIN_NOTIFICATION_EMAIL = adminNotifEmail;
    process.env.APP_BASE_URL = 'http://127.0.0.1:3099';
    process.env.SMTP_HOST = 'smtp.test.invalid';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'mailer@nagarpalika-test.com';
    process.env.SMTP_PASS = smtpSecret;
    process.env.EMAIL_FROM = 'JanSahayak <mailer@nagarpalika-test.com>';

    const citizen = await libPrisma.user.upsert({
      where: { email: citEmail },
      update: { password_hash: hashPassword(pass), role: 'CITIZEN', name: 'Meera Joshi', phone: '9822998877' },
      create: { name: 'Meera Joshi', email: citEmail, phone: '9822998877', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    const adminUser = await libPrisma.user.upsert({
      where: { email: adminLoginEmail },
      update: { password_hash: hashPassword(pass), role: 'ADMIN', name: 'Chief Admin T5' },
      create: { name: 'Chief Admin T5', email: adminLoginEmail, role: 'ADMIN', password_hash: hashPassword(pass) },
    });

    const deptWtr = await libPrisma.department.findFirst({ where: { code: 'WTR' } });
    const deptSwm = await libPrisma.department.findFirst({ where: { code: 'SWM' } });
    const deptPwd = await libPrisma.department.findFirst({ where: { code: 'PWD' } });
    const zone1 = await libPrisma.departmentZone.findFirst({ where: { department_id: deptWtr.id } });

    // Clear configured/verified officer emails so only citizen tests drive SMTP sends cleanly here
    await libPrisma.department.updateMany({
      data: { officer_email: null, verified_at: null, verification_token_hash: null, token_expires_at: null },
    });
    await libPrisma.officer.updateMany({
      data: { configured_email: null, verified_at: null, verification_token_hash: null, token_expires_at: null },
    });

    const offWtrUserA = await libPrisma.user.create({
      data: { name: 'Officer Alpha WTR', email: 'off.alpha.wtr@jansahayak.gov.in', role: 'FIELD_OFFICER', department_id: deptWtr.id, password_hash: hashPassword(pass) },
    });
    const offWtrUserB = await libPrisma.user.create({
      data: { name: 'Officer Beta WTR', email: 'off.beta.wtr@jansahayak.gov.in', role: 'FIELD_OFFICER', department_id: deptWtr.id, password_hash: hashPassword(pass) },
    });
    const offWtrA = await libPrisma.officer.create({
      data: { user_id: offWtrUserA.id, department_id: deptWtr.id, designation: 'Junior Engineer', badge_no: 'WTR-A1', employee_id: 'EMP-WTR-A1', phone: '9822110001', is_available: true },
    });
    const offWtrB = await libPrisma.officer.create({
      data: { user_id: offWtrUserB.id, department_id: deptWtr.id, designation: 'Assistant Engineer', badge_no: 'WTR-B2', employee_id: 'EMP-WTR-B2', phone: '9822110002', is_available: true },
    });
    const offSwm = await libPrisma.officer.findFirst({ where: { department_id: deptSwm.id }, include: { user: true } });

    let complaintSeq = 0;
    async function makeCase(opts = {}) {
      const tok = opts.token || `MH-MC-2026-T5${String(++complaintSeq).padStart(4, '0')}`;
      return libPrisma.complaint.create({
        data: {
          complaint_id: tok,
          citizen_id: opts.citizenId || citizen.id,
          original_text: opts.description || 'SECRET_T5_RAW_COMPLAINT Meera Joshi broken valve near hospital',
          language: opts.language ?? 'en',
          category: opts.category || 'Water Supply',
          description: opts.description || 'SECRET_T5_RAW_COMPLAINT Meera Joshi broken valve near hospital',
          location: 'Ward 4 Main Road',
          urgency: opts.urgency || 'HIGH',
          priority: opts.priority || 'HIGH',
          status: opts.status || 'REGISTERED',
          department_id: opts.departmentId || deptWtr.id,
          zone_id: zone1?.id || null,
          sensitive_flag: Boolean(opts.sensitive),
          identity_protection_flag: Boolean(opts.identityHiding),
          sla_deadline: opts.slaDeadline || new Date(Date.now() + 48 * 3600 * 1000),
        },
      });
    }

    // -------------------------------------------------------------------------
    // TEST 1: Priority Ordering & Single Email Per Request
    // -------------------------------------------------------------------------
    console.log('📋 Test 1: Priority Ordering (ESCALATED > INFO_REQUESTED > RESOLVED > ASSIGNED_DEPARTMENT > IN_PROGRESS)');
    const cPrio = await makeCase({ status: 'REGISTERED' });
    transportCalls = [];

    // Assignment + IN_PROGRESS -> ASSIGNED_DEPARTMENT wins (1 email)
    const p1 = await EmailService.notifyCitizenStatusChange({
      complaintId: cPrio.id,
      fromStatus: 'REGISTERED',
      toStatus: 'TRIAGED',
      historyId: 'prio-h1',
      departmentChanged: true,
      targetDepartmentId: deptSwm.id,
      targetDepartmentName: deptSwm.name,
    });
    // Assignment + RESOLVED -> RESOLVED wins (1 email)
    const p2 = await EmailService.notifyCitizenStatusChange({
      complaintId: cPrio.id,
      fromStatus: 'WORK_ASSIGNED',
      toStatus: 'RESOLUTION_REPORTED',
      historyId: 'prio-h2',
      departmentChanged: true,
      targetDepartmentId: deptPwd.id,
      targetDepartmentName: deptPwd.name,
    });
    // Assignment + INFO_REQUESTED -> INFO_REQUESTED wins (1 email)
    const p3 = await EmailService.notifyCitizenStatusChange({
      complaintId: cPrio.id,
      fromStatus: 'REGISTERED',
      toStatus: 'WAITING_FOR_CITIZEN_INFORMATION',
      historyId: 'prio-h3',
      departmentChanged: true,
      targetDepartmentId: deptWtr.id,
      targetDepartmentName: deptWtr.name,
    });
    // Assignment + ESCALATED -> ESCALATED wins (1 email)
    const p4 = await EmailService.notifyCitizenStatusChange({
      complaintId: cPrio.id,
      fromStatus: 'TRIAGED',
      toStatus: 'ESCALATED',
      historyId: 'prio-h4',
      departmentChanged: true,
      targetDepartmentId: deptSwm.id,
      targetDepartmentName: deptSwm.name,
    });
    // Standalone executeAutonomousBackendPipeline on non-creation REGISTERED case -> 1 ASSIGNED_DEPARTMENT email (no extra IN_PROGRESS)
    const cPipe = await makeCase({ status: 'REGISTERED', departmentId: deptSwm.id });
    const pipeRes = await AgentToolExecutor.executeAutonomousBackendPipeline(cPipe.id);
    const pipeEmails = transportCalls.filter((c) => c.html.includes(cPipe.complaint_id));

    assert(
      p1.eventKind === 'ASSIGNED_DEPARTMENT' &&
        p2.eventKind === 'RESOLVED' &&
        p3.eventKind === 'INFO_REQUESTED' &&
        p4.eventKind === 'ESCALATED' &&
        transportCalls.length === 5 &&
        pipeRes.assignment.success &&
        pipeEmails.length === 1 &&
        pipeEmails[0].html.includes(deptSwm.name),
      'Priority order selects single highest-priority citizen event per change (including autonomous pipeline)'
    );

    // -------------------------------------------------------------------------
    // TEST 2: Sensitive & Identity-Hiding Neutral Wording + Redaction
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 2: Sensitive & Identity-Hiding Redaction Across Task-5 Events');
    const cSens = await makeCase({ status: 'HUMAN_REVIEW_REQUIRED', sensitive: true, category: 'Illegal Dumping / Harassment', description: 'SENSITIVE_WHISTLEBLOWER_SECRET_TEXT_999' });
    const cIdent = await makeCase({ status: 'HUMAN_REVIEW_REQUIRED', identityHiding: true, category: 'Bribery / Misconduct', description: 'IDENTITY_HIDDEN_SECRET_TEXT_888' });
    transportCalls = [];

    await EmailService.notifyCitizenStatusChange({
      complaintId: cSens.id,
      fromStatus: 'HUMAN_REVIEW_REQUIRED',
      toStatus: 'TRIAGED',
      historyId: 'sens-assign-1',
      departmentChanged: true,
      targetDepartmentId: deptSwm.id,
      targetDepartmentName: 'Solid Waste Management',
    });
    await EmailService.notifyCitizenStatusChange({
      complaintId: cSens.id,
      fromStatus: 'TRIAGED',
      toStatus: 'WAITING_FOR_CITIZEN_INFORMATION',
      historyId: 'sens-info-1',
    });
    await EmailService.notifyCitizenStatusChange({
      complaintId: cIdent.id,
      fromStatus: 'TRIAGED',
      toStatus: 'ESCALATED',
      historyId: 'ident-esc-1',
    });
    await EmailService.notifyCitizenStatusChange({
      complaintId: cIdent.id,
      fromStatus: 'HUMAN_REVIEW_REQUIRED',
      toStatus: 'TRIAGED',
      historyId: 'ident-assign-1',
      departmentChanged: true,
      targetDepartmentId: deptPwd.id,
      targetDepartmentName: 'Public Works Department',
    });

    const allRedactedClean =
      transportCalls.length === 4 &&
      transportCalls.every(
        (m) =>
          m.to === citEmail &&
          !m.cc &&
          !m.bcc &&
          !m.html.includes('Illegal Dumping') &&
          !m.html.includes('Bribery') &&
          !m.html.includes('Solid Waste Management') &&
          !m.html.includes('Public Works Department') &&
          !m.html.includes('SENSITIVE_WHISTLEBLOWER_SECRET_TEXT_999') &&
          !m.html.includes('IDENTITY_HIDDEN_SECRET_TEXT_888') &&
          !m.html.includes('Meera Joshi') &&
          !/confidential|गोपनीय/i.test(m.html)
      ) &&
      transportCalls[0].html.includes('appropriate team') &&
      transportCalls[3].html.includes('appropriate team');

    assert(allRedactedClean, 'Sensitive & identity-hiding Task-5 emails omit category, department, description, citizen name, and confidential/गोपनीय');

    // -------------------------------------------------------------------------
    // TEST 3: Localization EN / MR / HI / Fallback + Fixed Hindi जनसहायक Spelling
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 3: EN / MR / HI / Fallback + Fixed जनसहायक Spelling');
    const cEn = await makeCase({ language: 'en' });
    const cMr = await makeCase({ language: 'mr' });
    const cHi = await makeCase({ language: 'hi' });
    const cFb = await makeCase({ language: 'fr' });
    transportCalls = [];

    for (const [idx, cLang] of [cEn, cMr, cHi, cFb].entries()) {
      await EmailService.notifyCitizenStatusChange({
        complaintId: cLang.id,
        fromStatus: 'REGISTERED',
        toStatus: 'TRIAGED',
        historyId: `loc-a-${idx}`,
        departmentChanged: true,
        targetDepartmentId: deptWtr.id,
        targetDepartmentName: deptWtr.name,
      });
      await EmailService.notifyCitizenStatusChange({
        complaintId: cLang.id,
        fromStatus: 'TRIAGED',
        toStatus: 'WAITING_FOR_CITIZEN_INFORMATION',
        historyId: `loc-i-${idx}`,
      });
      await EmailService.notifyCitizenStatusChange({
        complaintId: cLang.id,
        fromStatus: 'TRIAGED',
        toStatus: 'ESCALATED',
        historyId: `loc-e-${idx}`,
      });
    }

    const [enA, enI, enE, mrA, mrI, mrE, hiA, hiI, hiE, fbA, fbI, fbE] = transportCalls;
    const noReplyPromise = [enI, mrI, hiI, fbI].every(
      (m) => !/reply to this email|upload form|submit your reply below|फॉर्म अपलोड/i.test(m.html)
    );
    const expectedHiFooter = 'यह जनसहायक AI की ओर से स्वचालित स्थिति सूचना है।';
    const hindiFixedOk =
      CITIZEN_STATUS_CHANGE_COPY.hi.footerNote === expectedHiFooter &&
      CITIZEN_RECEIVED_EMAIL_COPY.hi.footerNote.includes('जनसहायक') &&
      !CITIZEN_RECEIVED_EMAIL_COPY.hi.footerNote.includes('जनसहाय्यक') &&
      hiA.html.includes(expectedHiFooter) &&
      hiI.html.includes(expectedHiFooter) &&
      hiE.html.includes(expectedHiFooter);

    assert(
      enA.html.includes('Assigned to department') &&
        enI.html.includes('More information needed') &&
        enE.html.includes('Escalated for faster attention') &&
        mrA.html.includes('विभागाकडे सोपवली') &&
        mrI.html.includes('अधिक माहिती आवश्यक') &&
        mrE.html.includes('त्वरित कार्यवाहीसाठी') &&
        hiA.html.includes('विभाग को सौंपा गया') &&
        hiI.html.includes('अधिक जानकारी आवश्यक') &&
        hiE.html.includes('त्वरित कार्रवाई') &&
        fbA.html.includes('Assigned to department') &&
        fbI.html.includes('More information needed') &&
        fbE.html.includes('Escalated for faster attention') &&
        noReplyPromise &&
        hindiFixedOk,
      'All 3 events localize cleanly across EN/MR/HI/fallback, promise no non-existent reply form, and fix Hindi जनसहायक spelling'
    );

    // -------------------------------------------------------------------------
    // TEST 4: Concurrent/Repeat Idempotency & Multi-Level SLA Escalation
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 4: Concurrency, Repeats & Multi-Level SLA Escalation');
    const cConc = await makeCase({ status: 'REGISTERED', departmentId: deptSwm.id });
    transportCalls = [];
    transportHandler = async (payload) => {
      transportCalls.push(payload);
      await new Promise((r) => setTimeout(r, 30));
      return { ok: true, messageId: `mock-conc-t5-${transportCalls.length}` };
    };
    const [ca1, ca2] = await Promise.all([
      EmailService.notifyCitizenStatusChange({
        complaintId: cConc.id,
        fromStatus: 'REGISTERED',
        toStatus: 'TRIAGED',
        historyId: 'conc-dept-1',
        departmentChanged: true,
        targetDepartmentId: deptPwd.id,
        targetDepartmentName: deptPwd.name,
      }),
      EmailService.notifyCitizenStatusChange({
        complaintId: cConc.id,
        fromStatus: 'REGISTERED',
        toStatus: 'TRIAGED',
        historyId: 'conc-dept-1',
        departmentChanged: true,
        targetDepartmentId: deptPwd.id,
        targetDepartmentName: deptPwd.name,
      }),
    ]);
    const [ci1, ci2] = await Promise.all([
      EmailService.notifyCitizenStatusChange({ complaintId: cConc.id, fromStatus: 'TRIAGED', toStatus: 'WAITING_FOR_CITIZEN_INFORMATION', historyId: 'conc-info-1' }),
      EmailService.notifyCitizenStatusChange({ complaintId: cConc.id, fromStatus: 'TRIAGED', toStatus: 'WAITING_FOR_CITIZEN_INFORMATION', historyId: 'conc-info-1' }),
    ]);
    const [ce1, ce2] = await Promise.all([
      EmailService.notifyCitizenStatusChange({ complaintId: cConc.id, fromStatus: 'TRIAGED', toStatus: 'ESCALATED', historyId: 'conc-esc-1' }),
      EmailService.notifyCitizenStatusChange({ complaintId: cConc.id, fromStatus: 'TRIAGED', toStatus: 'ESCALATED', historyId: 'conc-esc-1' }),
    ]);
    transportHandler = origHandler;

    // Now test SLA escalation progression: HIGH (>=75% elapsed) -> repeat (0 new) -> BREACHED (>100%)
    // Mark seeded complaints resolved briefly or target via high-risk SLA deadline on a dedicated case
    const totalActiveSlaDeadline = new Date(Date.now() + 2 * 3600 * 1000); //Created just now? Set created_at 40h ago!
    const cSla = await libPrisma.complaint.create({
      data: {
        complaint_id: 'MH-MC-2026-T5SLA',
        citizen_id: citizen.id,
        original_text: 'SLA escalation test complaint',
        language: 'en',
        category: 'Water Supply',
        description: 'SLA escalation test complaint',
        location: 'Ward 5',
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'WORK_ASSIGNED',
        department_id: deptWtr.id,
        zone_id: zone1?.id || null,
        created_at: new Date(Date.now() - 40 * 3600 * 1000),
        sla_deadline: totalActiveSlaDeadline, // ~95% elapsed -> HIGH risk
      },
    });
    const preSlaCalls = transportCalls.length;
    await SlaRiskService.runMonitoringCycle('MANUAL', deptWtr.id);
    const afterSla1 = transportCalls.slice(preSlaCalls).filter((m) => m.html.includes('MH-MC-2026-T5SLA'));
    await SlaRiskService.runMonitoringCycle('MANUAL', deptWtr.id);
    const afterSla2 = transportCalls.slice(preSlaCalls).filter((m) => m.html.includes('MH-MC-2026-T5SLA'));
    // Advance deadline into the past so it breaches -> genuine new escalation level!
    await libPrisma.complaint.update({
      where: { id: cSla.id },
      data: { sla_deadline: new Date(Date.now() - 2 * 3600 * 1000) },
    });
    await SlaRiskService.runMonitoringCycle('MANUAL', deptWtr.id);
    const afterSla3 = transportCalls.slice(preSlaCalls).filter((m) => m.html.includes('MH-MC-2026-T5SLA'));

    assert(
      [ca1, ca2].filter((r) => !r.deduplicated && r.status === 'SENT').length === 1 &&
        [ci1, ci2].filter((r) => !r.deduplicated && r.status === 'SENT').length === 1 &&
        [ce1, ce2].filter((r) => !r.deduplicated && r.status === 'SENT').length === 1 &&
        afterSla1.length === 1 &&
        afterSla2.length === 1 &&
        afterSla3.length === 2,
      'Concurrent calls send 1 email each; SLA monitoring sends 1 HIGH escalation, 0 on repeat, and 1 new BREACHED escalation'
    );

    // -------------------------------------------------------------------------
    // TEST 5: HTTP End-to-End Across All Routes + Creation Suppression + Retry
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 5: Isolated Next.js HTTP Workflows, Creation Suppression & Retry');
    const port = 3099;
    const baseUrl = `http://127.0.0.1:${port}`;
    serverChild = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '-p', String(port)], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        PORT: String(port),
        DATABASE_URL: dbCtx.dbUrl,
        USE_MOCK_AI: 'true',
        AI_PROVIDER_MODE: 'mock',
        DEMO_MODE: 'true',
        SESSION_SECRET: 'test-citizen-events-t5-secret',
        EMAIL_MODE: 'simulated',
        ADMIN_NOTIFICATION_EMAIL: adminNotifEmail,
        APP_BASE_URL: baseUrl,
      },
      stdio: 'ignore',
    });

    let serverReady = false;
    for (let i = 0; i < 45; i++) {
      try {
        const res = await httpRequest(`${baseUrl}/api/departments`);
        if (res.statusCode && res.statusCode < 500) {
          serverReady = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 1000));
    }
    assert(serverReady, `Isolated Next.js server ready on port ${port}`);

    const rCitLogin = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: citEmail, password: pass });
    const citCookie = (rCitLogin.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    const rAdmLogin = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: adminLoginEmail, password: pass });
    const admCookie = (rAdmLogin.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');

    // 5a: Creation via CaseOrchestrator (/api/complaints/register-confirmed) produces receipt only, 0 ASSIGNED_DEPARTMENT emails
    const cMasterRoutine = await libPrisma.grievanceCategoryMaster.findFirst({ where: { sensitive: false, identity_hiding: false } });
    const rHttpCreate = await httpRequest(
      `${baseUrl}/api/complaints/register-confirmed`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        citizenId: citizen.id,
        confirmedCategory: cMasterRoutine?.category || 'Water Supply',
        confirmedSubcategory: cMasterRoutine?.subcategory || 'Pipe Leakage',
        confirmedDescription: 'Creation suppression check leaking valve in Ward 4',
        confirmedLocation: 'Ward 4',
        confirmedUrgency: 'HIGH',
        confirmedDepartmentId: deptWtr.id,
        confirmedZoneId: zone1?.id,
        originalText: 'Creation suppression check leaking valve in Ward 4',
        language: 'en',
        estimatedCost: 5000,
        requiresFieldWork: true,
        aiExtractedJson: { confidence: 0.94, provider_mode: 'MOCK_EXPLICIT', is_mock: true, model_used: 'mock-deterministic-v1' },
      }
    );
    const createdComp = rHttpCreate.json?.complaint;
    const creationAssignLogs = await libPrisma.emailNotificationLog.count({
      where: { complaint_id: createdComp?.id || '', idempotency_key: { startsWith: 'ASSIGNED_DEPARTMENT:' } },
    });
    const creationReceipts = await libPrisma.emailNotificationLog.count({
      where: { complaint_id: createdComp?.id || '', notification_type: 'COMPLAINT_RECEIVED_CITIZEN' },
    });
    assert(
      rHttpCreate.statusCode === 200 && creationReceipts === 1 && creationAssignLogs === 0,
      'Creation via CaseOrchestrator emits 1 receipt and ZERO extra ASSIGNED_DEPARTMENT emails'
    );

    // 5b: Create clean unassigned complaint via POST /api/complaints (no officer yet) ->
    // First assignment (PUT / POST /assign) sends 1 ASSIGNED_DEPARTMENT;
    // Officer swap inside SAME dept sends 0;
    // Department change (WTR -> SWM) sends 1 new ASSIGNED_DEPARTMENT;
    // Follow-up officer assignment in SWM sends 0!
    const rPlainCreate = await httpRequest(
      `${baseUrl}/api/complaints`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        original_text: 'POST complaints unassigned flow for dept test',
        category: 'Water Supply',
        description: 'POST complaints unassigned flow for dept test',
        location: 'Ward 4 Tank',
        department_id: deptWtr.id,
        zone_id: zone1?.id,
        language: 'en',
      }
    );
    const cidFlow = rPlainCreate.json?.complaint?.id;

    const rFirstAssign = await httpRequest(
      `${baseUrl}/api/complaints/${cidFlow}/assign`,
      { method: 'POST', headers: { Cookie: admCookie } },
      { officer_id: offWtrA.id, notes: 'First WTR officer assignment' }
    );
    const afterFirstLogs = await libPrisma.emailNotificationLog.findMany({
      where: { complaint_id: cidFlow, notification_type: 'COMPLAINT_STATUS_CITIZEN' },
    });

    const rSameDeptSwap = await httpRequest(
      `${baseUrl}/api/complaints/${cidFlow}/assign`,
      { method: 'POST', headers: { Cookie: admCookie } },
      { officer_id: offWtrB.id, notes: 'Swap to Officer Beta inside WTR' }
    );
    const afterSwapLogs = await libPrisma.emailNotificationLog.findMany({
      where: { complaint_id: cidFlow, notification_type: 'COMPLAINT_STATUS_CITIZEN' },
    });

    const rDiffDept = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'PUT', headers: { Cookie: admCookie } },
      { id: cidFlow, department_id: deptSwm.id, stage: 'in_progress' }
    );
    const afterDiffDeptLogs = await libPrisma.emailNotificationLog.findMany({
      where: { complaint_id: cidFlow, notification_type: 'COMPLAINT_STATUS_CITIZEN' },
      orderBy: { created_at: 'asc' },
    });

    if (offSwm) {
      await httpRequest(
        `${baseUrl}/api/complaints/${cidFlow}/assign`,
        { method: 'POST', headers: { Cookie: admCookie } },
        { officer_id: offSwm.id, notes: 'Assign SWM officer inside already-assigned SWM dept' }
      );
    }
    const afterSwmOffLogs = await libPrisma.emailNotificationLog.findMany({
      where: { complaint_id: cidFlow, notification_type: 'COMPLAINT_STATUS_CITIZEN' },
    });

    assert(
      rFirstAssign.statusCode === 200 &&
        afterFirstLogs.length === 1 &&
        afterFirstLogs[0].idempotency_key.startsWith(`ASSIGNED_DEPARTMENT:${cidFlow}:`) &&
        String(afterFirstLogs[0].html_preview || '').includes(deptWtr.name) &&
        !String(afterFirstLogs[0].html_preview || '').includes('Officer Alpha WTR') &&
        rSameDeptSwap.statusCode === 200 &&
        afterSwapLogs.length === 1 &&
        rDiffDept.statusCode === 200 &&
        afterDiffDeptLogs.length === 2 &&
        afterDiffDeptLogs[1].idempotency_key.startsWith(`ASSIGNED_DEPARTMENT:${cidFlow}:${deptSwm.id}:`) &&
        String(afterDiffDeptLogs[1].html_preview || '').includes(deptSwm.name) &&
        afterSwmOffLogs.length === 2,
      'First assignment sends 1 ASSIGNED_DEPARTMENT; same-dept officer swap sends 0; new dept + in_progress sends 1; officer inside new dept sends 0'
    );

    // 5c: Human Review REQUEST_INFO & ESCALATE over HTTP + IN_APP/webhook check
    const hrTask = await libPrisma.humanReview.create({
      data: { complaint_id: cidFlow, review_reason: 'Test T5 review', status: 'PENDING' },
    });
    const rHrInfo = await httpRequest(
      `${baseUrl}/api/human-review/${hrTask.id}/action`,
      { method: 'POST', headers: { Cookie: admCookie } },
      { action: 'REQUEST_INFO', citizen_question: 'STAFF_SECRET_QUESTION_777' }
    );
    const hrTask2 = await libPrisma.humanReview.create({
      data: { complaint_id: cidFlow, review_reason: 'Test T5 escalate', status: 'PENDING' },
    });
    const rHrEsc = await httpRequest(
      `${baseUrl}/api/human-review/${hrTask2.id}/action`,
      { method: 'POST', headers: { Cookie: admCookie } },
      { action: 'ESCALATE', recommendation: 'STAFF_ESCALATION_NOTE_888' }
    );
    const hrLogs = await libPrisma.emailNotificationLog.findMany({
      where: { complaint_id: cidFlow, notification_type: 'COMPLAINT_STATUS_CITIZEN' },
      orderBy: { created_at: 'asc' },
    });
    const inAppInfo = await libPrisma.notification.count({ where: { complaint_id: cidFlow, channel: 'IN_APP' } });
    const whCreationCount = await libPrisma.agentToolExecutionLog.count({ where: { complaint_id: cidFlow, tool_name: 'tool_dispatch_webhook' } });

    assert(
      rHrInfo.statusCode === 200 &&
        rHrEsc.statusCode === 200 &&
        hrLogs.length === 4 &&
        hrLogs[2].idempotency_key.startsWith(`INFO_REQUESTED:${cidFlow}:`) &&
        !String(hrLogs[2].html_preview || '').includes('STAFF_SECRET_QUESTION_777') &&
        hrLogs[3].idempotency_key.startsWith(`ESCALATED:${cidFlow}:`) &&
        !String(hrLogs[3].html_preview || '').includes('STAFF_ESCALATION_NOTE_888') &&
        !String(hrLogs[3].html_preview || '').includes('Chief Admin T5') &&
        inAppInfo >= 2 &&
        whCreationCount >= 1,
      'HTTP human-review REQUEST_INFO & ESCALATE send 1 email each without staff free text or officer names, preserving IN_APP & webhooks'
    );

    // 5d: Delivery failure in ControlledToolActions.createEscalation keeps ESCALATED status saved & retries once cleanly
    const cFail = await makeCase({ status: 'WORK_ASSIGNED' });
    transportCalls = [];
    transportHandler = async (payload) => {
      transportCalls.push(payload);
      return { ok: false, error: `Simulated SMTP outage pass=${smtpSecret}` };
    };
    const escFailTool = await ControlledToolActions.createEscalation(
      { complaintId: cFail.id, reason: 'Urgent main break' },
      { actorId: adminUser.id, actorRole: 'ADMIN' }
    );
    const failedEscLog = await libPrisma.emailNotificationLog.findFirst({
      where: { complaint_id: cFail.id, idempotency_key: { startsWith: `ESCALATED:${cFail.id}:` } },
    });
    const dbAfterEscFail = await libPrisma.complaint.findUnique({ where: { id: cFail.id } });
    transportCalls = [];
    transportHandler = origHandler;
    const retry1 = await EmailService.retryEmailByLogId(failedEscLog.id);
    const retry2 = await EmailService.retryEmailByLogId(failedEscLog.id);

    assert(
      escFailTool.success &&
        dbAfterEscFail.status === 'ESCALATED' &&
        failedEscLog.status === 'FAILED' &&
        !String(failedEscLog.error_message || '').includes(smtpSecret) &&
        retry1.status === 'SENT' &&
        retry2.deduplicated === true &&
        transportCalls.length === 1 &&
        transportCalls[0].to === citEmail,
      'Failure keeps complaint ESCALATED, scrubs SMTP secret from error_message, and retries once cleanly'
    );

    console.log(`\n📊 Task 5 Citizen Event Email Suite: ${passed} Passed, ${failed} Failed`);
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
