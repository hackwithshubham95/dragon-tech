// JanSahayak AI - Task 13: Access Control, Auditor Read-Only & Sensitive Complaint Redaction Tests
// Covers:
// 1. AUDITOR role provisioning (AUDITOR stays AUDITOR, never ADMIN), permissions, and state machine lock.
// 2. GET /api/analytics and DELETE /api/sla-rules auth & permission guards.
// 3. Complete read-only enforcement for AUDITOR across write/admin endpoints (403).
// 4. Server-side sensitive-complaint & citizen PII redaction for junior staff and AUDITOR across
//    /api/grievances, /api/complaints, /api/complaints/[id], /trace, /events, /inspections,
//    /approvals, /human-review, /root-incidents, /audit, /audit-logs, while Senior/Supervisor/Admin see full details.
// 5. AccessGate presence on admin/staff pages.
// Uses isolated temp SQLite DB only; never touches .env, prisma/dev.db, or data/gov-store.json.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t13-rbac-db-');

function extractCookie(res) {
  const sc = res?.headers?.['set-cookie'];
  if (!sc) return '';
  return (Array.isArray(sc) ? sc : [sc]).map((c) => String(c).split(';')[0]).join('; ');
}

function containsAnySecret(obj, secrets) {
  const raw = JSON.stringify(obj || {});
  return secrets.some((s) => raw.includes(s));
}

