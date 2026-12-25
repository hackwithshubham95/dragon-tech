// JanSahayak AI - Task 3 Citizen Complaint Confirmation Email Suite
// Tests COMPLAINT_RECEIVED_CITIZEN privacy, redaction, EN/MR/HI localization, skipped recipients,
// concurrent/repeat idempotency, failure isolation & retry, header-injection guard, and all 3 HTTP paths.
// Isolated temp SQLite DB + injected fake SMTP transport only (zero live emails, zero dev.db mutation).

const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-citizen-email-db-');

async function run() {
  console.log('📧 Starting Task 3 Citizen Confirmation Email Tests...\n');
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
    libCtx = compileLibToTemp('jansahayak-citizen-email-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { EmailService } = require(path.join(outDir, 'src/lib/services/email-service.js'));
    const { CaseOrchestrator } = require(path.join(outDir, 'src/lib/services/case-orchestrator.js'));

    let transportCalls = [];
    let transportHandler = async (payload) => {
      transportCalls.push(payload);
      return { ok: true, messageId: `mock-cit-${transportCalls.length}` };
    };
    EmailService.setSmtpTransportOverride((payload) => transportHandler(payload));

    const pass = 'Task3Citizen#2026';
    const realCitEmail = 'citizen.receipt@nagarpalika-test.com';
    const adminNotifEmail = 'main.admin.t3@nagarpalika-test.com';
    const wtrDeptEmail = 'wtr.officer.t3@nagarpalika-test.com';
    const smtpSecret = 'TOP_SECRET_TASK3_SMTP_PASS';

    process.env.EMAIL_MODE = 'real';
    process.env.ADMIN_NOTIFICATION_EMAIL = adminNotifEmail;
    process.env.APP_BASE_URL = 'http://127.0.0.1:3097';
    process.env.SMTP_HOST = 'smtp.test.invalid';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'mailer@nagarpalika-test.com';
    process.env.SMTP_PASS = smtpSecret;
    process.env.EMAIL_FROM = 'JanSahayak <mailer@nagarpalika-test.com>';

    const citizenReal = await libPrisma.user.upsert({
      where: { email: realCitEmail },
      update: { password_hash: hashPassword(pass), role: 'CITIZEN', name: 'Meera Joshi', phone: '9822334455' },
      create: { name: 'Meera Joshi', email: realCitEmail, phone: '9822334455', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    const citizenEmpty = await libPrisma.user.upsert({
      where: { email: 'placeholder-empty-check' },
      update: { email: '', role: 'CITIZEN', password_hash: hashPassword(pass) },
      create: { name: 'No Email Resident', email: '', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    const citizenInvalid = await libPrisma.user.upsert({
      where: { email: 'not-a-valid-email' },
      update: { role: 'CITIZEN', password_hash: hashPassword(pass) },
      create: { name: 'Bad Email Resident', email: 'not-a-valid-email', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    const citizenSynthetic = await libPrisma.user.upsert({
      where: { email: 'citizen@jansahayak.gov.in' },
      update: { role: 'CITIZEN', password_hash: hashPassword(pass) },
      create: { name: 'Demo Citizen', email: 'citizen@jansahayak.gov.in', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });
    const citizenHeaderInj = await libPrisma.user.upsert({
      where: { email: 'inj.test\r\nBcc:evil@attacker.com' },
      update: { role: 'CITIZEN', password_hash: hashPassword(pass) },
      create: { name: 'Header Inj Resident', email: 'inj.test\r\nBcc:evil@attacker.com', role: 'CITIZEN', password_hash: hashPassword(pass) },
    });

    const deptWtr = await libPrisma.department.findFirst({ where: { code: 'WTR' } });
    const zone1 = await libPrisma.departmentZone.findFirst({ where: { department_id: deptWtr.id } });

    await libPrisma.department.updateMany({
      data: { officer_email: null, verified_at: null, verification_token_hash: null, token_expires_at: null },
    });
    await libPrisma.officer.updateMany({
      data: { configured_email: null, verified_at: null, verification_token_hash: null, token_expires_at: null },
    });
    await libPrisma.department.update({
      where: { id: deptWtr.id },
      data: { officer_name: 'WTR Officer Vivek', officer_email: wtrDeptEmail, verified_at: new Date() },
    });

    let complaintSeq = 0;
    async function makeComplaint(opts = {}) {
      const tok = opts.token || `MH-MC-2026-T3${String(++complaintSeq).padStart(4, '0')}`;
      return libPrisma.complaint.create({
        data: {
          complaint_id: tok,
          citizen_id: opts.citizenId || citizenReal.id,
          original_text: opts.description || 'PRIVATE_DESC_123 Water pipe leaking near Meera House contact 9822334455',
          language: opts.language ?? 'en',
          category: opts.category || 'Water Supply',
          description: opts.description || 'PRIVATE_DESC_123 Water pipe leaking near Meera House contact 9822334455',
          location: 'Meera House Ward 3',
          urgency: 'HIGH',
          priority: 'HIGH',
          status: opts.status || 'REGISTERED',
          department_id: deptWtr.id,
          zone_id: zone1?.id || null,
          sensitive_flag: Boolean(opts.sensitive),
          identity_protection_flag: Boolean(opts.identityHiding),
          sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
        },
      });
    }

    // -------------------------------------------------------------------------
    // TEST 1: Valid citizen gets 1 isolated email; admin & officer never see citizen address; no description
    // -------------------------------------------------------------------------
    console.log('📋 Test 1: Routine Citizen Receipt, Isolation & Privacy Rules');
    const c1 = await makeComplaint({
      description: 'SHARED_INBOX_SECRET_DESC please write back or call Meera Joshi on 9822334455',
      category: 'Pipeline Leakage',
    });
    transportCalls = [];
    const adm1 = await EmailService.notifyNewComplaint(c1.id);
    const off1 = await EmailService.notifyNewComplaintOfficer(c1.id);
    const cit1 = await EmailService.notifyComplaintReceivedCitizen(c1.id);

    const admPayload1 = transportCalls.find((t) => t.to === adminNotifEmail);
    const offPayload1 = transportCalls.find((t) => t.to === wtrDeptEmail);
    const citPayload1 = transportCalls.find((t) => t.to === realCitEmail);
    assert(
      adm1.status === 'SENT' &&
        off1.status === 'SENT' &&
        cit1.status === 'SENT' &&
        transportCalls.length === 3 &&
        Boolean(citPayload1) &&
        !citPayload1.cc &&
        !admPayload1.html.includes(realCitEmail) &&
        !offPayload1.html.includes(realCitEmail) &&
        citPayload1.html.includes(c1.complaint_id) &&
        citPayload1.html.includes('Pipeline Leakage') &&
        citPayload1.html.includes(`/g/${c1.id}`) &&
        citPayload1.html.includes('/track') &&
        !citPayload1.html.includes('SHARED_INBOX_SECRET_DESC') &&
        !citPayload1.html.includes('Meera Joshi') &&
        !citPayload1.html.includes('WTR Officer Vivek') &&
        !citPayload1.html.includes('HIGH'),
      'Valid citizen gets 1 solo email (no CC/description/priority/staff/citizen-name); admin & officer emails omit citizen address'
    );

    // -------------------------------------------------------------------------
    // TEST 2: Sensitive & Identity-Hiding cases omit category name and use neutral wording
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 2: Sensitive & Identity-Hiding Redaction');
    const cSens = await makeComplaint({
      category: 'Harassment & Vigilance Trap',
      description: 'CONFIDENTIAL_INCIDENT_DESC',
      sensitive: true,
      status: 'HUMAN_REVIEW_REQUIRED',
    });
    const cIdHide = await makeComplaint({
      category: 'Whistleblower Bribery Tip',
      description: 'WHISTLEBLOWER_DESC',
      identityHiding: true,
      status: 'HUMAN_REVIEW_REQUIRED',
    });
    transportCalls = [];
    const rSensCit = await EmailService.notifyComplaintReceivedCitizen(cSens.id);
    const rIdCit = await EmailService.notifyComplaintReceivedCitizen(cIdHide.id);
    const pSens = transportCalls[0];
    const pId = transportCalls[1];
    assert(
      rSensCit.status === 'SENT' &&
        rIdCit.status === 'SENT' &&
        pSens.html.includes(cSens.complaint_id) &&
        !pSens.html.includes('Harassment') &&
        !pSens.html.includes('CONFIDENTIAL_INCIDENT_DESC') &&
        pId.html.includes(cIdHide.complaint_id) &&
        !pId.html.includes('Whistleblower') &&
        !pId.html.includes('WHISTLEBLOWER_DESC'),
      'Sensitive and identity-hiding receipts omit category name and description completely'
    );

    // -------------------------------------------------------------------------
    // TEST 3: Missing, invalid, synthetic emails -> send nothing, save complaint, log SKIPPED_NO_RECIPIENT
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 3: Missing, Invalid & Synthetic Citizen Emails');
    const cEmpty = await makeComplaint({ citizenId: citizenEmpty.id });
    const cInvalid = await makeComplaint({ citizenId: citizenInvalid.id });
    const cSynth = await makeComplaint({ citizenId: citizenSynthetic.id });
    const cInjEmail = await makeComplaint({ citizenId: citizenHeaderInj.id });

    transportCalls = [];
    const resEmpty = await EmailService.notifyComplaintReceivedCitizen(cEmpty.id);
    const resInvalid = await EmailService.notifyComplaintReceivedCitizen(cInvalid.id);
    const resSynth = await EmailService.notifyComplaintReceivedCitizen(cSynth.id);
    const resInjEmail = await EmailService.notifyComplaintReceivedCitizen(cInjEmail.id);

    const logEmpty = await libPrisma.emailNotificationLog.findUnique({ where: { id: resEmpty.logId } });
    const logInvalid = await libPrisma.emailNotificationLog.findUnique({ where: { id: resInvalid.logId } });
    const logSynth = await libPrisma.emailNotificationLog.findUnique({ where: { id: resSynth.logId } });
    const retrySkipped = await EmailService.retryEmailByLogId(resEmpty.logId);

    assert(
      transportCalls.length === 0 &&
        resEmpty.status === 'SKIPPED_NO_RECIPIENT' &&
        resInvalid.status === 'SKIPPED_NO_RECIPIENT' &&
        resSynth.status === 'SKIPPED_NO_RECIPIENT' &&
        resInjEmail.status === 'SKIPPED_NO_RECIPIENT' &&
        Boolean(logEmpty?.error_message) &&
        Boolean(logInvalid?.error_message) &&
        Boolean(logSynth?.error_message) &&
        retrySkipped.deduplicated === true,
      'Missing, invalid, header-injected & synthetic citizen emails send nothing, log SKIPPED_NO_RECIPIENT with reason, and are non-retryable'
    );

    // -------------------------------------------------------------------------
    // TEST 4: Multilingual (MR / HI / EN) + Unknown fallback to EN
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 4: Language Matching (mr, hi, en) & Unknown Language Fallback');
    const cMr = await makeComplaint({ language: 'mr', category: 'पाणीपुरवठा' });
    const cHi = await makeComplaint({ language: 'hi', category: 'जल आपूर्ति' });
    const cEn = await makeComplaint({ language: 'en', category: 'Water Supply' });
    const cFr = await makeComplaint({ language: 'fr', category: 'Water Supply' });

    transportCalls = [];
    await EmailService.notifyComplaintReceivedCitizen(cMr.id);
    await EmailService.notifyComplaintReceivedCitizen(cHi.id);
    await EmailService.notifyComplaintReceivedCitizen(cEn.id);
    await EmailService.notifyComplaintReceivedCitizen(cFr.id);

    const [pMr, pHi, pEn, pFr] = transportCalls;
    assert(
      transportCalls.length === 4 &&
        pMr.html.includes('तक्रार नोंदणी पावती') &&
        pMr.html.includes('नमस्कार,') &&
        pHi.html.includes('शिकायत पंजीकरण रसीद') &&
        pHi.html.includes('नमस्ते,') &&
        pEn.html.includes('Complaint Registration Confirmation') &&
        pEn.html.includes('Hello,') &&
        pFr.html.includes('Complaint Registration Confirmation'),
      'Marathi, Hindi, English and unknown->English fallback render matching localized templates'
    );

    // -------------------------------------------------------------------------
    // TEST 5: Repeat & Concurrent Calls -> Strictly ONE Email
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 5: Repeat & Concurrent Idempotency');
    const cConc = await makeComplaint();
    transportCalls = [];
    let slowN = 0;
    const origH = transportHandler;
    transportHandler = async (payload) => {
      slowN++;
      transportCalls.push(payload);
      await new Promise((r) => setTimeout(r, 40));
      return { ok: true, messageId: `mock-conc-cit-${slowN}` };
    };
    const [rConcA, rConcB] = await Promise.all([
      EmailService.notifyComplaintReceivedCitizen(cConc.id),
      EmailService.notifyComplaintReceivedCitizen(cConc.id),
    ]);
    const rSeqRepeat = await EmailService.notifyComplaintReceivedCitizen(cConc.id);
    transportHandler = origH;
    assert(
      transportCalls.length === 1 &&
        (rConcA.status === 'SENT' || rConcB.status === 'SENT') &&
        (rConcA.deduplicated || rConcB.deduplicated) &&
        rSeqRepeat.deduplicated === true,
      'Concurrent and repeated calls send strictly ONE citizen confirmation email'
    );

    // -------------------------------------------------------------------------
    // TEST 6: Send Failure Isolation, Secret Scrubbing & Existing Retry
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 6: Citizen Delivery Failure Isolation, Secret Scrubbing & Retry');
    const cFail = await makeComplaint();
    transportCalls = [];
    transportHandler = async (payload) => {
      transportCalls.push(payload);
      if (payload.to === realCitEmail) {
        return { ok: false, error: `SMTP 550 error auth pass=${smtpSecret} for ${realCitEmail}` };
      }
      return { ok: true, messageId: `mock-ok-${transportCalls.length}` };
    };
    const admFailTest = await EmailService.notifyNewComplaint(cFail.id);
    const offFailTest = await EmailService.notifyNewComplaintOfficer(cFail.id);
    const citFailTest = await EmailService.notifyComplaintReceivedCitizen(cFail.id);
    const failedCitRow = await libPrisma.emailNotificationLog.findUnique({ where: { id: citFailTest.logId } });

    transportCalls = [];
    transportHandler = origH;
    const retCit1 = await EmailService.retryEmailByLogId(failedCitRow.id);
    const retCit2 = await EmailService.retryEmailByLogId(failedCitRow.id);
    assert(
      admFailTest.status === 'SENT' &&
        offFailTest.status === 'SENT' &&
        citFailTest.status === 'FAILED' &&
        !String(failedCitRow?.error_message || '').includes(smtpSecret) &&
        retCit1.status === 'SENT' &&
        retCit2.deduplicated === true &&
        transportCalls.length === 1 &&
        transportCalls[0].to === realCitEmail,
      'Citizen failure leaves admin/officer unaffected, strips secrets, and recovers once via existing retry'
    );

    // -------------------------------------------------------------------------
    // TEST 7: Header Injection Guard (newlines in category/token cannot alter headers)
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 7: Header Injection Prevention');
    const cHdr = await makeComplaint({
      token: 'MH-MC-2026-HDR1\r\nBcc:evil@attacker.com',
      category: 'Water\r\nCc:evil@attacker.com',
    });
    transportCalls = [];
    await EmailService.notifyComplaintReceivedCitizen(cHdr.id);
    const hdrMail = transportCalls[0];
    assert(
      transportCalls.length === 1 &&
        !/[\r\n]/.test(hdrMail.subject) &&
        !/[\r\n]/.test(hdrMail.to) &&
        !hdrMail.cc &&
        !hdrMail.subject.includes('Water'),
      'Header injection via CR/LF cannot inject headers and subject uses fixed text + sanitized token only'
    );

    // -------------------------------------------------------------------------
    // TEST 8: All 3 HTTP Submission Paths (/api/grievances, /api/complaints, /api/complaints/register-confirmed)
    // -------------------------------------------------------------------------
    console.log('\n📋 Test 8: All 3 HTTP Submission Paths Trigger COMPLAINT_RECEIVED_CITIZEN Once');
    const PORT = 3097;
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
          SESSION_SECRET: 'task3-citizen-http-secret',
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

    const loginCit = await httpRequest(
      `${baseUrl}/api/auth/login`,
      { method: 'POST' },
      { email: realCitEmail, password: pass }
    );
    const citCookie = (loginCit.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
    assert(loginCit.statusCode === 200 && Boolean(citCookie), 'Real-email citizen login succeeded');

    // Path 1: POST /api/grievances
    const rGriev = await httpRequest(
      `${baseUrl}/api/grievances`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        title: 'Task 3 HTTP Path 1',
        description: 'HTTP Path 1 private description must stay out of receipt',
        category: 'water',
        department_id: deptWtr.id,
        ward_id: zone1?.id,
        location_text: 'Ward 1',
        priority: 'high',
        language: 'mr',
      }
    );
    const p1Logs = rGriev.json?.id
      ? await libPrisma.emailNotificationLog.findMany({
          where: { complaint_id: rGriev.json.id, notification_type: 'COMPLAINT_RECEIVED_CITIZEN' },
        })
      : [];
    assert(
      rGriev.statusCode === 201 &&
        p1Logs.length === 1 &&
        p1Logs[0].recipient_email === realCitEmail &&
        p1Logs[0].status === 'SIMULATED' &&
        !p1Logs[0].cc &&
        String(p1Logs[0].html_preview || '').includes('तक्रार नोंदणी पावती'),
      'Path 1 (POST /api/grievances) creates 1 Marathi citizen receipt with no CC'
    );

    // Path 2: POST /api/complaints (skip draft, trigger non-draft)
    const rCompDraft = await httpRequest(
      `${baseUrl}/api/complaints`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        original_text: 'Draft test',
        category: 'Water Supply',
        description: 'Draft test desc',
        location: 'Ward 2',
        department_id: deptWtr.id,
        zone_id: zone1?.id,
        is_draft: true,
      }
    );
    const draftCitCount = rCompDraft.json?.complaint?.id
      ? await libPrisma.emailNotificationLog.count({
          where: { complaint_id: rCompDraft.json.complaint.id, notification_type: 'COMPLAINT_RECEIVED_CITIZEN' },
        })
      : -1;
    const rCompLive = await httpRequest(
      `${baseUrl}/api/complaints`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        original_text: 'Path 2 live submission text',
        category: 'Water Supply',
        description: 'Path 2 private description',
        location: 'Ward 2',
        language: 'hi',
        department_id: deptWtr.id,
        zone_id: zone1?.id,
        is_draft: false,
      }
    );
    const p2Logs = rCompLive.json?.complaint?.id
      ? await libPrisma.emailNotificationLog.findMany({
          where: { complaint_id: rCompLive.json.complaint.id, notification_type: 'COMPLAINT_RECEIVED_CITIZEN' },
        })
      : [];
    assert(
      rCompDraft.statusCode === 201 &&
        draftCitCount === 0 &&
        rCompLive.statusCode === 201 &&
        p2Logs.length === 1 &&
        p2Logs[0].recipient_email === realCitEmail &&
        String(p2Logs[0].html_preview || '').includes('शिकायत पंजीकरण रसीद'),
      'Path 2 (POST /api/complaints) skips draft and creates 1 Hindi citizen receipt for non-draft'
    );

    // Path 3: POST /api/complaints/register-confirmed (CaseOrchestrator)
    const rOrch = await httpRequest(
      `${baseUrl}/api/complaints/register-confirmed`,
      { method: 'POST', headers: { Cookie: citCookie } },
      {
        citizenId: citizenReal.id,
        confirmedCategory: 'Water Supply Disruption',
        confirmedSubcategory: 'Low Pressure',
        confirmedDescription: 'Path 3 private description must not appear',
        confirmedLocation: 'Ward 5',
        confirmedUrgency: 'MEDIUM',
        confirmedDepartmentId: deptWtr.id,
        confirmedZoneId: zone1?.id,
        originalText: 'Path 3 private description must not appear',
        language: 'en',
        aiExtractedJson: {
          confidence: 0.94,
          provider_mode: 'MOCK_EXPLICIT',
          is_mock: true,
          model_used: 'mock-deterministic-v1',
        },
      }
    );
    const p3Id = rOrch.json?.complaint?.id;
    const p3Logs = p3Id
      ? await libPrisma.emailNotificationLog.findMany({
          where: { complaint_id: p3Id, notification_type: 'COMPLAINT_RECEIVED_CITIZEN' },
        })
      : [];
    const allLogsText = JSON.stringify(
      await libPrisma.emailNotificationLog.findMany({ where: { complaint_id: p3Id || '' } })
    );
    assert(
      rOrch.statusCode === 200 &&
        rOrch.json?.success === true &&
        p3Logs.length === 1 &&
        p3Logs[0].recipient_email === realCitEmail &&
        !p3Logs[0].cc &&
        !allLogsText.includes(smtpSecret),
      'Path 3 (POST /api/complaints/register-confirmed) creates 1 citizen receipt with no secrets in logs'
    );

    console.log(`\n📊 Task 3 Citizen Confirmation Email Suite: ${passed} Passed, ${failed} Failed`);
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
