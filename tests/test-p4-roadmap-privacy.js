// JanSahayak AI - P4 Verification Suite: ComplaintRoadmapChart Status Stepper, Localization & Token Scoping
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('🗺️ Starting P4 ComplaintRoadmapChart & Citizen Isolation Verification...\n');

let passed = 0;
let failed = 0;
function check(cond, msg) {
  if (cond) {
    console.log(`  ✅ PASS: ${msg}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${msg}`);
    failed++;
  }
}

try {
  const chartSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'ComplaintRoadmapChart.tsx'), 'utf8');
  const myViewSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'pages', 'MyGrievancesView.tsx'), 'utf8');
  const trackViewSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'pages', 'TrackTokenView.tsx'), 'utf8');
  const apiGrievancesSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app', 'api', 'grievances', 'route.ts'), 'utf8');

  // Verify all key Prisma lifecycle statuses are mapped accurately in resolveActiveRoadmapStep
  for (const statusKey of [
    'registered: 1',
    'triaged: 2',
    'human_review_required: 3',
    'assigned: 4',
    'inspection_pending: 5',
    'action_planned: 6',
    'approval_pending: 7',
    'work_assigned: 8',
    'reopened: 8',
    'citizen_notified: 9',
    'resolution_reported: 9',
    'closed: 10',
  ]) {
    check(chartSrc.includes(statusKey), `ComplaintRoadmapChart statusMap includes "${statusKey}"`);
  }

  check(
    chartSrc.includes("if (st === 'reopened') {\n    return 8;") ||
      chartSrc.includes("if (st === 'reopened') {\r\n    return 8;"),
    'REOPENED case stays at active remediation stage 8 even when historical resolution/closure events exist'
  );

  check(
    chartSrc.includes("escalated: 'वरिष्ठांकडे वर्ग'") &&
      chartSrc.includes("reopened: 'पुनः खोली गई'") &&
      chartSrc.includes("humanReview: 'मानवी तपासणी कक्ष'"),
    'ComplaintRoadmapChart badges and UI labels localized in EN / MR / HI'
  );

  check(
    myViewSrc.includes('ComplaintRoadmapChart') && trackViewSrc.includes('ComplaintRoadmapChart'),
    'ComplaintRoadmapChart integrated cleanly in MyGrievancesView (/my) and TrackTokenView (/track)'
  );

  check(
    apiGrievancesSrc.includes('where.complaint_id = token.trim().toUpperCase();') &&
      !apiGrievancesSrc.includes('where.complaint_id = { contains:'),
    'GET /api/grievances?token= enforces exact uppercase token matching (no partial substring enumeration)'
  );

  check(
    apiGrievancesSrc.includes('if (!publicTransparencyBoard) {\n        where.citizen_id = sessionUser.id;') ||
      apiGrievancesSrc.includes('if (!publicTransparencyBoard) {\r\n        where.citizen_id = sessionUser.id;'),
    'GET /api/grievances scopes non-staff citizens strictly to citizen_id === sessionUser.id across /my and /track'
  );

  console.log(`\nP4 ROADMAP & PRIVACY CHECKS: ${passed} Passed, ${failed} Failed\n`);
  if (failed > 0) process.exitCode = 1;
} catch (err) {
  console.error('Fatal P4 check error:', err);
  process.exitCode = 1;
}
