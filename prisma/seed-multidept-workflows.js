// Idempotent Dev/Test Seed Script: 10 Realistic Multi-Department Workflows (C-001 .. C-010)
// STRICTLY NON-DESTRUCTIVE: Checks existing complaint_id tokens first, never deletes or resets DB.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PrismaClient } = require('@prisma/client');

const envPath = path.resolve(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const eq = line.indexOf('=');
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!process.env[key]) process.env[key] = val;
  }
}

const prisma = new PrismaClient();

function progressHash(status, dept) {
  return crypto.createHash('sha256').update(`${status}|${dept}|`).digest('hex').slice(0, 16);
}

const SEED_WORKFLOWS = [
  {
    token: 'WF-C-001',
    title: 'Contaminated Drinking Water Supply',
    priority: 'CRITICAL',
    urgency: 'EMERGENCY',
    category: 'Water Supply',
    description: 'Residents reporting foul-smelling muddy drinking water with suspected sewage contamination in main supply line.',
    location: 'Shivaji Nagar, Ward 1',
    deptCode: 'WTR',
    stages: [
      { title: 'Inspect water pipeline & collect water samples', department_code: 'WTR', department_name: 'Water Supply Department', sla_hours: 12 },
      { title: 'Test water samples & submit contamination report', department_code: 'SAN', department_name: 'Public Health Department', sla_hours: 12 },
      { title: 'Clean affected water tank & disinfect area', department_code: 'SAN', department_name: 'Sanitation Department', sla_hours: 24 },
      { title: 'Repair damaged pipeline & restore water supply', department_code: 'PWD', department_name: 'Municipal Engineering', sla_hours: 24 },
      { title: 'Final Verification: quality test & citizen closure check', department_code: 'WTR', department_name: 'Final Verification', sla_hours: 12, owner_role: 'SENIOR_OFFICER' },
    ],
  },
  {
    token: 'WF-C-002',
    title: 'Fallen Electric Pole Blocking Main Street',
    priority: 'CRITICAL',
    urgency: 'EMERGENCY',
    category: 'Street Lighting & Electrical',
    description: 'High-tension pole tilted and collapsed across road after storm; exposed live wiring posing immediate public hazard.',
    location: 'Station Road, Ward 4',
    deptCode: 'ELE',
    stages: [
      { title: 'Isolate power supply & secure live wire hazard', department_code: 'ELE', department_name: 'Electricity Department', sla_hours: 6 },
      { title: 'Structural safety assessment & debris clearance', department_code: 'PWD', department_name: 'Municipal Engineering', sla_hours: 12 },
      { title: 'Repair damaged road surface & footpath', department_code: 'PWD', department_name: 'Roads Department', sla_hours: 24 },
      { title: 'Erect replacement pole & restore electricity', department_code: 'ELE', department_name: 'Electricity Restoration', sla_hours: 12 },
    ],
  },
  {
    token: 'WF-C-003',
    title: 'Major Sewage Overflow on Market Road',
    priority: 'CRITICAL',
    urgency: 'EMERGENCY',
    category: 'Drainage & Sewage',
    description: 'Continuous sewage overflow submerging pedestrian lane and entering shops, creating severe health hazard.',
    location: 'Main Market Yard, Ward 4',
    deptCode: 'SAN',
    stages: [
      { title: 'Clear main sewer blockage with suction jetting unit', department_code: 'SAN', department_name: 'Drainage Department', sla_hours: 12 },
      { title: 'Sanitize flooded street & remove sludge', department_code: 'SWM', department_name: 'Sanitation Department', sla_hours: 12 },
      { title: 'Assess vector/disease risk & issue health advisory', department_code: 'SAN', department_name: 'Public Health Department', sla_hours: 24 },
      { title: 'Repair broken sewer chamber & manhole cover', department_code: 'PWD', department_name: 'Municipal Engineering', sla_hours: 24 },
    ],
  },
  {
    token: 'WF-C-004',
    title: 'Damaged Main Road with Deep Potholes',
    priority: 'MEDIUM',
    urgency: 'MEDIUM',
    category: 'Roads & Infrastructure',
    description: 'Multiple deep potholes across 200m arterial stretch slowing traffic and causing two-wheeler skids.',
    location: 'Bus Stand Road, Ward 2',
    deptCode: 'PWD',
    stages: [
      { title: 'Survey road damage & prepare patch estimate', department_code: 'PWD', department_name: 'Roads Department', sla_hours: 24 },
      { title: 'Inspect underground water lines for sub-surface leaks', department_code: 'WTR', department_name: 'Water Supply Inspection', sla_hours: 24 },
      { title: 'Hot-mix resurfacing & roller compaction', department_code: 'PWD', department_name: 'Municipal Engineering', sla_hours: 48 },
    ],
  },
  {
    token: 'WF-C-005',
    title: 'Garbage Accumulation near Residential Colony',
    priority: 'MEDIUM',
    urgency: 'MEDIUM',
    category: 'Solid Waste Management',
    description: 'Uncollected municipal waste piled up for 4 days attracting stray animals and producing foul odour.',
    location: 'Ganesh Colony, Ward 3',
    deptCode: 'SWM',
    stages: [
      { title: 'Clear accumulated garbage dump & spray disinfectant', department_code: 'SWM', department_name: 'Sanitation Department', sla_hours: 18 },
      { title: 'Public health vector-control fogging check', department_code: 'SAN', department_name: 'Public Health Department', sla_hours: 24 },
      { title: 'Restore regular tipper collection route schedule', department_code: 'SWM', department_name: 'Waste Management', sla_hours: 24 },
    ],
  },
  {
    token: 'WF-C-006',
    title: 'Government School Building Roof Leakage & Crack',
    priority: 'MEDIUM',
    urgency: 'MEDIUM',
    category: 'Public Works',
    description: 'Plaster flaking and rainwater seeping into Grade 5 classroom ceiling during monsoon showers.',
    location: 'Zilla Parishad School, Ward 3',
    deptCode: 'PWD',
    stages: [
      { title: 'Log classroom hazard & relocate students temporarily', department_code: 'PWD', department_name: 'Education Coordination', sla_hours: 12 },
      { title: 'Structural inspection & waterproofing specification', department_code: 'PWD', department_name: 'Municipal Engineering', sla_hours: 36 },
      { title: 'Execute roof slab waterproofing & plaster repair', department_code: 'PWD', department_name: 'PWD', sla_hours: 72 },
      { title: 'Final safety clearance by Education Officer', department_code: 'PWD', department_name: 'Education Verification', sla_hours: 24, owner_role: 'SENIOR_OFFICER' },
    ],
  },
  {
    token: 'WF-C-007',
    title: 'Senior Citizen Pension Payment Delayed',
    priority: 'MEDIUM',
    urgency: 'MEDIUM',
    category: 'Social Welfare',
    description: 'Monthly pension disbursement pending for 3 consecutive months despite active bank KYC.',
    location: 'Municipal Ward Office 2',
    deptCode: 'SWM',
    stages: [
      { title: 'Verify beneficiary eligibility & KYC records', department_code: 'SWM', department_name: 'Social Welfare Cell', sla_hours: 24 },
      { title: 'Clear treasury payment batch & voucher approval', department_code: 'SWM', department_name: 'Treasury Desk', sla_hours: 36 },
      { title: 'Bank DBT reconciliation & citizen confirmation', department_code: 'SWM', department_name: 'Bank Coordination', sla_hours: 24 },
    ],
  },
  {
    token: 'WF-C-008',
    title: 'Streetlight Failure along Colony Lane',
    priority: 'LOW',
    urgency: 'LOW',
    category: 'Street Lighting & Electrical',
    description: 'Three LED fixtures along internal lane have stopped glowing after sunset.',
    location: 'Laxmi Nagar Lane 4, Ward 5',
    deptCode: 'ELE',
    stages: [
      { title: 'Inspect pole fuse box & supply feeder', department_code: 'ELE', department_name: 'Electricity Department', sla_hours: 36 },
      { title: 'Replace LED fixtures & verify evening glow', department_code: 'ELE', department_name: 'Municipal Lighting', sla_hours: 36 },
    ],
  },
  {
    token: 'WF-C-009',
    title: 'Public Park Maintenance & Broken Bench',
    priority: 'LOW',
    urgency: 'LOW',
    category: 'Garden & Parks',
    description: 'Overgrown grass around jogging track and one damaged wooden seating bench near park entrance.',
    location: 'Nehru Garden, Ward 1',
    deptCode: 'SWM',
    stages: [
      { title: 'Trim lawn & prune overhanging branches', department_code: 'SWM', department_name: 'Horticulture Wing', sla_hours: 48 },
      { title: 'Clear green waste & clean walking path', department_code: 'SAN', department_name: 'Sanitation Department', sla_hours: 24 },
      { title: 'Repair seating bench & repaint frame', department_code: 'PWD', department_name: 'Public Works', sla_hours: 48 },
    ],
  },
  {
    token: 'WF-C-010',
    title: 'Public Dustbin Installation Request',
    priority: 'LOW',
    urgency: 'LOW',
    category: 'Solid Waste Management',
    description: 'Request to install twin segregated dry/wet public dustbins near busy evening vegetable market.',
    location: 'Vegetable Market Corner, Ward 5',
    deptCode: 'SWM',
    stages: [
      { title: 'Assess footfall & waste volume at corner', department_code: 'SWM', department_name: 'Sanitation Department', sla_hours: 48 },
      { title: 'Approve spot placement & municipal clearance', department_code: 'PWD', department_name: 'Municipal Planning', sla_hours: 48 },
      { title: 'Procure & bolt segregated twin dustbins', department_code: 'SWM', department_name: 'Procurement Cell', sla_hours: 72 },
    ],
  },
];

