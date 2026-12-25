// JanSahayak AI - Task 4 Citizen Status Change Email Suite
// Verifies COMPLAINT_STATUS_CITIZEN across real visible status transitions, internal-only skips,
// creation-burst prevention across all 3 paths, confirm/dispute cycles, concurrent idempotency,
// neutral sensitive wording (Task 3 + Task 4), MR/HI/EN localization, retry recovery, and IN_APP/webhook preservation.
// Isolated temp SQLite DB + fake SMTP transport only (zero live emails, zero dev.db mutation).

const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-citizen-status-db-');

async function run() {
  console.log('📧 Starting Task 4 Citizen Status Change Email Tests...\n');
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
    libCtx = compileLibToTemp('jansahayak-citizen-status-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { EmailService } = require(path.join(outDir, 'src/lib/services/email-service.js'));
    const { ControlledToolActions } = require(path.join(outDir, 'src/lib/services/tool-actions.js'));

    let transportCalls = [];
    let transportHandler = async (payload) => {
      transportCalls.push(payload);
      return { ok: true, messageId: `mock-t4-${transportCalls.length}` };
    };
    EmailService.setSmtpTransportOverride((payload) => transportHandler(payload));

    const pass = 'Task4Status#2026';
    const citEmail = 'citizen.status.t4@nagarpalika-test.com';
    const adminNotifEmail = 'main.admin.t4@nagarpalika-test.com';
    const supEmail = 'sup.t4@jansahayak.gov.in';
    const offEmail = 'field.t4@jansahayak.gov.in';
    const smtpSecret = 'TOP_SECRET_TASK4_SMTP_PASS';

    process.env.EMAIL_MODE = 'real';
    process.env.ADMIN_NOTIFICATION_EMAIL = adminNotifEmail;
    process.env.APP_BASE_URL = 'http://127.0.0.1:3098';
    process.env.SMTP_HOST = 'smtp.test.invalid';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'mailer@nagarpalika-test.com';
    process.env.SMTP_PASS = smtpSecret;
    process.env.EMAIL_FROM = 'JanSahayak <mailer@nagarpalika-test.com>';

    const citizen = await libPrisma.user.upsert({
      where: { email: citEmail },
      update: { password_hash: hashPassword(pass), role: 'CITIZEN', name: 'Kavita Sawant', phone: '9822556677' },
      create: { name: 'Kavita Sawant', email: citEmail, phone: '9822556677', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    const supUser = await libPrisma.user.upsert({
      where: { email: supEmail },
      update: { password_hash: hashPassword(pass), role: 'DEPARTMENT_SUPERVISOR', name: 'Prakash Supervisor' },
      create: { name: 'Prakash Supervisor', email: supEmail, role: 'DEPARTMENT_SUPERVISOR', password_hash: hashPassword(pass) },
    });
    const fieldUser = await libPrisma.user.upsert({
      where: { email: offEmail },
      update: { password_hash: hashPassword(pass), role: 'FIELD_OFFICER', name: 'Rohan Field Engineer' },
      create: { name: 'Rohan Field Engineer', email: offEmail, role: 'FIELD_OFFICER', password_hash: hashPassword(pass) },
    });
    const synthCitizen = await libPrisma.user.upsert({
      where: { email: 'citizen@jansahayak.gov.in' },
      update: { role: 'CITIZEN', password_hash: hashPassword(pass) },
      create: { name: 'Demo Citizen', email: 'citizen@jansahayak.gov.in', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });

    const deptWtr = await libPrisma.department.findFirst({ where: { code: 'WTR' } });
    const deptSwm = await libPrisma.department.findFirst({ where: { code: 'SWM' } });
    const zone1 = await libPrisma.departmentZone.findFirst({ where: { department_id: deptWtr.id } });

    await libPrisma.department.updateMany({
      data: { officer_email: null, verified_at: null, verification_token_hash: null, token_expires_at: null },
    });
    await libPrisma.officer.updateMany({
      data: { configured_email: null, verified_at: null, verification_token_hash: null, token_expires_at: null },
    });

    let complaintSeq = 0;
    async function makeCase(opts = {}) {
      const tok = opts.token || `MH-MC-2026-T4${String(++complaintSeq).padStart(4, '0')}`;
      return libPrisma.complaint.create({
        data: {
          complaint_id: tok,
          citizen_id: opts.citizenId || citizen.id,
          original_text: opts.description || 'SECRET_STATUS_DESC water valve broken near Kavita Sawant house',
          language: opts.language ?? 'en',
          category: opts.category || 'Water Supply',
          description: opts.description || 'SECRET_STATUS_DESC water valve broken near Kavita Sawant house',
          location: 'Ward 6 Street 4',
          urgency: 'HIGH',
          priority: 'HIGH',
          status: opts.status || 'REGISTERED',
          department_id: opts.departmentId || deptWtr.id,
          zone_id: zone1?.id || null,
          sensitive_flag: Boolean(opts.sensitive),
          identity_protection_flag: Boolean(opts.identityHiding),
          sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
        },
      });
    }

    // -------------------------------------------------------------------------
    // TEST 1: Citizen-facing vs Internal-only / Same-label / Task-5 Transitions
    // -------------------------------------------------------------------------
    console.log('📋 Test 1: Citizen-Facing vs Internal-Only & Same-Label Transitions');
    const c1 = await makeCase({ status: 'REGISTERED' });
    transportCalls = [];

    const rTriage = await EmailService.notifyCitizenStatusChange({
      complaintId: c1.id,
      fromStatus: 'REGISTERED',
      toStatus: 'TRIAGED',
      historyId: 'hist-1',
    });
    // Internal-only transitions within IN_PROGRESS must send 0 emails
    const rInsp = await EmailService.notifyCitizenStatusChange({ complaintId: c1.id, fromStatus: 'TRIAGED', toStatus: 'INSPECTION_PENDING', historyId: 'hist-2' });
    const rPlan = await EmailService.notifyCitizenStatusChange({ complaintId: c1.id, fromStatus: 'INSPECTION_PENDING', toStatus: 'ACTION_PLANNED', historyId: 'hist-3' });
    const rAppr = await EmailService.notifyCitizenStatusChange({ complaintId: c1.id, fromStatus: 'ACTION_PLANNED', toStatus: 'APPROVAL_PENDING', historyId: 'hist-4' });
    const rWork = await EmailService.notifyCitizenStatusChange({ complaintId: c1.id, fromStatus: 'APPROVAL_PENDING', toStatus: 'WORK_ASSIGNED', historyId: 'hist-5' });
    const rVerif = await EmailService.notifyCitizenStatusChange({ complaintId: c1.id, fromStatus: 'WORK_ASSIGNED', toStatus: 'VERIFICATION_PENDING', historyId: 'hist-6' });
    const rHrTri = await EmailService.notifyCitizenStatusChange({ complaintId: c1.id, fromStatus: 'HUMAN_REVIEW_REQUIRED', toStatus: 'TRIAGED', historyId: 'hist-6b' });
    // Officer change inside same department (without departmentChanged) sends 0 emails;
    // departmentChanged / INFO_REQUESTED / ESCALATED send 1 email each with strict privacy rules
    const rAssignSameDept = await EmailService.notifyCitizenStatusChange({ complaintId: c1.id, fromStatus: 'TRIAGED', toStatus: 'ASSIGNED', historyId: 'hist-t5a' });
    const rAssignDept = await EmailService.notifyCitizenStatusChange({
      complaintId: c1.id,
      fromStatus: 'TRIAGED',
      toStatus: 'ASSIGNED',
      historyId: 'hist-t5a-dept',
      departmentChanged: true,
      targetDepartmentId: deptSwm.id,
      targetDepartmentName: deptSwm.name,
    });
    const rInfo = await EmailService.notifyCitizenStatusChange({ complaintId: c1.id, fromStatus: 'TRIAGED', toStatus: 'WAITING_FOR_CITIZEN_INFORMATION', historyId: 'hist-t5b' });
    const rEsc = await EmailService.notifyCitizenStatusChange({ complaintId: c1.id, fromStatus: 'WORK_ASSIGNED', toStatus: 'ESCALATED', historyId: 'hist-t5c' });
    // Resolution Reported -> Citizen Notified same visible bucket ('RESOLVED') must only send ONCE on the first entry
    const rResRep = await EmailService.notifyCitizenStatusChange({ complaintId: c1.id, fromStatus: 'WORK_ASSIGNED', toStatus: 'RESOLUTION_REPORTED', historyId: 'hist-7' });
    const rCitNot = await EmailService.notifyCitizenStatusChange({ complaintId: c1.id, fromStatus: 'RESOLUTION_REPORTED', toStatus: 'CITIZEN_NOTIFIED', historyId: 'hist-8' });
    // Reopened -> Closed -> Rejected
    const rReopen = await EmailService.notifyCitizenStatusChange({ complaintId: c1.id, fromStatus: 'CITIZEN_NOTIFIED', toStatus: 'REOPENED', historyId: 'hist-9' });
    const rClosed = await EmailService.notifyCitizenStatusChange({ complaintId: c1.id, fromStatus: 'CITIZEN_NOTIFIED', toStatus: 'CLOSED', historyId: 'hist-10' });
    const rSameClosed = await EmailService.notifyCitizenStatusChange({ complaintId: c1.id, fromStatus: 'CLOSED', toStatus: 'CLOSED', historyId: 'hist-10b' });
    const rCanc = await EmailService.notifyCitizenStatusChange({ complaintId: c1.id, fromStatus: 'TRIAGED', toStatus: 'CANCELLED_WITH_REASON', historyId: 'hist-11' });

    assert(
      rTriage.status === 'SENT' &&
        rInsp.status === 'SKIPPED_INTERNAL' &&
        rPlan.status === 'SKIPPED_INTERNAL' &&
        rAppr.status === 'SKIPPED_INTERNAL' &&
        rWork.status === 'SKIPPED_INTERNAL' &&
        rVerif.status === 'SKIPPED_INTERNAL' &&
        rHrTri.status === 'SKIPPED_INTERNAL' &&
        rAssignSameDept.status === 'SKIPPED_INTERNAL' &&
        rAssignDept.status === 'SENT' &&
        rAssignDept.eventKind === 'ASSIGNED_DEPARTMENT' &&
        rInfo.status === 'SENT' &&
        rInfo.eventKind === 'INFO_REQUESTED' &&
        rEsc.status === 'SENT' &&
        rEsc.eventKind === 'ESCALATED' &&
        rResRep.status === 'SENT' &&
        rCitNot.status === 'SKIPPED_INTERNAL' &&
        rReopen.status === 'SENT' &&
        rClosed.status === 'SENT' &&
        rSameClosed.status === 'SKIPPED_INTERNAL' &&
        rCanc.status === 'SENT' &&
        transportCalls.length === 8 &&
        transportCalls.every((m) => m.to === citEmail && !m.cc && !m.bcc),
      'Only citizen-facing visible transitions + Task-5 events send 1 solo email each (8 sent, all strictly to filing citizen with no CC/BCC); internal, same-dept officer change, and same-label transitions send 0'
    );

    const [mProg, mAssignDept, mInfo, mEsc, mRes, mReop, mClos, mCanc] = transportCalls;
    assert(
      !mProg.cc &&
        mProg.html.includes('In progress') &&
        mAssignDept.html.includes('Assigned to department') &&
        mAssignDept.html.includes(deptSwm.name) &&
        mAssignDept.html.includes(`/g/${c1.id}`) &&
        !mAssignDept.html.includes('Rohan Field Engineer') &&
        mInfo.html.includes('More information needed') &&
        mInfo.html.includes(`/g/${c1.id}`) &&
        !mInfo.html.includes('Prakash Supervisor') &&
        !mInfo.html.includes('SECRET_STATUS_DESC') &&
        mEsc.html.includes('Escalated for faster attention') &&
        mEsc.html.includes(`/g/${c1.id}`) &&
        !mEsc.html.includes('Prakash Supervisor') &&
        mRes.html.includes('Resolved, awaiting your confirmation') &&
        mRes.html.includes('confirm or dispute') &&
        mRes.html.includes(`/g/${c1.id}`) &&
        mReop.html.includes('Reopened') &&
        mClos.html.includes('Closed') &&
        mCanc.html.includes('Closed without action'),
      'Each visible status + Task-5 email carries plain wording, /g/<id> link, no officer/staff free text, and no CC'
    );

    // -------------------------------------------------------------------------
    // TEST 2: Repeat & Concurrent Calls -> Strictly ONE Email; Later Cycle -> New Email
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 2: Concurrent/Repeat Idempotency & Resolved -> Reopened -> Resolved Again');
    const cConc = await makeCase({ status: 'WORK_ASSIGNED' });
    transportCalls = [];
    let slowCount = 0;
    const origH = transportHandler;
    transportHandler = async (payload) => {
      slowCount++;
      transportCalls.push(payload);
      await new Promise((r) => setTimeout(r, 35));
      return { ok: true, messageId: `mock-conc-${slowCount}` };
    };
    const [concA, concB] = await Promise.all([
      EmailService.notifyCitizenStatusChange({ complaintId: cConc.id, fromStatus: 'WORK_ASSIGNED', toStatus: 'CITIZEN_NOTIFIED', historyId: 'hist-cycle-1' }),
      EmailService.notifyCitizenStatusChange({ complaintId: cConc.id, fromStatus: 'WORK_ASSIGNED', toStatus: 'CITIZEN_NOTIFIED', historyId: 'hist-cycle-1' }),
    ]);
    const repeatSameHist = await EmailService.notifyCitizenStatusChange({
      complaintId: cConc.id,
      fromStatus: 'WORK_ASSIGNED',
      toStatus: 'CITIZEN_NOTIFIED',
      historyId: 'hist-cycle-1',
    });
    transportHandler = origH;

    // Now reopen, then resolve again with new historyId
    await EmailService.notifyCitizenStatusChange({ complaintId: cConc.id, fromStatus: 'CITIZEN_NOTIFIED', toStatus: 'REOPENED', historyId: 'hist-cycle-2' });
    await EmailService.notifyCitizenStatusChange({ complaintId: cConc.id, fromStatus: 'REOPENED', toStatus: 'CITIZEN_NOTIFIED', historyId: 'hist-cycle-3' });
    assert(
      (concA.status === 'SENT' || concB.status === 'SENT') &&
        (concA.deduplicated || concB.deduplicated) &&
        repeatSameHist.deduplicated === true &&
        transportCalls.length === 3,
      'Concurrent/repeat same transition sends 1 email; resolved -> reopened -> resolved again sends 3 emails total'
    );

    // -------------------------------------------------------------------------
    // TEST 3: Sensitive & Identity-Hiding Neutral Wording (Task 3 + Task 4) & No Leaks
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 3: Sensitive & Identity-Hiding Neutral Wording (Task 3 + Task 4) & Leak Checks');
    const cSens = await makeCase({
      category: 'Bribery & Harassment Vigilance',
      description: 'SENSITIVE_RAW_TEXT Kavita Sawant accused Rohan Field Engineer',
      sensitive: true,
      status: 'HUMAN_REVIEW_REQUIRED',
    });
    const cIdHide = await makeCase({
      category: 'Whistleblower Safety Complaint',
      description: 'ID_HIDE_RAW_TEXT whistleblower evidence',
      identityHiding: true,
      status: 'REGISTERED',
    });
    transportCalls = [];
    await EmailService.notifyComplaintReceivedCitizen(cSens.id);
    await EmailService.notifyCitizenStatusChange({ complaintId: cSens.id, fromStatus: 'CITIZEN_NOTIFIED', toStatus: 'HUMAN_REVIEW_REQUIRED', historyId: 'sens-dispute-h1' });
    await EmailService.notifyCitizenStatusChange({ complaintId: cIdHide.id, fromStatus: 'REGISTERED', toStatus: 'CLOSED', historyId: 'idhide-h1' });

    const [sensRec, sensStat, idHideStat] = transportCalls;
    const allSensTexts = [sensRec.html, sensRec.subject, sensStat.html, sensStat.subject, idHideStat.html, idHideStat.subject].join('\n');
    assert(
      transportCalls.length === 3 &&
        sensRec.html.includes('In progress') &&
        !allSensTexts.toLowerCase().includes('confidential') &&
        !allSensTexts.includes('गोपनीय') &&
        !allSensTexts.includes('Bribery') &&
        !allSensTexts.includes('Whistleblower') &&
        !allSensTexts.includes('SENSITIVE_RAW_TEXT') &&
        !allSensTexts.includes('ID_HIDE_RAW_TEXT') &&
        !allSensTexts.includes('Rohan Field Engineer') &&
        !allSensTexts.includes('Kavita Sawant'),
      'Sensitive & identity-hiding emails (Task 3 & Task 4) omit category/description/officer/citizen-name and use neutral wording with zero "confidential"'
    );

    // Also test Marathi/Hindi/EN/fallback status emails + neutral sensitive labels in MR & HI
    const cMr = await makeCase({ language: 'mr', sensitive: true, status: 'HUMAN_REVIEW_REQUIRED' });
    const cHi = await makeCase({ language: 'hi', sensitive: true, status: 'HUMAN_REVIEW_REQUIRED' });
    const cFr = await makeCase({ language: 'fr', status: 'WORK_ASSIGNED' });
    transportCalls = [];
    await EmailService.notifyComplaintReceivedCitizen(cMr.id);
    await EmailService.notifyCitizenStatusChange({ complaintId: cMr.id, fromStatus: 'CITIZEN_NOTIFIED', toStatus: 'HUMAN_REVIEW_REQUIRED', historyId: 'mr-h1' });
    await EmailService.notifyComplaintReceivedCitizen(cHi.id);
    await EmailService.notifyCitizenStatusChange({ complaintId: cHi.id, fromStatus: 'CITIZEN_NOTIFIED', toStatus: 'HUMAN_REVIEW_REQUIRED', historyId: 'hi-h1' });
    await EmailService.notifyCitizenStatusChange({ complaintId: cFr.id, fromStatus: 'WORK_ASSIGNED', toStatus: 'CLOSED', historyId: 'fr-h1' });

    const [mrRec, mrStat, hiRec, hiStat, frStat] = transportCalls;
    assert(
      mrRec.html.includes('प्रगतीपथावर') &&
        mrStat.html.includes('तक्रार स्थिती अद्यतन') &&
        !mrRec.html.includes('गोपनीय') &&
        !mrStat.html.includes('गोपनीय') &&
        hiRec.html.includes('प्रगति में') &&
        hiStat.html.includes('शिकायत स्थिति अपडेट') &&
        !hiRec.html.includes('गोपनीय') &&
        !hiStat.html.includes('गोपनीय') &&
        frStat.html.includes('Closed'),
      'Marathi, Hindi, English & fallback status emails localize cleanly and omit गोपनीय on sensitive cases'
    );

    // Synthetic/missing citizen email skips with SKIPPED_NO_RECIPIENT on status change
    const cSynth = await makeCase({ citizenId: synthCitizen.id, status: 'WORK_ASSIGNED' });
    transportCalls = [];
    const rSynthStatus = await EmailService.notifyCitizenStatusChange({
      complaintId: cSynth.id,
      fromStatus: 'WORK_ASSIGNED',
      toStatus: 'CLOSED',
      historyId: 'synth-h1',
    });
    assert(
      rSynthStatus.status === 'SKIPPED_NO_RECIPIENT' && transportCalls.length === 0,
      'Synthetic citizen skips status email with SKIPPED_NO_RECIPIENT and zero sends'
    );

    // Test ControlledToolActions resolution report -> sends no resolution text or officer name
    const cTool = await makeCase({ status: 'WORK_ASSIGNED' });
    transportCalls = [];
    await ControlledToolActions.submitResolutionReport(
      { complaintId: cTool.id, actionsTaken: 'TOP_SECRET_RESOLUTION_WORK_NOTES replaced 2m valve' },
      { actorId: supUser.id, actorRole: 'DEPARTMENT_SUPERVISOR' }
    );
    const toolResMail = transportCalls.find((t) => t.to === citEmail);
    assert(
      Boolean(toolResMail) &&
        !toolResMail.html.includes('TOP_SECRET_RESOLUTION_WORK_NOTES') &&
        !toolResMail.html.includes('Prakash Supervisor'),
      'ControlledToolActions resolution status email withholds resolution notes and officer name'
    );

    // -------------------------------------------------------------------------
    // TEST 4: HTTP Tests — All 3 Creation Paths (0 status emails), Real Transitions, Dispute/Reopen, Failure & Retry, IN_APP & Webhooks
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 4: Isolated Next.js HTTP End-to-End Flow');
    const PORT = 3098;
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
          SESSION_SECRET: 'task4-citizen-status-secret',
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
    assert(ready, `Isolated Next.js server ready on port ${PORT}`);

    const loginCit = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: citEmail, password: pass });
    const citCookie = (loginCit.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    const loginSup = await httpRequest(`${baseUrl}/api/auth/login`, { method: 'POST' }, { email: supEmail, password: pass });
    const supCookie = (loginSup.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');

    // 4a: All 3 creation paths (including routine auto-resolved & sensitive) -> ZERO COMPLAINT_STATUS_CITIZEN emails
    const cMasterRoutine = await libPrisma.grievanceCategoryMaster.findFirst({ where: { auto_resolution_allowed: true, sensitive: false } });
    const rCreate1 = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'POST', headers: { Cookie: citCookie } },
      { title: 'T4 Creation 1', description: 'T4 creation 1 desc', category: 'water', department_id: deptWtr.id, ward_id: zone1?.id, location_text: 'W1', language: 'en' }
    );
    const rCreate2 = await httpRequest(
      `${baseUrl}/api/complaints`,
      { method: 'POST', headers: { Cookie: citCookie } },
      { original_text: 'T4 creation 2', category: 'Water Supply', description: 'T4 creation 2 desc', location: 'W2', department_id: deptWtr.id, zone_id: zone1?.id, language: 'mr' }
    );
    const rCreate3 = await httpRequest(
      `${baseUrl}/api/complaints/register-confirmed`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        citizenId: citizen.id,
        confirmedCategory: cMasterRoutine?.category || 'Streetlight Outage',
        confirmedSubcategory: cMasterRoutine?.subcategory || 'LED Off',
        confirmedDescription: 'Streetlight dark outside ward hall.',
        confirmedLocation: 'Ward Hall',
        confirmedUrgency: 'LOW',
        confirmedDepartmentId: deptSwm.id,
        confirmedZoneId: zone1?.id,
        originalText: 'Streetlight dark outside ward hall.',
        language: 'en',
        aiExtractedJson: { confidence: 0.96, provider_mode: 'MOCK_EXPLICIT', is_mock: true, model_used: 'mock-deterministic-v1' },
      }
    );

    const createdIds = [rCreate1.json?.id, rCreate2.json?.complaint?.id, rCreate3.json?.complaint?.id].filter(Boolean);
    const burstStatusCount = await libPrisma.emailNotificationLog.count({
      where: { complaint_id: { in: createdIds }, notification_type: 'COMPLAINT_STATUS_CITIZEN' },
    });
    const receiptCount = await libPrisma.emailNotificationLog.count({
      where: { complaint_id: { in: createdIds }, notification_type: 'COMPLAINT_RECEIVED_CITIZEN' },
    });
    assert(
      createdIds.length === 3 && burstStatusCount === 0 && receiptCount === 3,
      'All 3 submission paths produce 3 Task-3 receipts and ZERO COMPLAINT_STATUS_CITIZEN burst emails at creation'
    );

    // 4b: HTTP workflow lifecycle on cCreate1 -> resolve (no resolution text in log) -> dispute (1 reopen email) -> resolve again (2nd resolved email)
    const cid = rCreate1.json.id;
    const rHttpResolve1 = await httpRequest(
      `${baseUrl}/api/complaints/${cid}/resolve`,
      { method: 'POST', headers: { Cookie: supCookie } },
      { actions_taken: 'PRIVATE_REPAIR_ACTION_LOG_1234', auto_notify_citizen: true }
    );
    const rHttpDispute = await httpRequest(
      `${baseUrl}/api/feedback`,
      { method: 'POST', headers: { Cookie: citCookie } },
      { grievance_id: cid, action: 'DISPUTE', rating: 1, comment: 'Still leaking after repair' }
    );
    const rHttpResolve2 = await httpRequest(
      `${baseUrl}/api/complaints/${cid}/resolve`,
      { method: 'POST', headers: { Cookie: supCookie } },
      { actions_taken: 'PRIVATE_REPAIR_ACTION_LOG_5678', auto_notify_citizen: true }
    );

    const lifecycleLogs = await libPrisma.emailNotificationLog.findMany({
      where: { complaint_id: cid, notification_type: 'COMPLAINT_STATUS_CITIZEN' },
      orderBy: { created_at: 'asc' },
    });
    const inAppNotifs = await libPrisma.notification.count({ where: { complaint_id: cid, channel: 'IN_APP' } });
    const whEvents = await libPrisma.agentToolExecutionLog.count({ where: { complaint_id: cid, tool_name: 'tool_dispatch_webhook' } });
    assert(
      rHttpResolve1.statusCode === 200 &&
        rHttpDispute.statusCode === 201 &&
        rHttpResolve2.statusCode === 200 &&
        lifecycleLogs.length === 3 &&
        lifecycleLogs[0].recipient_email === citEmail &&
        !String(lifecycleLogs[0].html_preview || '').includes('PRIVATE_REPAIR_ACTION_LOG_1234') &&
        !String(lifecycleLogs[0].html_preview || '').includes('Prakash Supervisor') &&
        String(lifecycleLogs[1].html_preview || '').includes('Reopened') &&
        inAppNotifs >= 1 &&
        whEvents >= 2,
      'HTTP resolve -> dispute -> resolve sends 3 status emails without resolution text/officer name and preserves IN_APP & webhooks'
    );

    // 4c: Send failure on status transition keeps status change saved, logs FAILED, and retries once
    const cHttpFail = rCreate2.json.complaint;
    await libPrisma.complaint.update({ where: { id: cHttpFail.id }, data: { status: 'WORK_ASSIGNED' } });
    const hFail = await libPrisma.complaintStatusHistory.create({
      data: { complaint_id: cHttpFail.id, from_status: 'WORK_ASSIGNED', to_status: 'CITIZEN_NOTIFIED', changed_by_id: supUser.id, remarks: 'Failure recovery test' },
    });
    transportCalls = [];
    transportHandler = async (payload) => {
      transportCalls.push(payload);
      return { ok: false, error: `Simulated SMTP failure pass=${smtpSecret}` };
    };
    const failStatusRes = await EmailService.notifyCitizenStatusChange({
      complaintId: cHttpFail.id,
      fromStatus: 'WORK_ASSIGNED',
      toStatus: 'CITIZEN_NOTIFIED',
      historyId: hFail.id,
    });
    const failedRow = await libPrisma.emailNotificationLog.findUnique({ where: { id: failStatusRes.logId } });
    const dbCaseAfterFail = await libPrisma.complaint.findUnique({ where: { id: cHttpFail.id } });

    transportCalls = [];
    transportHandler = origH;
    const retryStatus1 = await EmailService.retryEmailByLogId(failedRow.id);
    const retryStatus2 = await EmailService.retryEmailByLogId(failedRow.id);
    assert(
      failStatusRes.status === 'FAILED' &&
        dbCaseAfterFail.status === 'WORK_ASSIGNED' &&
        !String(failedRow.error_message || '').includes(smtpSecret) &&
        retryStatus1.status === 'SENT' &&
        retryStatus2.deduplicated === true &&
        transportCalls.length === 1 &&
        transportCalls[0].to === citEmail,
      'Send failure keeps DB status intact, scrubs secrets, and retries once cleanly'
    );

    console.log(`\n📊 Task 4 Citizen Status Email Suite: ${passed} Passed, ${failed} Failed`);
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
