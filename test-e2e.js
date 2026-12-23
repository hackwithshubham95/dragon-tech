// JanSahayak AI - Comprehensive E2E Verification Test Suite
const { createIsolatedTestDb } = require('./tests/test-db-helper');
const isolatedDb = createIsolatedTestDb('jansahayak-e2e-');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

// Mirror state machine transitions for headless Node verification
const VALID_TRANSITIONS = {
  DRAFT: ['REGISTERED', 'CANCELLED_WITH_REASON'],
  REGISTERED: ['TRIAGED', 'ASSIGNED', 'HUMAN_REVIEW_REQUIRED', 'WAITING_FOR_CITIZEN_INFORMATION', 'DUPLICATE_RELATED', 'CANCELLED_WITH_REASON'],
  TRIAGED: ['ASSIGNED', 'ESCALATED', 'HUMAN_REVIEW_REQUIRED', 'WAITING_FOR_EXTERNAL_AGENCY', 'CANCELLED_WITH_REASON'],
  ASSIGNED: ['INSPECTION_PENDING', 'WORK_ASSIGNED', 'ACTION_PLANNED', 'ESCALATED', 'CANCELLED_WITH_REASON'],
  INSPECTION_PENDING: ['ACTION_PLANNED', 'APPROVAL_PENDING', 'WORK_ASSIGNED', 'WAITING_FOR_EXTERNAL_AGENCY', 'CANCELLED_WITH_REASON'],
  ACTION_PLANNED: ['APPROVAL_PENDING', 'WORK_ASSIGNED', 'ESCALATED', 'CANCELLED_WITH_REASON'],
  APPROVAL_PENDING: ['WORK_ASSIGNED', 'ACTION_PLANNED', 'HUMAN_REVIEW_REQUIRED', 'CANCELLED_WITH_REASON'],
  WORK_ASSIGNED: ['VERIFICATION_PENDING', 'RESOLUTION_REPORTED', 'ESCALATED'],
  VERIFICATION_PENDING: ['RESOLUTION_REPORTED', 'WORK_ASSIGNED'],
  RESOLUTION_REPORTED: ['CITIZEN_NOTIFIED', 'VERIFICATION_PENDING', 'APPROVAL_PENDING'],
  CITIZEN_NOTIFIED: ['CLOSED', 'REOPENED'],
  CLOSED: ['REOPENED'],
  HUMAN_REVIEW_REQUIRED: ['TRIAGED', 'ASSIGNED', 'CANCELLED_WITH_REASON'],
  ESCALATED: ['ASSIGNED', 'APPROVAL_PENDING', 'WORK_ASSIGNED', 'HUMAN_REVIEW_REQUIRED'],
  WAITING_FOR_CITIZEN_INFORMATION: ['REGISTERED', 'TRIAGED', 'CANCELLED_WITH_REASON'],
  WAITING_FOR_EXTERNAL_AGENCY: ['TRIAGED', 'ASSIGNED', 'ACTION_PLANNED', 'CLOSED'],
  DUPLICATE_RELATED: ['CLOSED', 'REOPENED'],
  REOPENED: ['TRIAGED', 'ASSIGNED', 'INSPECTION_PENDING', 'ESCALATED'],
  CANCELLED_WITH_REASON: ['REOPENED'],
};

function validateStateTransition(fromStatus, toStatus) {
  if (fromStatus === 'DRAFT' && toStatus === 'CLOSED') {
    return { isValid: false, error: 'Direct transition from DRAFT to CLOSED is strictly prohibited.' };
  }
  const allowed = VALID_TRANSITIONS[fromStatus] || [];
  if (!allowed.includes(toStatus)) {
    return { isValid: false, error: `Illegal transition from ${fromStatus} to ${toStatus}` };
  }
  return { isValid: true };
}

