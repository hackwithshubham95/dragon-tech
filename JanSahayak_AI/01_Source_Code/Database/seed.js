// JanSahayak AI - Comprehensive Maharashtra Municipal Grievance Redressal Seed Script
// Contains realistic synthetic demo data clearly labelled for testing and evaluation.

const crypto = require('crypto');
const { PrismaClient } = require('@prisma/client');
const { importSyntheticDataset } = require('./import-synthetic-dataset');
const prisma = new PrismaClient();

function hashPasswordScrypt(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

async function main() {
  console.log('🌱 Starting JanSahayak AI Database Seeding (Simulated Maharashtra Nagarpalika)...');

  // 1. Clean existing records in correct relation order
  await prisma.mockGrievanceHistory.deleteMany();
  await prisma.grievanceCategoryMaster.deleteMany();
  await prisma.departmentDirectory.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.humanReview.deleteMany();
  await prisma.approval.deleteMany();
  await prisma.resolutionReport.deleteMany();
  await prisma.workOrder.deleteMany();
  await prisma.inspectionReport.deleteMany();
  await prisma.complaintRelation.deleteMany();
  await prisma.complaintStatusHistory.deleteMany();
  await prisma.complaintEvidence.deleteMany();
  await prisma.complaintAssignment.deleteMany();
  await prisma.complaintEvent.deleteMany();
  await prisma.complaint.deleteMany();
  await prisma.rootIncident.deleteMany();
  await prisma.policyRule.deleteMany();
  await prisma.slaRule.deleteMany();
  await prisma.complaintCategory.deleteMany();
  await prisma.officer.deleteMany();
  await prisma.departmentZone.deleteMany();
  await prisma.department.deleteMany();
  await prisma.userRole.deleteMany();
  await prisma.role.deleteMany();
  await prisma.user.deleteMany();
  await prisma.modelVersion.deleteMany();
  await prisma.policyVersion.deleteMany();

  console.log('✅ Cleared previous records.');

  // 2. Roles
  const rolesList = [
    { name: 'CITIZEN', description: 'Resident of Nagarpalika submitting civic grievances' },
    { name: 'CFC_CLERK', description: 'Citizen Facilitation Centre / Inward counter receiving physical applications' },
    { name: 'GRIEVANCE_DESK_OPERATOR', description: 'Central Triage Officer reviewing incoming grievances' },
    { name: 'DEPARTMENT_SUPERVISOR', description: 'Department Head / Assistant Municipal Commissioner assigning engineers' },
    { name: 'FIELD_OFFICER', description: 'Junior Engineer / Sanitary Inspector conducting field inspections' },
    { name: 'SENIOR_OFFICER', description: 'Municipal Commissioner / Additional Commissioner handling escalations and sanctions' },
    { name: 'ADMIN', description: 'Municipal IT Systems Administrator' },
  ];

  const createdRoles = {};
  for (const r of rolesList) {
    const roleRecord = await prisma.role.create({ data: r });
    createdRoles[r.name] = roleRecord;
  }
  console.log(`✅ Seeded ${Object.keys(createdRoles).length} User Roles.`);

  // 3. Departments (5 Core Municipal Departments)
  const departmentsData = [
    {
      code: 'SWM',
      name: 'Solid Waste Management',
      description: 'घनकचरा व्यवस्थापन विभाग - Door-to-door garbage collection, dump yards, and composting',
      contact_email: 'swm@nagarpalika.mh.gov.in',
    },
    {
      code: 'SAN',
      name: 'Sanitation & Drainage',
      description: 'स्वच्छता आणि मलनिस्सारण विभाग - Underground gutters, stormwater drains, and septic sanitation',
      contact_email: 'sanitation@nagarpalika.mh.gov.in',
    },
    {
      code: 'WTR',
      name: 'Water Supply Department',
      description: 'पाणी पुरवठा विभाग - Potable tap water distribution, booster pumping, and mains pipeline repair',
      contact_email: 'water@nagarpalika.mh.gov.in',
    },
    {
      code: 'PWD',
      name: 'Public Works Department (PWD)',
      description: 'सार्वजनिक बांधकाम विभाग - Road resurfacing, pothole repairs, culverts, and municipal pavements',
      contact_email: 'pwd@nagarpalika.mh.gov.in',
    },
    {
      code: 'ELE',
      name: 'Street Lighting & Electrical',
      description: 'विद्युत व पथदिवे विभाग - Streetlights, transformer pole safety, and high-mast municipal lighting',
      contact_email: 'electrical@nagarpalika.mh.gov.in',
    },
  ];

  const createdDepts = {};
  for (const d of departmentsData) {
    const dept = await prisma.department.create({ data: d });
    createdDepts[d.code] = dept;
  }
  console.log(`✅ Seeded ${Object.keys(createdDepts).length} Municipal Departments.`);

  // 4. Department Zones (Wards)
  const zonesData = [
    { code: 'SWM', name: 'Ward 1 - Shivaji Nagar & Old City', zone_code: 'WARD-01' },
    { code: 'SWM', name: 'Ward 2 - CIDCO Sector 4 & Commercial Zone', zone_code: 'WARD-02' },
    { code: 'SAN', name: 'Ward 3 - Kranti Chowk & Hospital Belt', zone_code: 'WARD-03' },
    { code: 'WTR', name: 'Ward 4 - Station Road & Market Yard', zone_code: 'WARD-04' },
    { code: 'PWD', name: 'Ward 5 - MIDC Industrial Belt & Bypass', zone_code: 'WARD-05' },
    { code: 'ELE', name: 'Ward 6 - Garkheda Parisar & Residential', zone_code: 'WARD-06' },
  ];

  const createdZones = [];
  for (const z of zonesData) {
    const zone = await prisma.departmentZone.create({
      data: {
        department_id: createdDepts[z.code].id,
        name: z.name,
        zone_code: z.zone_code,
        boundary_geojson: JSON.stringify({ type: 'Polygon', coordinates: [[[75.34, 19.87], [75.36, 19.87], [75.36, 19.89], [75.34, 19.89], [75.34, 19.87]]] }),
      },
    });
    createdZones.push(zone);
  }
  console.log(`✅ Seeded ${createdZones.length} Department Administrative Zones.`);

  // 5. Users (Demo accounts for every role)
  const demoPasswordHash = hashPasswordScrypt('demo123');
  const usersData = [
    {
      name: 'Ramesh Patil (Citizen Demo)',
      email: 'citizen@jansahayak.gov.in',
      phone: '+91 98220 11001',
      role: 'CITIZEN',
      password_hash: demoPasswordHash,
    },
    {
      name: 'Sunita Deshmukh (Citizen Demo 2)',
      email: 'sunita.citizen@jansahayak.gov.in',
      phone: '+91 98220 11002',
      role: 'CITIZEN',
      password_hash: demoPasswordHash,
    },
    {
      name: 'Vijay Shinde (CFC Clerk)',
      email: 'cfc@jansahayak.gov.in',
      phone: '+91 98220 22001',
      role: 'CFC_CLERK',
      password_hash: demoPasswordHash,
    },
    {
      name: 'Pooja Kulkarni (Grievance Desk)',
      email: 'grievance@jansahayak.gov.in',
      phone: '+91 98220 33001',
      role: 'GRIEVANCE_DESK_OPERATOR',
      password_hash: demoPasswordHash,
    },
    {
      name: 'Er. Anand Gaikwad (SWM Supervisor)',
      email: 'supervisor.swm@jansahayak.gov.in',
      phone: '+91 98220 44001',
      role: 'DEPARTMENT_SUPERVISOR',
      department_id: createdDepts['SWM'].id,
      password_hash: demoPasswordHash,
    },
    {
      name: 'Er. Nitin Jadhav (Water Supervisor)',
      email: 'supervisor.water@jansahayak.gov.in',
      phone: '+91 98220 44002',
      role: 'DEPARTMENT_SUPERVISOR',
      department_id: createdDepts['WTR'].id,
      password_hash: demoPasswordHash,
    },
    {
      name: 'Sanjay More (Sanitary Inspector)',
      email: 'field.swm@jansahayak.gov.in',
      phone: '+91 98220 55001',
      role: 'FIELD_OFFICER',
      department_id: createdDepts['SWM'].id,
      password_hash: demoPasswordHash,
    },
    {
      name: 'Rajesh Chavan (Junior Water Engineer)',
      email: 'field.water@jansahayak.gov.in',
      phone: '+91 98220 55002',
      role: 'FIELD_OFFICER',
      department_id: createdDepts['WTR'].id,
      password_hash: demoPasswordHash,
    },
    {
      name: 'Mahesh Jagtap (PWD Site Engineer)',
      email: 'field.pwd@jansahayak.gov.in',
      phone: '+91 98220 55003',
      role: 'FIELD_OFFICER',
      department_id: createdDepts['PWD'].id,
      password_hash: demoPasswordHash,
    },
    {
      name: 'Dr. Pravin Salunkhe (Additional Commissioner)',
      email: 'senior@jansahayak.gov.in',
      phone: '+91 98220 66001',
      role: 'SENIOR_OFFICER',
      password_hash: demoPasswordHash,
    },
    {
      name: 'Sachin Thorat (Municipal IT Admin)',
      email: 'admin@jansahayak.gov.in',
      phone: '+91 98220 77001',
      role: 'ADMIN',
      password_hash: demoPasswordHash,
    },
  ];

  const createdUsers = {};
  for (const u of usersData) {
    const user = await prisma.user.create({ data: u });
    createdUsers[u.email] = user;

    // Link UserRole
    if (createdRoles[u.role]) {
      await prisma.userRole.create({
        data: {
          user_id: user.id,
          role_id: createdRoles[u.role].id,
        },
      });
    }
  }
  console.log(`✅ Seeded ${Object.keys(createdUsers).length} Demo Users across all 7 Roles.`);

  // 6. Officers mapping
  const officersData = [
    {
      user_email: 'field.swm@jansahayak.gov.in',
      dept_code: 'SWM',
      designation: 'Sanitary Inspector (Ward 1)',
      employee_id: 'MH-NP-SWM-401',
      phone: '+91 98220 55001',
      badge_no: 'BADGE-SI-01',
    },
    {
      user_email: 'field.water@jansahayak.gov.in',
      dept_code: 'WTR',
      designation: 'Junior Engineer (Water Distribution)',
      employee_id: 'MH-NP-WTR-302',
      phone: '+91 98220 55002',
      badge_no: 'BADGE-JE-04',
    },
    {
      user_email: 'field.pwd@jansahayak.gov.in',
      dept_code: 'PWD',
      designation: 'Sectional Engineer (Roads & Bridges)',
      employee_id: 'MH-NP-PWD-105',
      phone: '+91 98220 55003',
      badge_no: 'BADGE-SE-12',
    },
  ];

  const createdOfficers = {};
  for (const off of officersData) {
    const officer = await prisma.officer.create({
      data: {
        user_id: createdUsers[off.user_email].id,
        department_id: createdDepts[off.dept_code].id,
        designation: off.designation,
        employee_id: off.employee_id,
        phone: off.phone,
        badge_no: off.badge_no,
        is_available: true,
      },
    });
    createdOfficers[off.user_email] = officer;
  }
  console.log(`✅ Seeded ${Object.keys(createdOfficers).length} Field Officers.`);

  // 7. Complaint Categories (10+ required)
  const categoriesData = [
    {
      dept_code: 'SWM',
      name: 'Garbage not collected',
      slug: 'garbage-not-collected',
      description: 'कचरा उचलला नाही - Door-to-door ghanta-gadi or community bin collection missed',
      default_priority: 'MEDIUM',
      default_sla_hours: 24,
    },
    {
      dept_code: 'SWM',
      name: 'Overflowing garbage bin',
      slug: 'overflowing-garbage-bin',
      description: 'कचराकुंडी ओसंडून वाहणे - Public community waste container filled to capacity and spilling',
      default_priority: 'HIGH',
      default_sla_hours: 12,
    },
    {
      dept_code: 'SWM',
      name: 'Illegal garbage dumping',
      slug: 'illegal-garbage-dumping',
      description: 'बेकायदेशीर कचरा टाकणे - Unauthorized open dumping of construction or commercial waste',
      default_priority: 'MEDIUM',
      default_sla_hours: 48,
    },
    {
      dept_code: 'SAN',
      name: 'Drain blockage',
      slug: 'drain-blockage',
      description: 'नाल्यातील अडथळा - Solid silt or plastic choking roadside gutter',
      default_priority: 'HIGH',
      default_sla_hours: 24,
    },
    {
      dept_code: 'SAN',
      name: 'Wastewater overflow',
      slug: 'wastewater-overflow',
      description: 'सांडपाणी वाहणे - Sewage chamber backflow onto residential streets',
      default_priority: 'CRITICAL',
      default_sla_hours: 12,
    },
    {
      dept_code: 'WTR',
      name: 'No water supply',
      slug: 'no-water-supply',
      description: 'पाणी पुरवठा नाही - Complete disruption of scheduled municipal drinking water supply',
      default_priority: 'CRITICAL',
      default_sla_hours: 12,
    },
    {
      dept_code: 'WTR',
      name: 'Water pipeline leakage',
      slug: 'water-pipeline-leakage',
      description: 'जलवाहिनी गळती - High-pressure distribution pipe burst or continuous leakage on road',
      default_priority: 'HIGH',
      default_sla_hours: 16,
    },
    {
      dept_code: 'PWD',
      name: 'Road damage or pothole',
      slug: 'road-damage-or-pothole',
      description: 'रस्त्याचे नुकसान / खड्डे - Deep crater or damaged asphalt hindering traffic and pedestrian safety',
      default_priority: 'MEDIUM',
      default_sla_hours: 72,
    },
    {
      dept_code: 'ELE',
      name: 'Streetlight not working',
      slug: 'streetlight-not-working',
      description: 'पथदिवा बंद असणे - Dark pole, fused LED fixture, or timer malfunction in street lighting',
      default_priority: 'MEDIUM',
      default_sla_hours: 24,
    },
    {
      dept_code: 'ELE',
      name: 'Dangerous or leaning electrical pole',
      slug: 'dangerous-or-leaning-electrical-pole',
      description: 'धोकादायक / झुकलेला विजेचा खांब - Imminent electrocution hazard or collapsing street light pole',
      default_priority: 'CRITICAL',
      default_sla_hours: 6,
    },
  ];

  const createdCategories = {};
  for (const cat of categoriesData) {
    const category = await prisma.complaintCategory.create({
      data: {
        department_id: createdDepts[cat.dept_code].id,
        name: cat.name,
        slug: cat.slug,
        description: cat.description,
        default_priority: cat.default_priority,
        default_sla_hours: cat.default_sla_hours,
      },
    });
    createdCategories[cat.slug] = category;
  }
  console.log(`✅ Seeded ${Object.keys(createdCategories).length} Complaint Categories.`);

  // 8. SLA Rules
  for (const cat of categoriesData) {
    const categoryRecord = createdCategories[cat.slug];
    await prisma.slaRule.create({
      data: {
        department_id: createdDepts[cat.dept_code].id,
        category_id: categoryRecord.id,
        priority: cat.default_priority,
        resolution_time_hours: cat.default_sla_hours,
        escalation_time_hours: Math.max(4, Math.floor(cat.default_sla_hours * 0.75)),
        reminder_interval_hours: 4,
      },
    });
  }
  console.log('✅ Seeded Municipal SLA Rules.');

  // 9. Policy Rules
  const policyRules = [
    {
      rule_name: 'Hazardous Pole Urgent Escalation',
      department_id: createdDepts['ELE'].id,
      condition_expression: 'category == "dangerous-or-leaning-electrical-pole"',
      action: 'SET_URGENCY_EMERGENCY_AND_NOTIFY_SENIOR',
      is_active: true,
    },
    {
      rule_name: 'Severe Contamination Water Leakage Alert',
      department_id: createdDepts['WTR'].id,
      condition_expression: 'category == "water-pipeline-leakage" && urgency == "HIGH"',
      action: 'DISPATCH_EMERGENCY_REPAIR_CREW',
      is_active: true,
    },
    {
      rule_name: 'Repeat Sewage Overflow Human Review',
      department_id: createdDepts['SAN'].id,
      condition_expression: 'duplicate_count > 3',
      action: 'TRIGGER_HUMAN_REVIEW_REQUIRED',
      is_active: true,
    },
  ];

  for (const pr of policyRules) {
    await prisma.policyRule.create({ data: pr });
  }
  console.log('✅ Seeded Policy Engine Rules.');

  // 10. Model Versions & Policy Versions
  await prisma.modelVersion.create({
    data: {
      model_name: 'JanSahayak-IndicTriage-v1.0',
      version: '1.0.4',
      provider: 'DeepMind Indic-Civic LLM (Demo)',
      status: 'ACTIVE',
      accuracy_benchmark: 94.8,
      deployed_at: new Date('2026-01-10T10:00:00Z'),
    },
  });

  await prisma.policyVersion.create({
    data: {
      policy_name: 'Maharashtra Citizen Redressal Act Schedule I',
      version_number: '2026.1',
      rules_content: JSON.stringify({ max_sla_hours: 72, emergency_sla_hours: 6, citizen_reopen_window_days: 7 }),
      is_current: true,
    },
  });

  // 11. Sample Complaints: 20 active/in-progress and 10 historical closed complaints (total 30 complaints!)
  const citizenPatil = createdUsers['citizen@jansahayak.gov.in'];
  const citizenSunita = createdUsers['sunita.citizen@jansahayak.gov.in'];
  const supervisorSWM = createdUsers['supervisor.swm@jansahayak.gov.in'];
  const fieldSWM = createdOfficers['field.swm@jansahayak.gov.in'];
  const fieldWTR = createdOfficers['field.water@jansahayak.gov.in'];
  const fieldPWD = createdOfficers['field.pwd@jansahayak.gov.in'];
  const seniorOfficer = createdUsers['senior@jansahayak.gov.in'];
  const grievanceDesk = createdUsers['grievance@jansahayak.gov.in'];

  const now = new Date();

  // Helper to add hours
  const addHours = (date, hours) => new Date(date.getTime() + hours * 3600000);
  const subHours = (date, hours) => new Date(date.getTime() - hours * 3600000);

  const complaintsData = [
    // 1. REGISTERED - SWM
    {
      complaint_id: 'MH-MC-2026-00101',
      citizen_id: citizenPatil.id,
      original_text: 'आमच्या गल्लीमध्ये मागील ३ दिवसांपासून घंटागाडी आलेली नाही. सर्व कचरा रस्त्यावर साचला आहे. कृपया त्वरित गाडी पाठवावी.',
      language: 'mr',
      category: 'Garbage not collected',
      subcategory: 'Door-to-door pickup',
      description: 'Door-to-door garbage collection vehicle has missed Shivaji Nagar lane for 3 days.',
      location: 'Lane 4, Near Maruti Mandir, Shivaji Nagar, Ward 1',
      latitude: 19.8762,
      longitude: 75.3433,
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'REGISTERED',
      department_id: createdDepts['SWM'].id,
      zone_id: createdZones[0].id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.96,
      sla_deadline: addHours(now, 18),
      created_at: subHours(now, 6),
    },
    // 2. TRIAGED - WTR
    {
      complaint_id: 'MH-MC-2026-00102',
      citizen_id: citizenSunita.id,
      original_text: 'मेन रोडवरील पिण्याच्या पाण्याची पाइपलाइन फुटली आहे. हजारो लिटर पाणी वाया जात आहे आणि रस्त्यावर पूर आला आहे.',
      language: 'mr',
      category: 'Water pipeline leakage',
      subcategory: 'Main Distribution Line',
      description: 'Severe potable water pipeline burst on Station Road causing massive water loss and waterlogging.',
      location: 'Opposite Central Bus Stand, Station Road, Ward 4',
      latitude: 19.8821,
      longitude: 75.3512,
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'TRIAGED',
      department_id: createdDepts['WTR'].id,
      zone_id: createdZones[3].id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.98,
      sla_deadline: addHours(now, 10),
      created_at: subHours(now, 4),
    },
    // 3. ASSIGNED - SWM
    {
      complaint_id: 'MH-MC-2026-00103',
      citizen_id: citizenPatil.id,
      original_text: 'Commercial market garbage bin overflowing with vegetable rot and foul stench.',
      language: 'en',
      category: 'Overflowing garbage bin',
      subcategory: 'Market Dustbin',
      description: 'Vegetable market community dumper overflowing into pedestrian walkway.',
      location: 'Mondha Market Gate 2, CIDCO Sector 4, Ward 2',
      latitude: 19.8654,
      longitude: 75.3621,
      urgency: 'MEDIUM',
      priority: 'HIGH',
      status: 'ASSIGNED',
      department_id: createdDepts['SWM'].id,
      zone_id: createdZones[1].id,
      assigned_officer_id: fieldSWM.id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.94,
      sla_deadline: addHours(now, 8),
      created_at: subHours(now, 12),
    },
    // 4. INSPECTION_PENDING - PWD
    {
      complaint_id: 'MH-MC-2026-00104',
      citizen_id: citizenSunita.id,
      original_text: 'खूप मोठा खड्डा पडला आहे, काल रात्री दोन दुचाकीस्वार पडले. अपघात होण्याची भीती आहे.',
      language: 'mr',
      category: 'Road damage or pothole',
      subcategory: 'Deep Asphalt Crater',
      description: 'Dangerous crater on bypass junction caused two motorcycle skids.',
      location: 'MIDC Bypass Corner, Opp Hotel Panchavati, Ward 5',
      latitude: 19.8911,
      longitude: 75.3344,
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'INSPECTION_PENDING',
      department_id: createdDepts['PWD'].id,
      zone_id: createdZones[4].id,
      assigned_officer_id: fieldPWD.id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.92,
      sla_deadline: addHours(now, 24),
      created_at: subHours(now, 10),
    },
    // 5. ESCALATED - ELE
    {
      complaint_id: 'MH-MC-2026-00105',
      citizen_id: citizenPatil.id,
      original_text: 'विजेचा खांब एका बाजूला झुकला आहे, जिवंत तारा लटकत आहेत. तात्काळ बंद करा!',
      language: 'mr',
      category: 'Dangerous or leaning electrical pole',
      subcategory: 'Exposed High Voltage',
      description: 'Dangerous leaning street light pole with hanging live cables posing immediate electrocution hazard.',
      location: 'Zilla Parishad Primary School Road, Garkheda, Ward 6',
      latitude: 19.8719,
      longitude: 75.3789,
      urgency: 'EMERGENCY',
      priority: 'CRITICAL',
      status: 'ESCALATED',
      department_id: createdDepts['ELE'].id,
      zone_id: createdZones[5].id,
      sensitive_flag: true,
      identity_protection_flag: false,
      confidence_score: 0.99,
      sla_deadline: addHours(now, 1),
      created_at: subHours(now, 5),
    },
    // 6. ACTION_PLANNED - SAN
    {
      complaint_id: 'MH-MC-2026-00106',
      citizen_id: citizenSunita.id,
      original_text: 'गटार तुंबल्यामुळे सांडपाणी रस्त्यावर वाहत आहे, डेंग्यू डासांची उत्पत्ती होत आहे.',
      language: 'mr',
      category: 'Drain blockage',
      subcategory: 'Stormwater Silt Clogging',
      description: 'Stormwater open drain clogged with plastic waste; requires suction jetting machine.',
      location: 'Kranti Chowk, Behind Apex Hospital, Ward 3',
      latitude: 19.8788,
      longitude: 75.3219,
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'ACTION_PLANNED',
      department_id: createdDepts['SAN'].id,
      zone_id: createdZones[2].id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.93,
      sla_deadline: addHours(now, 16),
      created_at: subHours(now, 14),
    },
    // 7. APPROVAL_PENDING - PWD
    {
      complaint_id: 'MH-MC-2026-00107',
      citizen_id: citizenPatil.id,
      original_text: 'Main arterial road asphalt washed away over 50 meters following underground cable digging.',
      language: 'en',
      category: 'Road damage or pothole',
      subcategory: 'Trench Reinstatement',
      description: 'Major road reinstatement required with estimated expenditure exceeding Rs. 50,000.',
      location: 'Jalna Road, Near Akashwani Kendra, Ward 5',
      latitude: 19.8744,
      longitude: 75.3567,
      urgency: 'MEDIUM',
      priority: 'HIGH',
      status: 'APPROVAL_PENDING',
      department_id: createdDepts['PWD'].id,
      zone_id: createdZones[4].id,
      assigned_officer_id: fieldPWD.id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.91,
      sla_deadline: addHours(now, 30),
      created_at: subHours(now, 20),
    },
    // 8. WORK_ASSIGNED - WTR
    {
      complaint_id: 'MH-MC-2026-00108',
      citizen_id: citizenSunita.id,
      original_text: 'गेल्या ४ दिवसांपासून संपूर्ण वॉर्डात पाणी आलेले नाही. महिलांचे हाल होत आहेत.',
      language: 'mr',
      category: 'No water supply',
      subcategory: 'Distribution Valve Jam',
      description: 'Sluice valve jammed causing complete shutdown in Sub-Sector 4. Plumber crew dispatched.',
      location: 'Railway Colony, Near Overbridge, Ward 4',
      latitude: 19.8865,
      longitude: 75.3533,
      urgency: 'HIGH',
      priority: 'CRITICAL',
      status: 'WORK_ASSIGNED',
      department_id: createdDepts['WTR'].id,
      zone_id: createdZones[3].id,
      assigned_officer_id: fieldWTR.id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.97,
      sla_deadline: addHours(now, 6),
      created_at: subHours(now, 8),
    },
    // 9. VERIFICATION_PENDING - SWM
    {
      complaint_id: 'MH-MC-2026-00109',
      citizen_id: citizenPatil.id,
      original_text: 'Open ground near garden turning into illegal dumping yard by private truck operators.',
      language: 'en',
      category: 'Illegal garbage dumping',
      subcategory: 'Debris & Commercial Waste',
      description: 'Excavation debris dumped on playground; contractor removed debris, JE verification pending.',
      location: 'Playground Open Plot, Shivaji Nagar Ward 1',
      latitude: 19.8732,
      longitude: 75.3488,
      urgency: 'MEDIUM',
      priority: 'MEDIUM',
      status: 'VERIFICATION_PENDING',
      department_id: createdDepts['SWM'].id,
      zone_id: createdZones[0].id,
      assigned_officer_id: fieldSWM.id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.9,
      sla_deadline: addHours(now, 20),
      created_at: subHours(now, 24),
    },
    // 10. RESOLUTION_REPORTED - ELE
    {
      complaint_id: 'MH-MC-2026-00110',
      citizen_id: citizenSunita.id,
      original_text: 'पथदिवे मागील आठवड्यापासून बंद आहेत, रात्री महिला व ज्येष्ठ नागरिकांना फिरणे भीतीदायक झाले आहे.',
      language: 'mr',
      category: 'Streetlight not working',
      subcategory: 'LED Fixture & Timer',
      description: 'Series of 8 LED streetlamps repaired and timer automation replaced by electrical crew.',
      location: 'Datta Mandir Road, Garkheda, Ward 6',
      latitude: 19.8698,
      longitude: 75.3812,
      urgency: 'MEDIUM',
      priority: 'MEDIUM',
      status: 'RESOLUTION_REPORTED',
      department_id: createdDepts['ELE'].id,
      zone_id: createdZones[5].id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.95,
      sla_deadline: addHours(now, 12),
      created_at: subHours(now, 18),
    },
    // 11. CITIZEN_NOTIFIED - SWM
    {
      complaint_id: 'MH-MC-2026-00111',
      citizen_id: citizenPatil.id,
      original_text: 'कचरा गाडी आली नाही, दुर्गंधी येत आहे.',
      language: 'mr',
      category: 'Garbage not collected',
      subcategory: 'Special Pickup Run',
      description: 'Ghanta-gadi special reserve vehicle dispatched; area cleaned and geo-tagged photo sent to citizen.',
      location: 'Galli No. 3, Shivaji Nagar Ward 1',
      latitude: 19.8755,
      longitude: 75.3422,
      urgency: 'LOW',
      priority: 'LOW',
      status: 'CITIZEN_NOTIFIED',
      department_id: createdDepts['SWM'].id,
      zone_id: createdZones[0].id,
      assigned_officer_id: fieldSWM.id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.89,
      sla_deadline: addHours(now, 36),
      created_at: subHours(now, 22),
    },
    // 12. HUMAN_REVIEW_REQUIRED - SAN
    {
      complaint_id: 'MH-MC-2026-00112',
      citizen_id: citizenSunita.id,
      original_text: 'शेजारच्या सोसायटीचे सांडपाणी आमच्या कंपाऊंड भिंतीतून पाझरते आहे. वाद निर्माण झाला आहे.',
      language: 'mr',
      category: 'Wastewater overflow',
      subcategory: 'Boundary Dispute Encroachment',
      description: 'Private society sewer leakage entering neighbor property; legal notice or municipal boundary inspection needed.',
      location: 'Plot 42, Samarth Housing Society, Kranti Chowk Ward 3',
      latitude: 19.8801,
      longitude: 75.3245,
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'HUMAN_REVIEW_REQUIRED',
      department_id: createdDepts['SAN'].id,
      zone_id: createdZones[2].id,
      sensitive_flag: true,
      identity_protection_flag: true,
      confidence_score: 0.78,
      sla_deadline: addHours(now, 14),
      created_at: subHours(now, 16),
    },
    // 13. WAITING_FOR_CITIZEN_INFORMATION - PWD
    {
      complaint_id: 'MH-MC-2026-00113',
      citizen_id: citizenPatil.id,
      original_text: 'रस्ता खराब झाला आहे, डागडुजी करा.',
      language: 'mr',
      category: 'Road damage or pothole',
      subcategory: 'Unspecified Landmark',
      description: 'Vague complaint without specific lane number or landmark; photo and GPS pin requested from citizen.',
      location: 'CIDCO Sector 4 (Exact lane unspecified)',
      latitude: 19.864,
      longitude: 75.361,
      urgency: 'LOW',
      priority: 'LOW',
      status: 'WAITING_FOR_CITIZEN_INFORMATION',
      department_id: createdDepts['PWD'].id,
      zone_id: createdZones[1].id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.65,
      sla_deadline: addHours(now, 48),
      created_at: subHours(now, 30),
    },
    // 14. WAITING_FOR_EXTERNAL_AGENCY - ELE
    {
      complaint_id: 'MH-MC-2026-00114',
      citizen_id: citizenSunita.id,
      original_text: 'High tension electricity lines passing too low over highway crossing.',
      language: 'en',
      category: 'Dangerous or leaning electrical pole',
      subcategory: 'MSEDCL High Tension Grid',
      description: 'Issue pertains to State Electricity Distribution Co (MSEDCL) 33kV line; formal letter dispatched.',
      location: 'MIDC Bypass Highway Crossing, Ward 5',
      latitude: 19.8933,
      longitude: 75.3377,
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'WAITING_FOR_EXTERNAL_AGENCY',
      department_id: createdDepts['ELE'].id,
      zone_id: createdZones[4].id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.93,
      sla_deadline: addHours(now, 72),
      created_at: subHours(now, 36),
    },
    // 15. DUPLICATE_RELATED - WTR
    {
      complaint_id: 'MH-MC-2026-00115',
      citizen_id: citizenPatil.id,
      original_text: 'पाणी पुरवठा बंद आहे स्टेशन रोडवर.',
      language: 'mr',
      category: 'No water supply',
      subcategory: 'Sector Outage',
      description: 'Duplicate report of MH-MC-2026-00108 distribution valve failure.',
      location: 'Station Road, Near Platform 1 Gate, Ward 4',
      latitude: 19.8851,
      longitude: 75.352,
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'DUPLICATE_RELATED',
      department_id: createdDepts['WTR'].id,
      zone_id: createdZones[3].id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.97,
      sla_deadline: addHours(now, 6),
      created_at: subHours(now, 7),
    },
    // 16. REOPENED - SWM
    {
      complaint_id: 'MH-MC-2026-00116',
      citizen_id: citizenSunita.id,
      original_text: 'तुम्ही केस बंद केली पण कचरा उचललाच नाही! फक्त वरचा प्लास्टिक गोळा केला, खाली अजूनही ढीग आहे.',
      language: 'mr',
      category: 'Overflowing garbage bin',
      subcategory: 'Incomplete Clearance',
      description: 'Citizen dissatisfied with contractor cleaning; ground debris remains uncollected.',
      location: 'Market Yard Corner, Ward 2',
      latitude: 19.8661,
      longitude: 75.3644,
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'REOPENED',
      department_id: createdDepts['SWM'].id,
      zone_id: createdZones[1].id,
      assigned_officer_id: fieldSWM.id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.91,
      sla_deadline: addHours(now, 8),
      created_at: subHours(now, 40),
    },
    // 17. CANCELLED_WITH_REASON - PWD
    {
      complaint_id: 'MH-MC-2026-00117',
      citizen_id: citizenPatil.id,
      original_text: 'Private farm land boundary road paving requested.',
      language: 'en',
      category: 'Road damage or pothole',
      subcategory: 'Private Land Dispute',
      description: 'Complaint pertains to private survey number outside municipal public rights-of-way.',
      location: 'Survey 14/2, Beyond City Municipal Limit',
      latitude: 19.8999,
      longitude: 75.32,
      urgency: 'LOW',
      priority: 'LOW',
      status: 'CANCELLED_WITH_REASON',
      department_id: createdDepts['PWD'].id,
      zone_id: createdZones[4].id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.88,
      sla_deadline: now,
      created_at: subHours(now, 50),
    },
    // 18. DRAFT - Citizen Draft
    {
      complaint_id: 'MH-MC-2026-00118',
      citizen_id: citizenPatil.id,
      original_text: 'विजेचा खांब अंधारात चमकतो, स्पार्किंग होते.',
      language: 'mr',
      category: 'Streetlight not working',
      subcategory: 'Short Circuit Sparking',
      description: 'Draft saved by citizen before uploading photo evidence.',
      location: 'Lane 2, Shivaji Nagar Ward 1',
      latitude: 19.877,
      longitude: 75.344,
      urgency: 'MEDIUM',
      priority: 'MEDIUM',
      status: 'DRAFT',
      department_id: createdDepts['ELE'].id,
      zone_id: createdZones[0].id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.85,
      sla_deadline: addHours(now, 24),
      created_at: subHours(now, 1),
    },
    // 19. REGISTERED - CFC Inward
    {
      complaint_id: 'MH-MC-2026-00119',
      citizen_id: citizenSunita.id,
      original_text: 'CFC Counter Application #8912: Drainage chamber broken on school road.',
      language: 'en',
      category: 'Wastewater overflow',
      subcategory: 'Broken Chamber Slab',
      description: 'Chamber slab cracked; vehicle tire trapped earlier today.',
      location: 'Near ZP High School, Kranti Chowk Ward 3',
      latitude: 19.8795,
      longitude: 75.326,
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'REGISTERED',
      department_id: createdDepts['SAN'].id,
      zone_id: createdZones[2].id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.95,
      sla_deadline: addHours(now, 14),
      created_at: subHours(now, 3),
    },
    // 20. TRIAGED - SWM
    {
      complaint_id: 'MH-MC-2026-00120',
      citizen_id: citizenPatil.id,
      original_text: 'कचरा कुंडी शेजारी मृत प्राणी पडला आहे, तात्काळ दुर्गंधी नाशक फवारावे.',
      language: 'mr',
      category: 'Overflowing garbage bin',
      subcategory: 'Animal Carcass Removal',
      description: 'Dead animal carcass near public bin requiring immediate sanitization and lime powder spread.',
      location: 'Shivaji Nagar, Behind Vegetable Market, Ward 1',
      latitude: 19.8749,
      longitude: 75.3418,
      urgency: 'EMERGENCY',
      priority: 'CRITICAL',
      status: 'TRIAGED',
      department_id: createdDepts['SWM'].id,
      zone_id: createdZones[0].id,
      sensitive_flag: true,
      identity_protection_flag: false,
      confidence_score: 0.99,
      sla_deadline: addHours(now, 4),
      created_at: subHours(now, 2),
    },

    // 10 HISTORICAL RESOLVED / CLOSED CASES (Complaints 21 to 30)
    {
      complaint_id: 'MH-MC-2026-00081',
      citizen_id: citizenPatil.id,
      original_text: 'Water supply pipeline joint leaking at Shivaji Nagar square.',
      language: 'en',
      category: 'Water pipeline leakage',
      subcategory: 'Joint Collar Replacement',
      description: 'Collar clamp ruptured due to traffic vibration. Excavated and repaired.',
      location: 'Shivaji Square, Ward 1',
      latitude: 19.876,
      longitude: 75.343,
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'CLOSED',
      department_id: createdDepts['WTR'].id,
      zone_id: createdZones[0].id,
      assigned_officer_id: fieldWTR.id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.95,
      sla_deadline: subHours(now, 100),
      created_at: subHours(now, 120),
    },
    {
      complaint_id: 'MH-MC-2026-00082',
      citizen_id: citizenSunita.id,
      original_text: 'पथदिवे बंद पडले होते, तीन दिवस अंधार होता.',
      language: 'mr',
      category: 'Streetlight not working',
      subcategory: 'Cable Short Circuit',
      description: 'Armored underground cable burnt at junction. Replaced 20m cable.',
      location: 'CIDCO Sector 4 Main Avenue, Ward 2',
      latitude: 19.865,
      longitude: 75.362,
      urgency: 'MEDIUM',
      priority: 'MEDIUM',
      status: 'CLOSED',
      department_id: createdDepts['ELE'].id,
      zone_id: createdZones[1].id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.92,
      sla_deadline: subHours(now, 90),
      created_at: subHours(now, 110),
    },
    {
      complaint_id: 'MH-MC-2026-00083',
      citizen_id: citizenPatil.id,
      original_text: 'Garbage dump cleaned up near community health center.',
      language: 'en',
      category: 'Illegal garbage dumping',
      subcategory: 'Bio-waste Clearance',
      description: 'Solid waste crew used JCB to lift 4 metric tonnes of mixed garbage.',
      location: 'Near Primary Health Center, Kranti Chowk Ward 3',
      latitude: 19.878,
      longitude: 75.321,
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'CLOSED',
      department_id: createdDepts['SWM'].id,
      zone_id: createdZones[2].id,
      assigned_officer_id: fieldSWM.id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.96,
      sla_deadline: subHours(now, 80),
      created_at: subHours(now, 100),
    },
    {
      complaint_id: 'MH-MC-2026-00084',
      citizen_id: citizenSunita.id,
      original_text: 'नाल्यातून घाण पाणी रस्त्यावर येत होते, दुर्गंधी पसरली होती.',
      language: 'mr',
      category: 'Wastewater overflow',
      subcategory: 'Desilting Operation',
      description: 'Suction tanker deployed to unclog main sewer line.',
      location: 'Station Road Market Lane, Ward 4',
      latitude: 19.882,
      longitude: 75.351,
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'CLOSED',
      department_id: createdDepts['SAN'].id,
      zone_id: createdZones[3].id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.94,
      sla_deadline: subHours(now, 70),
      created_at: subHours(now, 95),
    },
    {
      complaint_id: 'MH-MC-2026-00085',
      citizen_id: citizenPatil.id,
      original_text: 'Pothole patch work completed near MIDC circle.',
      language: 'en',
      category: 'Road damage or pothole',
      subcategory: 'Cold Mix Patching',
      description: 'Asphalt cold mix and compaction completed for 12 potholes.',
      location: 'MIDC Circle 2, Ward 5',
      latitude: 19.891,
      longitude: 75.334,
      urgency: 'MEDIUM',
      priority: 'MEDIUM',
      status: 'CLOSED',
      department_id: createdDepts['PWD'].id,
      zone_id: createdZones[4].id,
      assigned_officer_id: fieldPWD.id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.93,
      sla_deadline: subHours(now, 60),
      created_at: subHours(now, 90),
    },
    {
      complaint_id: 'MH-MC-2026-00086',
      citizen_id: citizenSunita.id,
      original_text: 'दोन दिवस पाणी पुरवठा झाला नाही, टँकर मागवला होता.',
      language: 'mr',
      category: 'No water supply',
      subcategory: 'Emergency Tanker Deployment',
      description: 'Municipal water tankers supplied 20,000 liters while booster pump was serviced.',
      location: 'Garkheda Housing Society, Ward 6',
      latitude: 19.871,
      longitude: 75.378,
      urgency: 'CRITICAL',
      priority: 'CRITICAL',
      status: 'CLOSED',
      department_id: createdDepts['WTR'].id,
      zone_id: createdZones[5].id,
      assigned_officer_id: fieldWTR.id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.97,
      sla_deadline: subHours(now, 50),
      created_at: subHours(now, 85),
    },
    {
      complaint_id: 'MH-MC-2026-00087',
      citizen_id: citizenPatil.id,
      original_text: 'Dangerous leaning streetlight secured with steel stay wire.',
      language: 'en',
      category: 'Dangerous or leaning electrical pole',
      subcategory: 'Stay Wire Guying',
      description: 'Pole straightened with crane and foundation concreted.',
      location: 'Shivaji Nagar Ring Road, Ward 1',
      latitude: 19.876,
      longitude: 75.343,
      urgency: 'EMERGENCY',
      priority: 'CRITICAL',
      status: 'CLOSED',
      department_id: createdDepts['ELE'].id,
      zone_id: createdZones[0].id,
      sensitive_flag: true,
      identity_protection_flag: false,
      confidence_score: 0.99,
      sla_deadline: subHours(now, 40),
      created_at: subHours(now, 75),
    },
    {
      complaint_id: 'MH-MC-2026-00088',
      citizen_id: citizenSunita.id,
      original_text: 'कचरा कुंडी रिकामी करण्यात आली.',
      language: 'mr',
      category: 'Overflowing garbage bin',
      subcategory: 'Compactor Lifting',
      description: 'Hydraulic compactor truck lifted 2 containers.',
      location: 'CIDCO Bus Stand, Ward 2',
      latitude: 19.865,
      longitude: 75.362,
      urgency: 'MEDIUM',
      priority: 'MEDIUM',
      status: 'CLOSED',
      department_id: createdDepts['SWM'].id,
      zone_id: createdZones[1].id,
      assigned_officer_id: fieldSWM.id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.94,
      sla_deadline: subHours(now, 35),
      created_at: subHours(now, 70),
    },
    {
      complaint_id: 'MH-MC-2026-00089',
      citizen_id: citizenPatil.id,
      original_text: 'Drain blockage cleared before monsoon water buildup.',
      language: 'en',
      category: 'Drain blockage',
      subcategory: 'Manual Silt Extraction',
      description: 'Sanitary labor gang desilted 40 meters of RCC roadside gutter.',
      location: 'Kranti Chowk Court Lane, Ward 3',
      latitude: 19.878,
      longitude: 75.321,
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'CLOSED',
      department_id: createdDepts['SAN'].id,
      zone_id: createdZones[2].id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.92,
      sla_deadline: subHours(now, 25),
      created_at: subHours(now, 65),
    },
    {
      complaint_id: 'MH-MC-2026-00090',
      citizen_id: citizenSunita.id,
      original_text: 'घंटागाडी नियमित चालू झाली आहे, धन्यवाद.',
      language: 'mr',
      category: 'Garbage not collected',
      subcategory: 'Route Re-alignment',
      description: 'Route timetable adjusted and driver monitored for regular attendance.',
      location: 'Station Road Behind State Bank, Ward 4',
      latitude: 19.882,
      longitude: 75.351,
      urgency: 'LOW',
      priority: 'LOW',
      status: 'CLOSED',
      department_id: createdDepts['SWM'].id,
      zone_id: createdZones[3].id,
      assigned_officer_id: fieldSWM.id,
      sensitive_flag: false,
      identity_protection_flag: false,
      confidence_score: 0.9,
      sla_deadline: subHours(now, 15),
      created_at: subHours(now, 60),
    },
  ];

  let createdComplaintCount = 0;
  for (const c of complaintsData) {
    const complaint = await prisma.complaint.create({ data: c });
    createdComplaintCount++;

    // Initial event
    await prisma.complaintEvent.create({
      data: {
        complaint_id: complaint.id,
        event_type: 'COMPLAINT_REGISTERED',
        actor_id: c.citizen_id,
        actor_role: 'CITIZEN',
        description: `Grievance registered with token ${complaint.complaint_id}`,
      },
    });

    // Initial status history
    await prisma.complaintStatusHistory.create({
      data: {
        complaint_id: complaint.id,
        from_status: 'DRAFT',
        to_status: c.status === 'DRAFT' ? 'DRAFT' : 'REGISTERED',
        changed_by_id: c.citizen_id,
        remarks: 'Initial complaint registration through civic portal.',
        created_at: c.created_at,
      },
    });

    // For non-draft/non-registered complaints, record intermediate status transitions & audits
    if (c.status !== 'DRAFT' && c.status !== 'REGISTERED') {
      await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: 'REGISTERED',
          to_status: c.status,
          changed_by_id: supervisorSWM.id,
          remarks: `Administrative progression to ${c.status} by Municipal Officer.`,
          created_at: addHours(c.created_at, 2),
        },
      });
    }

    // Attach sample evidence
    await prisma.complaintEvidence.create({
      data: {
        complaint_id: complaint.id,
        file_url: 'https://images.unsplash.com/photo-1530587191325-3db32d826c18?auto=format&fit=crop&w=800&q=80',
        file_type: 'image/jpeg',
        caption: 'Ground photo uploaded during grievance submission (Demo Asset)',
        uploaded_by_id: c.citizen_id,
        is_internal: false,
      },
    });

    // For historical closed complaints, seed full inspection, work orders, resolution, and approvals
    if (c.status === 'CLOSED') {
      // Inspection
      await prisma.inspectionReport.create({
        data: {
          complaint_id: complaint.id,
          inspector_id: fieldSWM.id ? fieldSWM.user_id : supervisorSWM.id,
          findings: 'Site inspected thoroughly. Issue verified and corrective action initiated.',
          estimated_cost: 4500.0,
          recommended_action: 'Deploy specialized repair crew and replace defective component.',
          is_verified: true,
          created_at: addHours(c.created_at, 4),
        },
      });

      // Work Order
      await prisma.workOrder.create({
        data: {
          complaint_id: complaint.id,
          order_code: `WO-${c.complaint_id.slice(-5)}`,
          contractor_or_crew: 'Ward Rapid Redressal Crew #3',
          description: 'Rectification work executed as per municipal standard specifications.',
          status: 'COMPLETED',
          created_at: addHours(c.created_at, 6),
        },
      });

      // Resolution Report
      await prisma.resolutionReport.create({
        data: {
          complaint_id: complaint.id,
          resolved_by_id: supervisorSWM.id,
          actions_taken: 'Physical work completed on ground, tested, and cross-checked with citizen.',
          materials_used: 'Standard repair kit, sealants, replacement spare fixtures.',
          citizen_signoff: true,
          created_at: addHours(c.created_at, 12),
        },
      });

      // Approval
      await prisma.approval.create({
        data: {
          complaint_id: complaint.id,
          approver_id: seniorOfficer.id,
          approval_type: 'RESOLUTION',
          status: 'APPROVED',
          comments: 'Verified satisfactory redressal and approved closure.',
          approved_at: addHours(c.created_at, 14),
          created_at: addHours(c.created_at, 13),
        },
      });
    }

    // Seed Notification for citizen
    await prisma.notification.create({
      data: {
        user_id: c.citizen_id,
        complaint_id: complaint.id,
        channel: 'IN_APP',
        title: `Update on Grievance #${complaint.complaint_id}`,
        message: `Your complaint regarding '${c.category}' is currently in state: ${c.status}.`,
        is_read: c.status === 'CLOSED',
        sent_at: c.created_at,
      },
    });

    // Seed Audit Log
    await prisma.auditLog.create({
      data: {
        user_id: c.citizen_id,
        action: 'CREATE_COMPLAINT',
        entity_type: 'Complaint',
        entity_id: complaint.id,
        ip_address: '192.168.1.104',
        new_values: JSON.stringify({ complaint_id: complaint.complaint_id, status: complaint.status }),
        created_at: c.created_at,
      },
    });
  }

  console.log(`✅ Seeded ${createdComplaintCount} Complaints (20 Active/In-Progress + 10 Historical Closed Cases).`);

  // 12. SEED THE 3 CANONICAL DEMO SCENARIOS (PART 2 SPECIFICATION)
  console.log('🎬 Seeding the 3 Canonical Demo Scenarios...');

  // SCENARIO 1: Routine complaint (Marathi, SWM, Citizen Confirmed, RAG Precedents, Assigned)
  const sc1 = await prisma.complaint.create({
    data: {
      complaint_id: 'MH-MC-2026-DEMO-01',
      citizen_id: citizenPatil.id,
      original_text: 'आमच्या गल्लीमध्ये मागील ३ दिवसांपासून घंटागाडी आलेली नाही. सर्व कचरा रस्त्यावर साचला आहे. कृपया त्वरित गाडी पाठवावी.',
      language: 'mr',
      category: 'Garbage not collected',
      subcategory: 'Door-to-door collection',
      description: 'Door-to-door garbage collection missed for 3 days in Shivaji Nagar Lane 4.',
      location: 'Lane 4, Near Maruti Mandir, Shivaji Nagar, Ward 1',
      urgency: 'MEDIUM',
      priority: 'MEDIUM',
      status: 'WORK_ASSIGNED',
      department_id: createdDepts['SWM'].id,
      zone_id: createdZones[0].id,
      assigned_officer_id: fieldSWM.id,
      sensitive_flag: false,
      confidence_score: 0.94,
      affected_population: 'Lane residents (35 households)',
      sla_deadline: addHours(now, 18),
      created_by: citizenPatil.id,
      created_at: addHours(now, -6),
    },
  });

  await prisma.complaintEvent.create({
    data: {
      complaint_id: sc1.id,
      event_type: 'RAG_CASE_MEMORY_RETRIEVED',
      actor_role: 'AI_ORCHESTRATOR',
      description: 'Retrieved 3 historical precedents (MH-MC-2025-00109, MH-MC-2025-00144, MH-MC-2025-00215) for decision context.',
      created_at: addHours(now, -5.9),
    },
  });

  await prisma.complaintAssignment.create({
    data: {
      complaint_id: sc1.id,
      assigned_to_user_id: fieldSWM.user_id,
      assigned_by_user_id: supervisorSWM.id,
      role: 'Sanitary Inspector',
      notes: 'Dispatched secondary compactor vehicle for morning lane clearance.',
      created_at: addHours(now, -5),
    },
  });

  await prisma.notification.create({
    data: {
      user_id: citizenPatil.id,
      complaint_id: sc1.id,
      channel: 'IN_APP',
      title: 'Officer Allocated • अधिकारी नियुक्त #MH-MC-2026-DEMO-01',
      message: 'Sanitary Inspector Sanjay More has been assigned to clear waste in Lane 4.',
      delivery_status: 'DELIVERED',
      created_at: addHours(now, -5),
    },
  });

  // SCENARIO 2: Sensitive complaint (Illegal dumping, Photo evidence, Enforcement-sensitive, Human Review Task)
  const sc2 = await prisma.complaint.create({
    data: {
      complaint_id: 'MH-MC-2026-DEMO-02',
      citizen_id: citizenSunita.id,
      original_text: 'गोदावरी नदीपात्रात रात्री व्यावसायिक वाहनातून मोठ्या प्रमाणावर घातक औद्योगिक आणि बायोमेडिकल कचरा फेकला जात आहे. तात्काळ कारवाई करावी.',
      language: 'mr',
      category: 'Illegal garbage dumping',
      subcategory: 'Hazardous / riverbed commercial dumping',
      description: 'Night-time commercial dumping of hazardous industrial scrap and bio-medical waste into Godavari riverbed.',
      location: 'Near Old Godavari Bridge, River Bed Road, Ward 2',
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'HUMAN_REVIEW_REQUIRED',
      department_id: createdDepts['SWM'].id,
      zone_id: createdZones[1].id,
      sensitive_flag: true,
      identity_protection_flag: true,
      confidence_score: 0.91,
      affected_population: 'Riverbed ecosystem and downstream residents',
      sla_deadline: addHours(now, 40),
      created_by: citizenSunita.id,
      created_at: addHours(now, -4),
    },
  });

  await prisma.complaintEvidence.create({
    data: {
      complaint_id: sc2.id,
      file_url: 'https://images.unsplash.com/photo-1611288875525-412f8e121703?auto=format&fit=crop&w=800&q=80',
      file_type: 'image/jpeg',
      caption: 'Commercial vehicle dumping hazardous waste at river bank',
      uploaded_by_id: citizenSunita.id,
    },
  });

  await prisma.humanReview.create({
    data: {
      complaint_id: sc2.id,
      review_reason: 'Mandatory Policy Rule: Commercial illegal dumping constitutes enforcement & statutory penalty violation. Autonomous closure strictly prohibited.',
      status: 'PENDING',
      created_at: addHours(now, -3.9),
    },
  });

  await prisma.complaintEvent.create({
    data: {
      complaint_id: sc2.id,
      event_type: 'HUMAN_REVIEW_TRIGGERED',
      actor_role: 'POLICY_AGENT',
      description: 'Safety rule triggered: Commercial dumping requires Junior Engineer panchnama before formal notice. Automated closure blocked.',
      created_at: addHours(now, -3.9),
    },
  });

  await prisma.notification.create({
    data: {
      user_id: citizenSunita.id,
      complaint_id: sc2.id,
      channel: 'IN_APP',
      title: 'Under Administrative Review • कक्ष पुनरावलोकन #MH-MC-2026-DEMO-02',
      message: 'Your report regarding illegal dumping has been placed under direct Senior Officer oversight. Identity protection is active.',
      delivery_status: 'DELIVERED',
      created_at: addHours(now, -3.8),
    },
  });

  // SCENARIO 3: Duplicate and escalation (Clustered root incident, >75% SLA passed, HIGH SLA Risk)
  const rootIncident = await prisma.rootIncident.create({
    data: {
      incident_code: 'INC-1001',
      title: 'Clustered Incident: Severe Waste Overflow at Kranti Chowk Market',
      department_id: createdDepts['SWM'].id,
      zone_id: createdZones[1].id,
      description: 'Grouped 3 independent citizen reports of overflowing commercial vegetable market bin.',
      status: 'ACTIVE',
      created_at: addHours(now, -20),
    },
  });

  const sc3A = await prisma.complaint.create({
    data: {
      complaint_id: 'MH-MC-2026-DEMO-03A',
      citizen_id: citizenPatil.id,
      original_text: 'क्रांती चौक भाजी मार्केटमध्ये कचराकुंडी पूर्णपणे भरून रस्त्यावर सांडली आहे.',
      language: 'mr',
      category: 'Overflowing garbage bin',
      description: 'Kranti Chowk vegetable market public bin overflowing across roadway.',
      location: 'Kranti Chowk Market Corner, Ward 2',
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'ESCALATED',
      department_id: createdDepts['SWM'].id,
      zone_id: createdZones[1].id,
      assigned_officer_id: fieldSWM.id,
      root_incident_id: rootIncident.id,
      confidence_score: 0.95,
      sla_deadline: addHours(now, 4), // 24hr SLA with 20h elapsed -> 83.3% elapsed (>75% = HIGH RISK)
      created_by: citizenPatil.id,
      created_at: addHours(now, -20),
    },
  });

  const sc3B = await prisma.complaint.create({
    data: {
      complaint_id: 'MH-MC-2026-DEMO-03B',
      citizen_id: citizenSunita.id,
      original_text: 'भाजी मंडई क्रांती चौक येथे प्रचंड कचरा साठला आहे. वाहतुकीस अडथळा होत आहे.',
      language: 'mr',
      category: 'Overflowing garbage bin',
      description: 'Massive waste pile blocking traffic at Kranti Chowk vegetable market.',
      location: 'Kranti Chowk, Near City Bus Stop, Ward 2',
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'ESCALATED',
      department_id: createdDepts['SWM'].id,
      zone_id: createdZones[1].id,
      assigned_officer_id: fieldSWM.id,
      root_incident_id: rootIncident.id,
      confidence_score: 0.93,
      sla_deadline: addHours(now, 4),
      created_by: citizenSunita.id,
      created_at: addHours(now, -19),
    },
  });

  const sc3C = await prisma.complaint.create({
    data: {
      complaint_id: 'MH-MC-2026-DEMO-03C',
      citizen_id: citizenPatil.id,
      original_text: 'कचरा कुंडीतील कचरा रस्त्यावर आला आहे, दुर्गंधी सुटली आहे. तातडीने डंपर पाठवा.',
      language: 'mr',
      category: 'Overflowing garbage bin',
      description: 'Foul odor and cattle scattering waste at Kranti Chowk market container.',
      location: 'Kranti Chowk Vegetable Market, Ward 2',
      urgency: 'HIGH',
      priority: 'HIGH',
      status: 'ESCALATED',
      department_id: createdDepts['SWM'].id,
      zone_id: createdZones[1].id,
      assigned_officer_id: fieldSWM.id,
      root_incident_id: rootIncident.id,
      confidence_score: 0.96,
      sla_deadline: addHours(now, 4),
      created_by: citizenPatil.id,
      created_at: addHours(now, -18.5),
    },
  });

  await prisma.complaintRelation.create({
    data: {
      parent_complaint_id: sc3A.id,
      related_complaint_id: sc3B.id,
      relation_type: 'DUPLICATE',
    },
  });
  await prisma.complaintRelation.create({
    data: {
      parent_complaint_id: sc3A.id,
      related_complaint_id: sc3C.id,
      relation_type: 'DUPLICATE',
    },
  });

  await prisma.complaintEvent.create({
    data: {
      complaint_id: sc3A.id,
      event_type: 'SLA_RISK_ESCALATED',
      actor_role: 'SLA_RISK_ENGINE',
      description: 'SLA Risk HIGH: 83.3% of 24h SLA elapsed (20h passed) without resolution. Clustered under Root Incident #INC-1001.',
      created_at: addHours(now, -2),
    },
  });

  console.log('✅ Seeded 3 Canonical Demo Scenarios (Routine, Sensitive Enforcement, Duplicate Clustered).');

  console.log('\n📦 Seeding HackFusion Synthetic Dataset Pack (20 departments, 30 categories, 800 historical records)...');
  await importSyntheticDataset();

  console.log('\n🎉 JanSahayak AI Database Seeding Complete!');
}

main()
  .catch((e) => {
    console.error('❌ Error during seeding:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

