// T3 Verification Suite: AI_SYSTEM Audit Logging & Staff-Only Querying
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t3-db-');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: dbCtx.dbUrl } } });

async function run() {
  console.log('🔍 Starting T3 AI_SYSTEM Audit Verification Suite (Isolated Temp DB)...\n');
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
    libCtx = compileLibToTemp('jansahayak-t3-lib-');
    const outDir = libCtx.outDir;

    // Ensure singleton PrismaClient uses isolated test DB URL
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { recordAiSystemAudit, resolveHonestAuditModel } = require(path.join(outDir, 'src/lib/services/ai-audit.js'));
    const { CaseOrchestrator } = require(path.join(outDir, 'src/lib/services/case-orchestrator.js'));
    const { RagCaseMemoryService } = require(path.join(outDir, 'src/lib/services/rag-service.js'));
    const { SlaRiskService } = require(path.join(outDir, 'src/lib/services/sla-risk-service.js'));

    // 1. Model honesty + PII sanitization unit tests
    assert(
      resolveHonestAuditModel('gemini-3.6-flash', true) === 'deterministic-rules-v1',
      'Deterministic step overrides Gemini model label to honest deterministic-rules-v1'
    );
    assert(
      resolveHonestAuditModel('gemini-3.6-flash', false) === 'gemini-3.6-flash',
      'Non-deterministic live Gemini step preserves gemini-3.6-flash model label'
    );

    const piiAudit = await recordAiSystemAudit({
      action: 'AI_PII_REDACTION_CHECK',
      agent: 'INTAKE_AGENT',
      model: 'mock-deterministic-v1',
      deterministic: true,
      confidence: 0.88,
      reasoning: 'Contacted citizen@secret.org on 9876543210 regarding Aadhaar 1234 5678 9012 garbage issue.',
    });
    assert(
      piiAudit !== null &&
        piiAudit.actor_type === 'AI_SYSTEM' &&
        !piiAudit.reasoning.includes('citizen@secret.org') &&
        !piiAudit.reasoning.includes('9876543210') &&
        !piiAudit.reasoning.includes('1234 5678 9012'),
      'recordAiSystemAudit redacts email, phone, and Aadhaar PII from reasoning text'
    );

    // 2. Full intake -> RAG -> confirmAndRegister -> tools (assignment, webhook, notification) -> SLA alert
    process.env.GEMINI_API_KEY = 'mock';
    process.env.DISABLE_SLA_SCHEDULER = 'true';

    const analysis = await CaseOrchestrator.analyzeIntake({
      text: 'Garbage has not been collected in Ward 1 Shivaji Nagar near bus stand for 4 days.',
      language: 'en',
      location: 'Ward 1 Shivaji Nagar',
    });
    assert(analysis.intake && analysis.similarHistoricalCases.length > 0, 'Stage 1 analyzeIntake ran with RAG precedents');

    const citizen = await libPrisma.user.findFirst({ where: { role: 'CITIZEN' } });
    const dept = await libPrisma.department.findFirst({ where: { code: 'SWM' } });

    const reg = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: 'Garbage not collected',
        confirmedSubcategory: 'Door to Door Collection',
        confirmedDescription: 'Garbage bin overflowing near bus stand in Ward 1 Shivaji Nagar for 4 days.',
        confirmedLocation: 'Ward 1 Shivaji Nagar',
        confirmedUrgency: 'HIGH',
        confirmedDepartmentId: dept.id,
        originalText: 'Garbage not collected in Ward 1 Shivaji Nagar',
        language: 'en',
        aiExtractedJson: analysis.intake,
        retrievedHistoricalCaseIds: analysis.similarHistoricalCases.map((c) => c.case_id),
      },
      { actorId: citizen.id, actorRole: 'CITIZEN' }
    );
    assert(reg.success === true && Boolean(reg.complaint), 'confirmAndRegister created routine complaint in isolated test DB');

    // Run standalone RAG with complaintId link and force a breached deadline on the test complaint to trigger SLA_AGENT
    await RagCaseMemoryService.searchSimilarCases({
      text: 'Garbage not collected near bus stand',
      category: 'Garbage not collected',
      complaintId: reg.complaint.id,
      complaintToken: reg.complaint.complaint_id,
    });

    await libPrisma.complaint.update({
      where: { id: reg.complaint.id },
      data: {
        created_at: new Date(Date.now() - 72 * 3600 * 1000),
        sla_deadline: new Date(Date.now() - 2 * 3600 * 1000),
      },
    });
    const mon = await SlaRiskService.runMonitoringCycle('MANUAL', dept.id);
    assert(mon.alerts_created >= 1, `SLA monitoring cycle created alert on breached complaint (${mon.alerts_created})`);

    // Verify one AI_SYSTEM record per required agent in AuditLog
    const requiredAgents = [
      'INTAKE_AGENT',
      'POLICY_AGENT',
      'RAG_AGENT',
      'DUPLICATE_AGENT',
      'SLA_AGENT',
      'TOOL_ASSIGNMENT',
      'TOOL_WEBHOOK',
      'TOOL_NOTIFICATION',
    ];
    const aiLogs = await libPrisma.auditLog.findMany({
      where: { actor_type: 'AI_SYSTEM' },
      orderBy: { created_at: 'desc' },
    });

    for (const agent of requiredAgents) {
      const rec = aiLogs.find((r) => r.agent_name === agent && r.complaint_id === reg.complaint.id);
      assert(
        Boolean(rec) &&
          rec.actor_type === 'AI_SYSTEM' &&
          Boolean(rec.model_name) &&
          Boolean(rec.reasoning) &&
          rec.created_at instanceof Date &&
          rec.complaint_id === reg.complaint.id,
        `AuditLog contains valid AI_SYSTEM record for ${agent} (model=${rec?.model_name})`
      );
      if (agent !== 'INTAKE_AGENT') {
        assert(!/gemini/i.test(rec?.model_name || ''), `Deterministic step ${agent} does not claim a Gemini model`);
      }
    }

    // 3. HTTP tests: GET /api/audit-logs?actor=AI_SYSTEM staff-only gate & shape
    const adminPassword = 'JudgeT3AuditPass#2026';
    const sessionSecret = 't3_audit_strong_session_secret_value_123456';
    const citizenEmail = 't3.citizen@jansahayak.gov.in';

    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    await libPrisma.user.upsert({
      where: { email: citizenEmail },
      update: { password_hash: hashPassword('CitizenPass#2026'), role: 'CITIZEN' },
      create: {
        name: 'T3 Citizen',
        email: citizenEmail,
        role: 'CITIZEN',
        password_hash: hashPassword('CitizenPass#2026'),
      },
    });

    const port = 3095;
    serverChild = spawn(process.execPath, [path.join(ROOT_DIR, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(port)], {
      cwd: ROOT_DIR,
      stdio: 'pipe',
      env: {
        ...process.env,
        DATABASE_URL: dbCtx.dbUrl,
        DEMO_MODE: 'false',
        SESSION_SECRET: sessionSecret,
        JUDGE_EMAIL: 'judge.t3@jansahayak.gov.in',
        JUDGE_PASSWORD: adminPassword,
        JUDGE_ROLE: 'ADMIN',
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
    assert(ready, `Next.js test server started on port ${port} with isolated test DB`);

    if (ready) {
      const unauthRes = await httpRequest(`http://127.0.0.1:${port}/api/audit-logs?actor=AI_SYSTEM`);
      assert(unauthRes.statusCode === 401, `Unauthenticated GET /api/audit-logs?actor=AI_SYSTEM returns 401 (got ${unauthRes.statusCode})`);

      const citLogin = await httpRequest(`http://127.0.0.1:${port}/api/auth/login`, { method: 'POST' }, { email: citizenEmail, password: 'CitizenPass#2026' });
      const citCookie = (citLogin.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
      const citAuditRes = await httpRequest(`http://127.0.0.1:${port}/api/audit-logs?actor=AI_SYSTEM`, {
        headers: { Cookie: citCookie },
      });
      assert(citAuditRes.statusCode === 403, `CITIZEN GET /api/audit-logs?actor=AI_SYSTEM blocked with 403 (got ${citAuditRes.statusCode})`);

      const adminLogin = await httpRequest(
        `http://127.0.0.1:${port}/api/auth/login`,
        { method: 'POST' },
        { email: 'judge.t3@jansahayak.gov.in', password: adminPassword }
      );
      const adminCookie = (adminLogin.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
      const staffAuditRes = await httpRequest(`http://127.0.0.1:${port}/api/audit-logs?actor=AI_SYSTEM&limit=100`, {
        headers: { Cookie: adminCookie },
      });
      const records = staffAuditRes.json?.ai_system_records || [];
      assert(
        staffAuditRes.statusCode === 200 &&
          staffAuditRes.json?.actor_filter === 'AI_SYSTEM' &&
          records.length >= requiredAgents.length &&
          records.every((r) => r.actor === 'AI_SYSTEM' && r.model && r.timestamp && r.reasoning),
        `Staff GET /api/audit-logs?actor=AI_SYSTEM returned ${records.length} formatted AI_SYSTEM records`
      );

      const auditUiApi = await httpRequest(`http://127.0.0.1:${port}/api/audit?actor=AI_SYSTEM&limit=100`, {
        headers: { Cookie: adminCookie },
      });
      assert(
        auditUiApi.statusCode === 200 &&
          Array.isArray(auditUiApi.json) &&
          auditUiApi.json.length >= requiredAgents.length &&
          auditUiApi.json.every((r) => r.actor_type === 'AI_SYSTEM'),
        `Staff GET /api/audit?actor=AI_SYSTEM returned ${auditUiApi.json?.length || 0} hash-chained AI_SYSTEM entries`
      );
    }

    await libPrisma.$disconnect();
    console.log('\n======================================================');
    console.log(`T3 AI_SYSTEM AUDIT TESTS: ${passed} Passed, ${failed} Failed`);
    console.log('======================================================\n');
    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('❌ T3 fatal error:', err);
    process.exitCode = 1;
  } finally {
    if (serverChild) {
      serverChild.kill('SIGTERM');
    }
    await prisma.$disconnect();
    if (libCtx) libCtx.cleanup();
    dbCtx.cleanup();
  }
}

run();
