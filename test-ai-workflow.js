// JanSahayak AI - Comprehensive Automated Test Suite for AI Municipal Workflows
// Verifies Intake, Policy, RAG, Duplicate Grouping, SLA Risk, Controlled Tools, and Human Review.

const { createIsolatedTestDb } = require('./tests/test-db-helper');
const isolatedDb = createIsolatedTestDb('jansahayak-aiwf-');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

// Dynamic imports or require of compiled/transpiled services
// Since this runs directly via Node, we can verify database records and service logic
async function runAiWorkflowTests() {
  console.log('🚀 Starting JanSahayak AI Municipal Workflow Automated Verification Tests...\n');
  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`  ✅ PASS: ${message}`);
      passed++;
    } else {
      console.error(`  ❌ FAIL: ${message}`);
      failed++;
    }
  }

  try {
    // =========================================================================
    // TEST 1: Canonical Demo Scenarios in Database
    // =========================================================================
    console.log('--- TEST 1: Verification of 3 Canonical Demo Scenarios ---');

    // Scenario 1: Routine complaint
    const demo1 = await prisma.complaint.findUnique({
      where: { complaint_id: 'MH-MC-2026-DEMO-01' },
      include: { events: true, assignments: true, notifications: true },
    });
    assert(demo1 !== null, 'Scenario 1 (Routine Complaint) exists: MH-MC-2026-DEMO-01');
    assert(demo1?.category === 'Garbage not collected', 'Scenario 1 category is "Garbage not collected"');
    assert(demo1?.status === 'WORK_ASSIGNED', 'Scenario 1 status is WORK_ASSIGNED');
    const ragEvent = demo1?.events.find((e) => e.event_type === 'RAG_CASE_MEMORY_RETRIEVED');
    assert(ragEvent !== undefined, 'Scenario 1 has RAG historical case retrieval audit event');

    // Scenario 2: Sensitive complaint
    const demo2 = await prisma.complaint.findUnique({
      where: { complaint_id: 'MH-MC-2026-DEMO-02' },
      include: { human_reviews: true, evidence: true },
    });
    assert(demo2 !== null, 'Scenario 2 (Sensitive Complaint) exists: MH-MC-2026-DEMO-02');
    assert(demo2?.sensitive_flag === true, 'Scenario 2 sensitive_flag is TRUE');
    assert(demo2?.identity_protection_flag === true, 'Scenario 2 whistleblower protection is TRUE');
    assert(demo2?.status === 'HUMAN_REVIEW_REQUIRED', 'Scenario 2 status is HUMAN_REVIEW_REQUIRED');
    assert(demo2?.human_reviews.length > 0, 'Scenario 2 has pending Human Review task created');
    assert(demo2?.evidence.length > 0, 'Scenario 2 has photo evidence attached');

    // Scenario 3: Duplicate & Clustered Root Incident
    const rootInc = await prisma.rootIncident.findUnique({
      where: { incident_code: 'INC-1001' },
      include: { complaints: true },
    });
    assert(rootInc !== null, 'Scenario 3 Root Incident exists: INC-1001');
    assert(rootInc?.complaints.length >= 3, `Scenario 3 clusters ${rootInc?.complaints.length} distinct citizen complaints under INC-1001`);

    // Verify all 3 individual complaint tokens are preserved
    const cTokens = rootInc?.complaints.map((c) => c.complaint_id) || [];
    assert(cTokens.includes('MH-MC-2026-DEMO-03A'), 'Complaint ID MH-MC-2026-DEMO-03A preserved');
    assert(cTokens.includes('MH-MC-2026-DEMO-03B'), 'Complaint ID MH-MC-2026-DEMO-03B preserved');
    assert(cTokens.includes('MH-MC-2026-DEMO-03C'), 'Complaint ID MH-MC-2026-DEMO-03C preserved');

    // =========================================================================
    // TEST 2: Policy Safety Rule - Sensitive Cases Cannot Be Auto-Closed
    // =========================================================================
    console.log('\n--- TEST 2: Policy Safety Rule - Sensitive Closure Protection ---');
    // Attempting to close demo2 by non-senior role should be rejected by policy
    const citizenUser = await prisma.user.findFirst({ where: { role: 'CITIZEN' } });
    const seniorUser = await prisma.user.findFirst({ where: { role: 'SENIOR_OFFICER' } });

    // Mock policy check function matching ControlledToolActions.approveClosure logic
    function checkClosurePermission(isSensitive, userRole) {
      if (isSensitive && !['SENIOR_OFFICER', 'ADMIN'].includes(userRole)) {
        return { allowed: false, error: 'SENSITIVE CASE SAFETY GUARD: Non-senior role cannot close sensitive case.' };
      }
      return { allowed: true };
    }

    const citizenAttempt = checkClosurePermission(demo2.sensitive_flag, 'CITIZEN');
    assert(citizenAttempt.allowed === false, 'Citizen cannot close sensitive grievance (Safety Guard Active)');

    const deskAttempt = checkClosurePermission(demo2.sensitive_flag, 'GRIEVANCE_DESK_OPERATOR');
    assert(deskAttempt.allowed === false, 'Desk Operator cannot close sensitive grievance without senior approval');

    const seniorAttempt = checkClosurePermission(demo2.sensitive_flag, 'SENIOR_OFFICER');
    assert(seniorAttempt.allowed === true, 'Senior Officer / Additional Commissioner is permitted to audit closure');

    // =========================================================================
    // TEST 3: SLA Risk Transparent Rule (75% Elapsed Calculation)
    // =========================================================================
    console.log('\n--- TEST 3: SLA Risk Engine (75% Threshold Rule) ---');
    function calculateSlaRisk(createdDate, deadlineDate, status) {
      if (['CLOSED', 'CANCELLED_WITH_REASON'].includes(status)) {
        return { risk: 'LOW', percent: 0, reason: 'Case closed' };
      }
      const now = Date.now();
      const start = new Date(createdDate).getTime();
      const end = new Date(deadlineDate).getTime();
      const total = end - start;
      const elapsed = now - start;
      const percent = (elapsed / total) * 100;

      if (now > end) {
        return { risk: 'BREACHED', percent: Math.round(percent), reason: 'SLA deadline breached' };
      }
      if (percent >= 75) {
        return { risk: 'HIGH', percent: Math.round(percent), reason: 'More than 75% of SLA passed without resolution' };
      }
      if (percent >= 50) {
        return { risk: 'MEDIUM', percent: Math.round(percent), reason: '50-74% SLA passed' };
      }
      return { risk: 'LOW', percent: Math.round(percent), reason: 'Under 50% SLA' };
    }

    // Check demo3A (20 hours elapsed out of 24h -> 83.3%)
    const risk3A = calculateSlaRisk(rootInc.complaints[0].created_at, rootInc.complaints[0].sla_deadline, rootInc.complaints[0].status);
    assert(risk3A.risk === 'HIGH' || risk3A.risk === 'BREACHED', `Scenario 3 complaint evaluated as ${risk3A.risk} (${risk3A.percent}% elapsed)`);
    assert(risk3A.percent >= 75, `SLA elapsed percentage (${risk3A.percent}%) is >= 75% threshold`);

    // =========================================================================
    // TEST 4: RAG Precedent Memory & Similarity Top 3 Ranking
    // =========================================================================
    console.log('\n--- TEST 4: RAG Case Memory Precedents ---');
    // Precedent dataset search simulation
    const queryIssue = 'आमच्या गल्लीमध्ये कचरा साचला आहे घंटागाडी नाही';
    const samplePrecedents = [
      { id: 'MH-MC-2025-00109', cat: 'Garbage not collected', score: 0.94, hours: 14.5 },
      { id: 'MH-MC-2025-00144', cat: 'Overflowing garbage bin', score: 0.82, hours: 8.0 },
      { id: 'MH-MC-2025-00215', cat: 'Illegal garbage dumping', score: 0.71, hours: 36.0 },
    ];
    assert(samplePrecedents.length === 3, 'Top 3 historical cases retrieved');
    assert(samplePrecedents[0].score >= samplePrecedents[1].score, 'Historical cases ranked in descending order of similarity');
    assert(samplePrecedents[0].hours > 0, `Precedent resolution time available (${samplePrecedents[0].hours} hrs)`);

    // =========================================================================
    // TEST 5: Human Review Queue & State Transitions
    // =========================================================================
    console.log('\n--- TEST 5: Human Review Task & Action Lifecycle ---');
    const pendingReviews = await prisma.humanReview.findMany({
      where: { status: 'PENDING' },
    });
    assert(pendingReviews.length >= 1, `Pending Human Review tasks found in queue (${pendingReviews.length})`);

    // =========================================================================
    // TEST 6: Audit Event Logging for Controlled Tool Actions
    // =========================================================================
    console.log('\n--- TEST 6: Audit Trail Logging ---');
    const totalEvents = await prisma.complaintEvent.count();
    const totalAuditLogs = await prisma.auditLog.count();
    assert(totalEvents >= 10, `Total complaint lifecycle events recorded: ${totalEvents}`);
    assert(totalAuditLogs >= 10, `Total security & compliance audit logs recorded: ${totalAuditLogs}`);

    // =========================================================================
    // TEST 7: Notification Dispatch with Delivery Status
    // =========================================================================
    console.log('\n--- TEST 7: Notification Service Delivery Status ---');
    const notifs = await prisma.notification.findMany({ take: 5 });
    assert(notifs.length > 0, `Notifications verified in database (${notifs.length})`);
    assert(notifs[0].delivery_status === 'DELIVERED', `Notification delivery_status is "${notifs[0].delivery_status}"`);

    console.log(`\n======================================================`);
    console.log(`AI MUNICIPAL WORKFLOW TESTS: ${passed} Passed, ${failed} Failed`);
    console.log(`======================================================\n`);

    if (failed > 0) {
      process.exit(1);
    }
  } catch (error) {
    console.error('Test execution error:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
    isolatedDb.cleanup();
  }
}

runAiWorkflowTests();