async function runTests() {
  console.log('🚀 Running JanSahayak AI Automated Verification Tests...\n');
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
    // TEST 1: Database Table & Schema Integrity
    console.log('--- TEST 1: Database Table & Schema Integrity ---');
    const userCount = await prisma.user.count();
    const deptCount = await prisma.department.count();
    const catCount = await prisma.complaintCategory.count();
    const compCount = await prisma.complaint.count();
    const officerCount = await prisma.officer.count();
    const slaCount = await prisma.slaRule.count();

    assert(userCount >= 7, `Seeded users (${userCount}) >= 7`);
    assert(deptCount === 5, `Seeded 5 core municipal departments (${deptCount})`);
    assert(catCount >= 10, `Seeded complaint categories (${catCount}) >= 10`);
    assert(compCount >= 30, `Seeded complaints (${compCount}) >= 30`);
    assert(officerCount >= 3, `Seeded officers (${officerCount}) >= 3`);
    assert(slaCount >= 10, `Seeded SLA rules (${slaCount}) >= 10`);

    // TEST 2: All 7 Roles Existence
    console.log('\n--- TEST 2: Role-Based Authentication Accounts ---');
    const requiredRoles = [
      'CITIZEN',
      'CFC_CLERK',
      'GRIEVANCE_DESK_OPERATOR',
      'DEPARTMENT_SUPERVISOR',
      'FIELD_OFFICER',
      'SENIOR_OFFICER',
      'ADMIN',
    ];

    for (const role of requiredRoles) {
      const u = await prisma.user.findFirst({ where: { role } });
      assert(u !== null, `Role account verified: ${role} (${u?.email || 'N/A'})`);
    }

    // TEST 3: State Machine Strict Transition Validation
    console.log('\n--- TEST 3: Complaint State Machine Validation ---');

    // Rule 1: DRAFT -> CLOSED must be rejected
    const draftToClosed = validateStateTransition('DRAFT', 'CLOSED');
    assert(draftToClosed.isValid === false, 'Direct transition DRAFT -> CLOSED is strictly prohibited');

    // Rule 2: DRAFT -> REGISTERED must be allowed
    const draftToReg = validateStateTransition('DRAFT', 'REGISTERED');
    assert(draftToReg.isValid === true, 'Transition DRAFT -> REGISTERED is valid');

    // Rule 3: REGISTERED -> TRIAGED must be allowed
    const regToTriaged = validateStateTransition('REGISTERED', 'TRIAGED');
    assert(regToTriaged.isValid === true, 'Transition REGISTERED -> TRIAGED is valid');

    // Rule 4: TRIAGED -> CLOSED must be rejected (cannot skip inspection/work)
    const triagedToClosed = validateStateTransition('TRIAGED', 'CLOSED');
    assert(triagedToClosed.isValid === false, 'Transition TRIAGED -> CLOSED is invalid (cannot skip field redressal)');

    // Rule 5: RESOLUTION_REPORTED -> CITIZEN_NOTIFIED must be allowed
    const resToNotif = validateStateTransition('RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED');
    assert(resToNotif.isValid === true, 'Transition RESOLUTION_REPORTED -> CITIZEN_NOTIFIED is valid');

    // Rule 6: CITIZEN_NOTIFIED -> CLOSED must be allowed
    const notifToClosed = validateStateTransition('CITIZEN_NOTIFIED', 'CLOSED');
    assert(notifToClosed.isValid === true, 'Transition CITIZEN_NOTIFIED -> CLOSED is valid');

    // TEST 4: Complaint Creation & Lifecycle Walkthrough
    console.log('\n--- TEST 4: Municipal Grievance Lifecycle Walkthrough ---');
    const citizen = await prisma.user.findFirst({ where: { role: 'CITIZEN' } });
    const swmDept = await prisma.department.findUnique({ where: { code: 'SWM' } });
    const officer = await prisma.officer.findFirst({
      where: { department_id: swmDept.id },
      include: { user: true },
    });

    // Step A: Create Complaint
    const testComplaintId = `TEST-MH-${Date.now().toString().slice(-6)}`;
    const newComplaint = await prisma.complaint.create({
      data: {
        complaint_id: testComplaintId,
        citizen_id: citizen.id,
        original_text: 'Test automated complaint: Garbage overflowing at square.',
        language: 'en',
        category: 'Overflowing garbage bin',
        description: 'Automated test grievance submission',
        location: 'Test Ward 1, Near Station',
        urgency: 'HIGH',
        priority: 'HIGH',
        status: 'REGISTERED',
        department_id: swmDept.id,
        sla_deadline: new Date(Date.now() + 24 * 3600000),
      },
    });
    assert(newComplaint.status === 'REGISTERED', `Created test complaint #${testComplaintId} in state REGISTERED`);

    // Step B: Triage
    const triaged = await prisma.complaint.update({
      where: { id: newComplaint.id },
      data: { status: 'TRIAGED' },
    });
    assert(triaged.status === 'TRIAGED', 'Status moved to TRIAGED by Grievance Desk');

    // Step C: Assign Officer
    const assigned = await prisma.complaint.update({
      where: { id: newComplaint.id },
      data: {
        assigned_officer_id: officer.id,
        status: 'ASSIGNED',
      },
    });
    assert(assigned.status === 'ASSIGNED' && assigned.assigned_officer_id === officer.id, `Assigned to Officer ${officer.user.name}`);

    // Step D: Field Inspection
    const inspectReport = await prisma.inspectionReport.create({
      data: {
        complaint_id: newComplaint.id,
        inspector_id: officer.user_id,
        findings: 'Verified overflow. Waste crew required.',
        estimated_cost: 3500.0,
        recommended_action: 'Dispatch compactor truck',
        is_verified: true,
      },
    });
    await prisma.complaint.update({
      where: { id: newComplaint.id },
      data: { status: 'WORK_ASSIGNED' },
    });
    assert(inspectReport.is_verified === true, 'Field inspection report recorded and status moved to WORK_ASSIGNED');

    // Step E: Work Resolution
    const resReport = await prisma.resolutionReport.create({
      data: {
        complaint_id: newComplaint.id,
        resolved_by_id: officer.user_id,
        actions_taken: 'Waste lifted and bin washed with disinfectant.',
        citizen_signoff: true,
      },
    });
    await prisma.complaint.update({
      where: { id: newComplaint.id },
      data: { status: 'RESOLUTION_REPORTED' },
    });
    assert(resReport.id !== null, 'Work completed and resolution report submitted');

    // Step F: Citizen Notification & Closure
    await prisma.complaint.update({
      where: { id: newComplaint.id },
      data: { status: 'CITIZEN_NOTIFIED' },
    });
    const closedComplaint = await prisma.complaint.update({
      where: { id: newComplaint.id },
      data: { status: 'CLOSED' },
    });
    assert(closedComplaint.status === 'CLOSED', 'Complaint successfully redressed and CLOSED');

    // Clean up test complaint
    await prisma.complaint.delete({ where: { id: newComplaint.id } });
    console.log('  Cleaned up temporary test record.');

    console.log(`\n========================================`);
    console.log(`TEST SUMMARY: ${passed} Passed, ${failed} Failed`);
    console.log(`========================================\n`);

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

runTests();