async function main() {
  const citizen =
    (await prisma.user.findFirst({ where: { email: 'citizen@jansahayak.gov.in' } })) ||
    (await prisma.user.findFirst({ where: { role: 'CITIZEN' } }));
  const depts = await prisma.department.findMany();
  const zone = await prisma.departmentZone.findFirst();

  if (!citizen || depts.length === 0) {
    throw new Error('Missing base citizen or departments in database.');
  }

  const deptByCode = new Map(depts.map((d) => [d.code.toUpperCase(), d]));
  let createdCount = 0;
  let skippedCount = 0;

  for (const wf of SEED_WORKFLOWS) {
    const existing = await prisma.complaint.findUnique({ where: { complaint_id: wf.token } });
    if (existing) {
      skippedCount++;
      continue;
    }

    const primaryDept = deptByCode.get(wf.deptCode) || depts[0];
    const totalSlaHours = wf.stages.reduce((acc, s) => acc + s.sla_hours, 0);

    const complaint = await prisma.complaint.create({
      data: {
        complaint_id: wf.token,
        citizen_id: citizen.id,
        original_text: wf.description,
        language: 'en',
        category: wf.category,
        description: wf.title,
        location: wf.location,
        urgency: wf.urgency,
        priority: wf.priority,
        status: 'ASSIGNED',
        department_id: primaryDept.id,
        zone_id: zone?.id || null,
        confidence_score: 0.94,
        evidence_mode: wf.priority === 'CRITICAL' ? 'required' : wf.priority === 'MEDIUM' ? 'optional' : 'not_required',
        sla_deadline: new Date(Date.now() + totalSlaHours * 3600_000),
        ai_extracted_json: JSON.stringify({
          smart_severity: {
            severity: wf.priority,
            reason: `${wf.title} — multi-department sequential workflow (${wf.stages.map((s) => s.department_code).join(' → ')}).`,
            confidence: 0.94,
            evidenceRequired: wf.priority === 'CRITICAL',
            recommendedDepartment: wf.deptCode,
            recommendedDepartmentName: primaryDept.name,
            suggestedPriority: wf.priority === 'CRITICAL' ? 'IMMEDIATE' : wf.priority === 'MEDIUM' ? 'STANDARD' : 'ROUTINE',
            provider: 'workflow-seed',
            modelUsed: 'seed-multidept-v1',
            aiFailed: false,
            analyzedAt: new Date().toISOString(),
          },
        }),
      },
    });

    let prevTaskId = null;
    let runningHours = 0;
    for (let i = 0; i < wf.stages.length; i++) {
      const st = wf.stages[i];
      runningHours += st.sla_hours;
      const status = i === 0 ? 'READY' : 'BLOCKED';
      const createdTask = await prisma.complaintTask.create({
        data: {
          complaint_id: complaint.id,
          title: `Stage ${i + 1}: ${st.title}`,
          department_code: st.department_code,
          department_name: st.department_name,
          owner_name: `${st.department_name} Officer`,
          owner_role: st.owner_role || 'FIELD_OFFICER',
          deadline_at: new Date(Date.now() + runningHours * 3600_000),
          status,
          depends_on_task_id: prevTaskId,
          required: true,
          last_progress_hash: progressHash(status, st.department_code),
        },
      });
      prevTaskId = createdTask.id;
    }

    await prisma.complaintEvent.create({
      data: {
        complaint_id: complaint.id,
        event_type: 'SEQUENTIAL_WORKFLOW_CREATED',
        actor_role: 'SYSTEM',
        description: `Seeded ${wf.stages.length}-stage sequential workflow (${wf.token}): ${wf.stages.map((s) => s.department_code).join(' → ')}.`,
      },
    });

    createdCount++;
  }

  console.log(`[OK] Multi-department workflow seed complete: created=${createdCount}, existing=${skippedCount}.`);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error('[ERROR] Seed failed:', err.message);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