async function run() {
  console.log('🔐 Starting Task 13 Access-Control & Sensitive-Privacy Tests...\n');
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
    libCtx = compileLibToTemp('jansahayak-t13-rbac-lib-');
    const outDir = libCtx.outDir;

    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { hashPassword } = require(path.join(outDir, 'src/lib/server-auth.js'));
    const { hasPermission } = require(path.join(outDir, 'src/lib/permissions.js'));
    const { mapDesignationToRole } = require(path.join(outDir, 'src/lib/prisma-mappers.js'));
    const { getAvailableNextStates } = require(path.join(outDir, 'src/lib/state-machine.js'));
    const { SecurityGuard } = require(path.join(outDir, 'src/lib/security.js'));
    const { canAccess, isReadOnly } = require(path.join(outDir, 'src/lib/roles.js'));

    // 1. Role & Permission invariants
    console.log('📋 1. Unit checks: AUDITOR role, permissions, state machine & SecurityGuard');
    assert(mapDesignationToRole('auditor') === 'AUDITOR', "mapDesignationToRole('auditor') returns 'AUDITOR' (never ADMIN)");
    assert(
      hasPermission('AUDITOR', 'COMPLAINT_VIEW_ALL') === true &&
        hasPermission('AUDITOR', 'CONFIG_MANAGE') === false &&
        hasPermission('AUDITOR', 'COMPLAINT_ASSIGN') === false &&
        hasPermission('AUDITOR', 'COMPLAINT_APPROVE') === false &&
        hasPermission('AUDITOR', 'COMPLAINT_CREATE') === false,
      'AUDITOR has only COMPLAINT_VIEW_ALL permission'
    );
    assert(
      ['REGISTERED', 'ASSIGNED', 'INSPECTION_PENDING', 'RESOLUTION_REPORTED', 'HUMAN_REVIEW_REQUIRED'].every(
        (st) => getAvailableNextStates(st, 'AUDITOR').length === 0
      ),
      'getAvailableNextStates returns empty array for AUDITOR across workflow states'
    );
    assert(
      SecurityGuard.canAccessSensitiveDetails({ role: 'ADMIN' }, true) === true &&
        SecurityGuard.canAccessSensitiveDetails({ role: 'SENIOR_OFFICER' }, true) === true &&
        SecurityGuard.canAccessSensitiveDetails({ role: 'DEPARTMENT_SUPERVISOR' }, true) === true &&
        SecurityGuard.canAccessSensitiveDetails({ role: 'CFC_CLERK' }, true) === false &&
        SecurityGuard.canAccessSensitiveDetails({ role: 'FIELD_OFFICER' }, true) === false &&
        SecurityGuard.canAccessSensitiveDetails({ role: 'GRIEVANCE_DESK_OPERATOR' }, true) === false &&
        SecurityGuard.canAccessSensitiveDetails({ role: 'AUDITOR' }, true) === false,
      'SecurityGuard restricts sensitive complaints strictly to SENIOR_OFFICER, ADMIN, and DEPARTMENT_SUPERVISOR'
    );
    assert(
      isReadOnly('auditor') === true &&
        canAccess('auditor', 'audit') === true &&
        canAccess('auditor', 'emails') === false &&
        canAccess('auditor', 'clerk') === false &&
        canAccess('clerk', 'agents_hub') === false &&
        canAccess('field_je', 'trace') === false &&
        canAccess('desk_operator', 'agentic') === true,
      'roles.ts access matrix & read-only flags match intended scope'
    );

    // 2. AccessGate checks across previously unguarded admin/staff views
    console.log('\n📋 2. Static UI AccessGate checks on admin/staff pages');
    const gateChecks = [
      ['src/components/pages/admin/CommandCenterView.tsx', 'module="command"'],
      ['src/components/pages/admin/CaseFileView.tsx', 'module="grid"'],
      ['src/app/staff/agents-hub/page.tsx', 'module="agents_hub"'],
      ['src/app/trace/page.tsx', 'module="trace"'],
      ['src/app/staff/agentic-tools/page.tsx', 'module="agentic"'],
      ['src/app/agents/page.tsx', 'module="trace"'],
      ['src/app/staff/incidents/[id]/page.tsx', 'module="agents_hub"'],
    ];
    for (const [rel, expectedAttr] of gateChecks) {
      const src = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
      assert(src.includes('<AccessGate') && src.includes(expectedAttr), `${rel} enforces <AccessGate ${expectedAttr}>`);
    }
    const incidentsSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/app/staff/incidents/[id]/page.tsx'), 'utf8');
    assert(incidentsSrc.includes('<AdminShell>'), 'src/app/staff/incidents/[id]/page.tsx wraps content in <AdminShell>');
    const sharedSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/pages/admin/shared.tsx'), 'utf8');
    assert(!sharedSrc.includes("designation === 'citizen' ? 'admin'"), 'AccessGate never elevates citizen designation to admin');

    // 3. Seed isolated DB users and sensitive/routine test records
    const pass = 'Task13Rbac#2026';
    const dept = await libPrisma.department.findFirst({ where: { is_active: true } });
    const zone = await libPrisma.departmentZone.findFirst({ where: { department_id: dept.id } });

    async function ensureUser(email, name, role, extra = {}) {
      return await libPrisma.user.upsert({
        where: { email },
        update: { name, role, password_hash: hashPassword(pass), ...extra },
        create: { name, email, role, password_hash: hashPassword(pass), ...extra },
      });
    }

    const adminUser = await ensureUser('admin.t13rbac@nagarpalika-test.com', 'Admin T13', 'ADMIN');
    const seniorUser = await ensureUser('senior.t13rbac@nagarpalika-test.com', 'Senior T13', 'SENIOR_OFFICER');
    const supUser = await ensureUser('sup.t13rbac@nagarpalika-test.com', 'Supervisor T13', 'DEPARTMENT_SUPERVISOR', {
      department_id: dept.id,
    });
    const clerkUser = await ensureUser('clerk.t13rbac@nagarpalika-test.com', 'Clerk T13', 'CFC_CLERK');
    const fieldUser = await ensureUser('field.t13rbac@nagarpalika-test.com', 'Field T13', 'FIELD_OFFICER', {
      department_id: dept.id,
    });
    const secretCit = await ensureUser(
      'secret.cit.t13@nagarpalika-test.com',
      'SecretCitizen AlphaT13',
      'CITIZEN',
      { phone: '+91 98229 77777' }
    );

    const sensToken = `MH-MC-2026-T13SENS-${Date.now().toString().slice(-5)}`;
    const routToken = `MH-MC-2026-T13ROUT-${Date.now().toString().slice(-5)}`;
    const sensitiveSecrets = [
      'SECRET_BRIBE_WHISTLEBLOWER_T13',
      'Secret Vigilance Lane 99',
      'SecretCitizen AlphaT13',
      '98229 77777',
      'secret.cit.t13@nagarpalika-test.com',
    ];

    const sensComplaint = await libPrisma.complaint.create({
      data: {
        complaint_id: sensToken,
        citizen_id: secretCit.id,
        original_text: 'SECRET_BRIBE_WHISTLEBLOWER_T13 demanding bribe at Secret Vigilance Lane 99',
        language: 'en',
        category: 'Bribery / Harassment Secret Category',
        subcategory: 'Vigilance T13',
        description: 'SECRET_BRIBE_WHISTLEBLOWER_T13 report for confidential oversight',
        location: 'Secret Vigilance Lane 99, Sector Z',
        urgency: 'HIGH',
        priority: 'CRITICAL',
        status: 'HUMAN_REVIEW_REQUIRED',
        department_id: dept.id,
        zone_id: zone ? zone.id : null,
        sensitive_flag: true,
        identity_protection_flag: true,
        confidence_score: 0.91,
        sla_deadline: new Date(Date.now() + 24 * 3600 * 1000),
        created_by: secretCit.id,
      },
    });

    const routComplaint = await libPrisma.complaint.create({
      data: {
        complaint_id: routToken,
        citizen_id: secretCit.id,
        original_text: 'Routine streetlight bulb out on Main Avenue',
        language: 'en',
        category: 'Streetlight Outage',
        description: 'Routine streetlight outage near bus stand',
        location: 'Main Avenue, Ward 1',
        urgency: 'MEDIUM',
        priority: 'MEDIUM',
        status: 'REGISTERED',
        department_id: dept.id,
        zone_id: zone ? zone.id : null,
        sensitive_flag: false,
        identity_protection_flag: false,
        confidence_score: 0.95,
        sla_deadline: new Date(Date.now() + 48 * 3600 * 1000),
        created_by: secretCit.id,
      },
    });

    const sensHr = await libPrisma.humanReview.create({
      data: {
        complaint_id: sensComplaint.id,
        status: 'PENDING',
        review_reason: 'SECRET_BRIBE_WHISTLEBLOWER_T13 confidential review task',
      },
    });

    const sensInc = await libPrisma.rootIncident.create({
      data: {
        incident_code: `INC-T13-${Date.now().toString().slice(-5)}`,
        title: 'Cluster T13 Privacy Test',
        department_id: dept.id,
        description: 'Cluster wrapper for privacy test',
      },
    });
    await libPrisma.complaint.update({
      where: { id: sensComplaint.id },
      data: { root_incident_id: sensInc.id },
    });

    await libPrisma.complaintEvent.create({
      data: {
        complaint_id: sensComplaint.id,
        event_type: 'COMPLAINT_REGISTERED',
        actor_id: secretCit.id,
        actor_role: 'CITIZEN',
        description: 'SECRET_BRIBE_WHISTLEBLOWER_T13 private event trail',
      },
    });

    await libPrisma.inspectionReport.create({
      data: {
        complaint_id: sensComplaint.id,
        inspector_id: fieldUser.id,
        findings: 'SECRET_BRIBE_WHISTLEBLOWER_T13 sensitive site finding',
        recommended_action: 'Confidential audit',
        estimated_cost: 12000,
        severity: 'HIGH',
      },
    });

    await libPrisma.approval.create({
      data: {
        complaint_id: sensComplaint.id,
        approver_id: seniorUser.id,
        approval_type: 'SENSITIVE_CLOSURE',
        status: 'PENDING',
        comments: 'SECRET_BRIBE_WHISTLEBLOWER_T13 approval note',
      },
    });

    await libPrisma.auditLog.create({
      data: {
        user_id: adminUser.id,
        actor_type: 'AI_SYSTEM',
        agent_name: 'POLICY_AGENT',
        action: 'POLICY_EVALUATION',
        entity_type: 'Complaint',
        entity_id: sensComplaint.id,
        complaint_id: sensComplaint.id,
        reasoning: 'SECRET_BRIBE_WHISTLEBLOWER_T13 flagged sensitive at Secret Vigilance Lane 99',
        new_values: JSON.stringify({ complaint_id: sensComplaint.id, sensitive: true }),
      },
    });

    // Ensure officer row for field user (so assign/other checks work cleanly)
    await libPrisma.officer.upsert({
      where: { user_id: fieldUser.id },
      update: { department_id: dept.id },
      create: {
        user_id: fieldUser.id,
        department_id: dept.id,
        designation: 'field_je',
        employee_id: `EMP-T13-${Date.now().toString().slice(-5)}`,
        phone: '+91 98220 99111',
        badge_no: 'BDG-T13',
      },
    });

    await libPrisma.$disconnect();

    // 4. Spawn isolated Next.js dev server
    console.log('\n📋 3. HTTP RBAC, Auditor Provisioning & Sensitive Privacy Verification');
    const PORT = 3107;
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
          SESSION_SECRET: 'task13-rbac-privacy-secret-key',
          EMAIL_MODE: 'simulated',
        },
        stdio: 'ignore',
      }
    );

    let ready = false;
    for (let i = 0; i < 60; i++) {
      try {
        const ping = await httpRequest(`${baseUrl}/api/departments`);
        if (ping && ping.statusCode === 200) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 1000));
    }
    assert(ready, `Isolated HTTP server booted on PORT ${PORT}`);
    if (!ready) throw new Error('Test server failed to start');

    async function login(email) {
      const r = await httpRequest(
        `${baseUrl}/api/auth/login`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        { email, password: pass }
      );
      return { res: r, cookie: extractCookie(r) };
    }

    const adminLogin = await login(adminUser.email);
    const seniorLogin = await login(seniorUser.email);
    const supLogin = await login(supUser.email);
    const clerkLogin = await login(clerkUser.email);
    const fieldLogin = await login(fieldUser.email);
    const citLogin = await login(secretCit.email);

    // 4a. Provision AUDITOR account via POST /api/admin-accounts (must become AUDITOR, NOT ADMIN)
    const auditorEmail = `auditor.t13.${Date.now()}@nagarpalika-test.com`;
    const createAud = await httpRequest(
      `${baseUrl}/api/admin-accounts`,
      { method: 'POST', headers: { Cookie: adminLogin.cookie, 'Content-Type': 'application/json' } },
      {
        full_name: 'Auditor T13 Account',
        email: auditorEmail,
        post: 'auditor',
        password: pass,
      }
    );
    assert(createAud.statusCode === 201, `ADMIN provisioned auditor account (status=${createAud.statusCode})`);

    const audLogin = await login(auditorEmail);
    assert(
      audLogin.res.statusCode === 200 && audLogin.res.json?.user?.role === 'AUDITOR',
      `Provisioned auditor signs in with role === 'AUDITOR' (got ${audLogin.res.json?.user?.role})`
    );
    const auditorCookie = audLogin.cookie;

    // 4b. Unauth & wrong-role guards on /api/analytics and DELETE /api/sla-rules
    const analyticsUnauth = await httpRequest(`${baseUrl}/api/analytics`);
    const analyticsCit = await httpRequest(`${baseUrl}/api/analytics`, { headers: { Cookie: citLogin.cookie } });
    const analyticsAud = await httpRequest(`${baseUrl}/api/analytics`, { headers: { Cookie: auditorCookie } });
    const analyticsClerk = await httpRequest(`${baseUrl}/api/analytics`, { headers: { Cookie: clerkLogin.cookie } });
    assert(
      analyticsUnauth.statusCode === 401 &&
        analyticsCit.statusCode === 403 &&
        analyticsAud.statusCode === 200 &&
        analyticsClerk.statusCode === 200,
      `GET /api/analytics enforces 401 unauth (${analyticsUnauth.statusCode}), 403 citizen (${analyticsCit.statusCode}), 200 staff/auditor (${analyticsAud.statusCode}/${analyticsClerk.statusCode})`
    );

    const slaDelUnauth = await httpRequest(
      `${baseUrl}/api/sla-rules`,
      { method: 'DELETE', headers: { 'Content-Type': 'application/json' } },
      { kind: 'holiday', id: 999999 }
    );
    const slaDelChecks = await Promise.all(
      [
        ['CITIZEN', citLogin.cookie],
        ['AUDITOR', auditorCookie],
        ['CFC_CLERK', clerkLogin.cookie],
        ['DEPARTMENT_SUPERVISOR', supLogin.cookie],
        ['SENIOR_OFFICER', seniorLogin.cookie],
      ].map(async ([role, cookie]) => {
        const res = await httpRequest(
          `${baseUrl}/api/sla-rules`,
          { method: 'DELETE', headers: { Cookie: cookie, 'Content-Type': 'application/json' } },
          { kind: 'holiday', id: 999999 }
        );
        return [role, res.statusCode];
      })
    );
    assert(
      slaDelUnauth.statusCode === 401 && slaDelChecks.every(([, code]) => code === 403),
      `DELETE /api/sla-rules returns 401 unauth and 403 for all non-ADMIN roles: ${JSON.stringify(slaDelChecks)}`
    );

    // 4c. AUDITOR allowed GETs vs blocked writes (all 403)
    const auditorReads = ['/api/audit', '/api/audit-logs', '/api/sla-rules', '/api/governance', '/api/grievances', '/api/complaints'];
    const readStatuses = await Promise.all(
      auditorReads.map(async (p) => [p, (await httpRequest(`${baseUrl}${p}`, { headers: { Cookie: auditorCookie } })).statusCode])
    );
    assert(
      readStatuses.every(([, code]) => code === 200),
      `AUDITOR can GET read-only audit/governance/grievance endpoints: ${JSON.stringify(readStatuses)}`
    );

    const auditorWriteTargets = [
      ['POST', '/api/admin-accounts', { full_name: 'X', email: 'x@x.com', post: 'clerk', password: pass }],
      ['PUT', '/api/grievances', { id: routComplaint.id, status: 'closed' }],
      ['POST', '/api/grievances', { title: 'x', description: 'y', category: 'water' }],
      ['POST', '/api/complaints', { original_text: 'x', category: 'water', description: 'y', location: 'z', department_id: dept.id }],
      ['PATCH', `/api/complaints/${routComplaint.id}`, { priority: 'HIGH' }],
      ['POST', `/api/complaints/${routComplaint.id}/assign`, { officer_id: 'fake' }],
      ['POST', `/api/complaints/${routComplaint.id}/status`, { to_status: 'TRIAGED' }],
      ['POST', `/api/complaints/${routComplaint.id}/resolve`, { actions_taken: 'fake' }],
      ['POST', `/api/complaints/${routComplaint.id}/close`, { closure_remarks: 'fake' }],
      ['POST', '/api/events', { grievance_id: routComplaint.id, remarks: 'auditor note' }],
      ['POST', '/api/audit', { entity: 'grievance', entity_id: routComplaint.id, action: 'TEST', details: 'x' }],
      ['POST', '/api/inspections', { grievance_id: routComplaint.id, findings: '1234567890', estimated_cost: 100 }],
      ['POST', '/api/approvals', { grievance_id: routComplaint.id, decision: 'sanctioned', remarks: '123456' }],
      ['POST', '/api/ledger', { grievance_id: routComplaint.id, approved_amount: 100 }],
      ['PUT', '/api/governance', { confidence_threshold: 0.5 }],
      ['PUT', '/api/sla-rules', { kind: 'tier', id: 1, threshold_pct: 50 }],
      ['POST', '/api/workforce', { staff_id: '1', ward_id: '1' }],
      ['POST', '/api/agent/tools/execute', { action: 'UPDATE_DB', complaintId: routComplaint.id }],
      ['POST', '/api/root-incidents', { action: 'DETECT_CLUSTER', category: 'Water Supply', description: 'test' }],
      ['POST', '/api/duplicates', { action: 'SCAN' }],
      ['POST', '/api/sla-risks', { action: 'RUN_MONITORING' }],
      ['POST', `/api/human-review/${sensHr.id}/action`, { action: 'APPROVE' }],
      ['POST', '/api/admin/emails', { action: 'TEST_SEND' }],
      ['POST', '/api/upload', { contentType: 'image/jpeg', fileBase64: 'abc' }],
    ];
    const audWriteFailures = [];
    for (const [m, p, b] of auditorWriteTargets) {
      const r = await httpRequest(
        `${baseUrl}${p}`,
        { method: m, headers: { Cookie: auditorCookie, 'Content-Type': 'application/json' } },
        b
      );
      if (r.statusCode !== 403) audWriteFailures.push(`${m} ${p}->${r.statusCode}`);
    }
    assert(
      audWriteFailures.length === 0,
      `AUDITOR blocked (403) across all ${auditorWriteTargets.length} write endpoints${audWriteFailures.length ? ' (Failed: ' + audWriteFailures.join(', ') + ')' : ''}`
    );

    // 4d. Sensitive-complaint & PII redaction for junior roles (CFC_CLERK, FIELD_OFFICER) and AUDITOR
    for (const [roleName, cookie] of [
      ['CFC_CLERK', clerkLogin.cookie],
      ['FIELD_OFFICER', fieldLogin.cookie],
      ['AUDITOR', auditorCookie],
    ]) {
      const grvList = await httpRequest(`${baseUrl}/api/grievances?limit=50`, { headers: { Cookie: cookie } });
      const sensUiRow = (grvList.json || []).find((x) => x.token === sensToken);
      const routUiRow = (grvList.json || []).find((x) => x.token === routToken);
      assert(
        grvList.statusCode === 200 &&
          Boolean(sensUiRow) &&
          sensUiRow.sensitive_redacted === true &&
          sensUiRow.token === sensToken &&
          Boolean(sensUiRow.due_at) &&
          Boolean(sensUiRow.status) &&
          !containsAnySecret(sensUiRow, sensitiveSecrets) &&
          Boolean(routUiRow) &&
          !routUiRow.sensitive_redacted,
        `${roleName} GET /api/grievances redacts sensitive row to token/status/SLA only while leaving routine row intact`
      );

      const grvById = await httpRequest(`${baseUrl}/api/grievances?id=${sensComplaint.id}`, {
        headers: { Cookie: cookie },
      });
      assert(
        grvById.statusCode === 200 &&
          Array.isArray(grvById.json) &&
          grvById.json[0]?.sensitive_redacted === true &&
          !containsAnySecret(grvById.json, sensitiveSecrets),
        `${roleName} GET /api/grievances?id=<sensitive> returns zero sensitive text/PII`
      );

      const compList = await httpRequest(`${baseUrl}/api/complaints?limit=50`, { headers: { Cookie: cookie } });
      const sensCompRow = (compList.json?.complaints || []).find((x) => x.complaint_id === sensToken);
      assert(
        compList.statusCode === 200 &&
          Boolean(sensCompRow) &&
          sensCompRow.sensitive_redacted === true &&
          !containsAnySecret(sensCompRow, sensitiveSecrets),
        `${roleName} GET /api/complaints redacts sensitive row cleanly`
      );

      const compDetail = await httpRequest(`${baseUrl}/api/complaints/${sensComplaint.id}`, {
        headers: { Cookie: cookie },
      });
      const compTrace = await httpRequest(`${baseUrl}/api/complaints/${sensComplaint.id}/trace?view=OFFICER`, {
        headers: { Cookie: cookie },
      });
      const compEvents = await httpRequest(`${baseUrl}/api/events?grievance_id=${sensComplaint.id}`, {
        headers: { Cookie: cookie },
      });
      const compInsp = await httpRequest(`${baseUrl}/api/inspections?grievance_id=${sensComplaint.id}`, {
        headers: { Cookie: cookie },
      });
      const compAppr = await httpRequest(`${baseUrl}/api/approvals?grievance_id=${sensComplaint.id}`, {
        headers: { Cookie: cookie },
      });
      assert(
        compDetail.statusCode === 403 &&
          compTrace.statusCode === 403 &&
          compEvents.statusCode === 403 &&
          compInsp.statusCode === 403 &&
          compAppr.statusCode === 403,
        `${roleName} receives 403 on sensitive detail, trace, events, inspections, and approvals endpoints`
      );

      const hrList = await httpRequest(`${baseUrl}/api/human-review?status=ALL`, { headers: { Cookie: cookie } });
      const hrEntry = (hrList.json?.reviews || []).find((r) => r.complaint_id === sensComplaint.id);
      assert(
        hrList.statusCode === 200 &&
          Boolean(hrEntry) &&
          hrEntry.sensitive_redacted === true &&
          !containsAnySecret(hrEntry, sensitiveSecrets),
        `${roleName} GET /api/human-review redacts sensitive queue entry cleanly`
      );

      const incDetail = await httpRequest(`${baseUrl}/api/root-incidents?id=${sensInc.id}`, {
        headers: { Cookie: cookie },
      });
      assert(
        incDetail.statusCode === 200 && !containsAnySecret(incDetail.json?.incident?.complaints, sensitiveSecrets),
        `${roleName} GET /api/root-incidents redacts linked sensitive complaint PII/details`
      );

      const auditUi = await httpRequest(`${baseUrl}/api/audit?limit=100`, { headers: { Cookie: cookie } });
      const auditApi = await httpRequest(`${baseUrl}/api/audit-logs?limit=100`, { headers: { Cookie: cookie } });
      assert(
        auditUi.statusCode === 200 &&
          auditApi.statusCode === 200 &&
          !containsAnySecret(auditUi.json, sensitiveSecrets) &&
          !containsAnySecret(auditApi.json, sensitiveSecrets),
        `${roleName} /api/audit and /api/audit-logs redact sensitive complaint details`
      );
    }

    // 4e. Authorized roles (DEPARTMENT_SUPERVISOR, SENIOR_OFFICER, ADMIN) still receive full sensitive details
    for (const [roleName, cookie] of [
      ['DEPARTMENT_SUPERVISOR', supLogin.cookie],
      ['SENIOR_OFFICER', seniorLogin.cookie],
      ['ADMIN', adminLogin.cookie],
    ]) {
      const [gRes, cRes, tRes, eRes] = await Promise.all([
        httpRequest(`${baseUrl}/api/grievances?id=${sensComplaint.id}`, { headers: { Cookie: cookie } }),
        httpRequest(`${baseUrl}/api/complaints/${sensComplaint.id}`, { headers: { Cookie: cookie } }),
        httpRequest(`${baseUrl}/api/complaints/${sensComplaint.id}/trace?view=OFFICER`, { headers: { Cookie: cookie } }),
        httpRequest(`${baseUrl}/api/events?grievance_id=${sensComplaint.id}`, { headers: { Cookie: cookie } }),
      ]);
      assert(
        gRes.statusCode === 200 &&
          !gRes.json?.[0]?.sensitive_redacted &&
          cRes.statusCode === 200 &&
          cRes.json?.complaint?.description?.includes('SECRET_BRIBE_WHISTLEBLOWER_T13') &&
          tRes.statusCode === 200 &&
          eRes.statusCode === 200,
        `${roleName} retains full authorized access to sensitive complaint, trace, and events`
      );
    }

    // Junior officer cannot act on sensitive human review
    const clerkHrAct = await httpRequest(
      `${baseUrl}/api/human-review/${sensHr.id}/action`,
      { method: 'POST', headers: { Cookie: clerkLogin.cookie, 'Content-Type': 'application/json' } },
      { action: 'APPROVE' }
    );
    assert(clerkHrAct.statusCode === 403, `CFC_CLERK blocked (403) from acting on sensitive Human Review`);
  } catch (err) {
    console.error('❌ Test runner error:', err);
    failed++;
  } finally {
    if (serverChild && !serverChild.killed) {
      try {
        serverChild.kill('SIGTERM');
      } catch {}
    }
    await new Promise((r) => setTimeout(r, 800));
    if (libCtx) libCtx.cleanup();
    dbCtx.cleanup();
  }

  console.log(`\n📊 SUMMARY: ${passed} Passed, ${failed} Failed`);
  process.exit(failed === 0 ? 0 : 1);
}

run();
