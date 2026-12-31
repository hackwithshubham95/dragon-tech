// JanSahayak AI - Non-Destructive Rich Demo Complaints Seed Script
// Adds 20 active citizen-side complaints (BEFORE photo + dept + officer)
// and 20 officer-resolved complaints (BEFORE citizen photo + AFTER fixed photo
// + inspection + work order + resolution report + timeline + feedback).
//
// Safe & idempotent: NEVER deletes existing users, departments, or complaints.
// Only manages records with complaint_id starting with "MH-MC-DEMO-".

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const DEMO_IMG_DIR = path.join(__dirname, '..', 'public', 'images', 'demo-complaints');

function hashPasswordScrypt(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function resolveDemoImage(baseName) {
  for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
    const abs = path.join(DEMO_IMG_DIR, `${baseName}${ext}`);
    if (fs.existsSync(abs)) {
      const buf = fs.readFileSync(abs);
      return {
        url: `/images/demo-complaints/${baseName}${ext}`,
        sha256: crypto.createHash('sha256').update(buf).digest('hex'),
        fileType: 'IMAGE',
      };
    }
  }
  throw new Error(`Missing demo image for "${baseName}" in ${DEMO_IMG_DIR}`);
}

const DEPT_META = {
  ELE: {
    zoneCode: 'WARD-06',
    officerEmail: 'field.ele@jansahayak.gov.in',
    officerName: 'Kiran Deshpande (Junior Electrical Engineer)',
    designation: 'Junior Engineer (Street Lighting)',
    employeeId: 'MH-NP-ELE-501',
    badgeNo: 'ELE-501',
    phone: '+91 98220 44005',
    crew: 'Electrical Maintenance Crew A',
  },
  PWD: {
    zoneCode: 'WARD-05',
    officerEmail: 'field.pwd@jansahayak.gov.in',
    officerName: 'Mahesh Jagtap (PWD Site Engineer)',
    designation: 'Sectional Engineer (Roads & Bridges)',
    employeeId: 'MH-NP-PWD-105',
    badgeNo: 'PWD-105',
    phone: '+91 98220 44003',
    crew: 'PWD Road Patching Unit 2',
  },
  SWM: {
    zoneCode: 'WARD-01',
    officerEmail: 'field.swm@jansahayak.gov.in',
    officerName: 'Sanjay More (Sanitary Inspector)',
    designation: 'Sanitary Inspector (Ward 1)',
    employeeId: 'MH-NP-SWM-401',
    badgeNo: 'SWM-401',
    phone: '+91 98220 44001',
    crew: 'SWM Compactor Team 1',
  },
  WTR: {
    zoneCode: 'WARD-04',
    officerEmail: 'field.water@jansahayak.gov.in',
    officerName: 'Rajesh Chavan (Junior Water Engineer)',
    designation: 'Junior Engineer (Water Distribution)',
    employeeId: 'MH-NP-WTR-302',
    badgeNo: 'WTR-302',
    phone: '+91 98220 44002',
    crew: 'Water Works Repair Squad B',
  },
  SAN: {
    zoneCode: 'WARD-03',
    officerEmail: 'field.san@jansahayak.gov.in',
    officerName: 'Deepak Jadhav (Drainage Inspector)',
    designation: 'Drainage Inspector (Stormwater)',
    employeeId: 'MH-NP-SAN-601',
    badgeNo: 'SAN-601',
    phone: '+91 98220 44006',
    crew: 'Drainage Desilting Crew 3',
  },
};

// 20 ACTIVE USER-SIDE COMPLAINTS (Citizen BEFORE photo + Dept + Assigned Officer)
const ACTIVE_COMPLAINTS = [
  // ELE (4)
  {
    code: 'MH-MC-DEMO-U01',
    dept: 'ELE',
    pair: 'ele-streetlight',
    category: 'Streetlight not working',
    landmark: 'Near Shivaji Chowk Bus Stop',
    location: 'Garkheda Parisar, Main Approach Road, Ward 6',
    text: 'Three consecutive municipal streetlights near Shivaji Chowk Bus Stop have been completely dark for 5 days. Commuters, women, and senior citizens face safety risk after 7 PM.',
    beforeCaption: 'Citizen photo: Dark unlit streetlight pole near Shivaji Chowk at dusk',
    priority: 'HIGH',
    urgency: 'HIGH',
    status: 'ASSIGNED',
    slaHours: 24,
    daysAgo: 1,
    affected: '120 households',
    lat: 19.8654,
    lng: 75.3492,
  },
  {
    code: 'MH-MC-DEMO-U02',
    dept: 'ELE',
    pair: 'ele-streetlight',
    category: 'Streetlight not working',
    landmark: 'Opposite ZP Primary School Gate',
    location: 'Lane 3, Jyoti Nagar, Ward 6',
    text: 'LED streetlight lamp cover is cracked and the fixture stopped glowing after last night rain. Needs bulb/driver replacement and pole safety check.',
    beforeCaption: 'Citizen photo: Broken lamp cover on dark school-lane pole',
    priority: 'HIGH',
    urgency: 'HIGH',
    status: 'INSPECTION_PENDING',
    slaHours: 36,
    daysAgo: 2,
    affected: '85 students & residents',
    lat: 19.8668,
    lng: 75.3511,
  },
  {
    code: 'MH-MC-DEMO-U03',
    dept: 'ELE',
    pair: 'ele-streetlight',
    category: 'Streetlight not working',
    landmark: 'Near Hanuman Mandir Corner',
    location: 'Sector C, Ulkanagari, Ward 6',
    text: 'Corner streetlight stays off every night leaving the turning blind for two-wheelers. Automated timer box appears disconnected.',
    beforeCaption: 'Citizen photo: Non-functioning corner LED streetlight pole',
    priority: 'MEDIUM',
    urgency: 'MEDIUM',
    status: 'WORK_ASSIGNED',
    slaHours: 48,
    daysAgo: 2,
    affected: '60 residents',
    lat: 19.8641,
    lng: 75.3478,
  },
  {
    code: 'MH-MC-DEMO-U04',
    dept: 'ELE',
    pair: 'ele-streetlight',
    category: 'Streetlight not working',
    landmark: 'Behind Municipal Park Walking Track',
    location: 'Garkheda Stadium Link Road, Ward 6',
    text: 'High-pole walkway lamps stopped turning on after power trip. Elderly morning and evening walkers are struggling in complete darkness.',
    beforeCaption: 'Citizen photo: Unlit walkway streetlight pole after sunset',
    priority: 'MEDIUM',
    urgency: 'MEDIUM',
    status: 'ACTION_PLANNED',
    slaHours: 48,
    daysAgo: 3,
    affected: '150 park visitors',
    lat: 19.8629,
    lng: 75.3525,
  },

  // PWD (4)
  {
    code: 'MH-MC-DEMO-U05',
    dept: 'PWD',
    pair: 'pwd-pothole',
    category: 'Road damage or pothole',
    landmark: 'Near MIDC Signal Turn',
    location: 'Bypass Service Road, Ward 5',
    text: 'Deep water-filled pothole covering half the lane near MIDC signal turn. Two-wheelers have slipped twice this week; urgent asphalt patching required.',
    beforeCaption: 'Citizen photo: Deep rainwater-filled pothole on MIDC service road',
    priority: 'CRITICAL',
    urgency: 'EMERGENCY',
    status: 'WORK_ASSIGNED',
    slaHours: 24,
    daysAgo: 1,
    affected: '500+ daily commuters',
    lat: 19.8732,
    lng: 75.3621,
  },
  {
    code: 'MH-MC-DEMO-U06',
    dept: 'PWD',
    pair: 'pwd-pothole',
    category: 'Road damage or pothole',
    landmark: 'Opposite Bharat Petrol Pump',
    location: 'Industrial Estate Main Road, Ward 5',
    text: 'Edges of asphalt road have crumbled forming a wide crater collecting muddy rainwater and blocking left-turn traffic.',
    beforeCaption: 'Citizen photo: Wide crumbling pothole near petrol pump entrance',
    priority: 'HIGH',
    urgency: 'HIGH',
    status: 'INSPECTION_PENDING',
    slaHours: 48,
    daysAgo: 2,
    affected: '300+ daily vehicles',
    lat: 19.8748,
    lng: 75.3604,
  },
  {
    code: 'MH-MC-DEMO-U07',
    dept: 'PWD',
    pair: 'pwd-pothole',
    category: 'Road damage or pothole',
    landmark: 'In front of Sahyadri Hospital Gate 2',
    location: 'Bypass Link Lane, Ward 5',
    text: 'Broken sunken pothole right outside hospital emergency gate is slowing ambulances and auto-rickshaws. Request hot-mix patch immediately.',
    beforeCaption: 'Citizen photo: Sunken road crater outside hospital Gate 2',
    priority: 'CRITICAL',
    urgency: 'HIGH',
    status: 'ASSIGNED',
    slaHours: 24,
    daysAgo: 1,
    affected: '200+ patients daily',
    lat: 19.8719,
    lng: 75.3587,
  },
  {
    code: 'MH-MC-DEMO-U08',
    dept: 'PWD',
    pair: 'pwd-pothole',
    category: 'Road damage or pothole',
    landmark: 'Near Railway Overbridge Descent',
    location: 'MIDC Connector Road, Ward 5',
    text: 'Heavy rain washed out the previous patch leaving jagged stones and a deep pothole on the descent slope.',
    beforeCaption: 'Citizen photo: Washed-out road surface with deep water pool',
    priority: 'HIGH',
    urgency: 'HIGH',
    status: 'ACTION_PLANNED',
    slaHours: 48,
    daysAgo: 3,
    affected: '400+ commuters',
    lat: 19.8762,
    lng: 75.3638,
  },

  // SWM (4)
  {
    code: 'MH-MC-DEMO-U09',
    dept: 'SWM',
    pair: 'swm-garbage',
    category: 'Overflowing garbage bin',
    landmark: 'Near Shivaji Nagar Vegetable Market',
    location: 'Old City Market Corner, Ward 1',
    text: 'Community garbage bin has not been cleared for 3 days. Wet waste and plastic bags are spilling onto the footpath attracting stray cattle and foul odour.',
    beforeCaption: 'Citizen photo: Overflowing garbage bin mound at market corner',
    priority: 'HIGH',
    urgency: 'HIGH',
    status: 'ASSIGNED',
    slaHours: 24,
    daysAgo: 1,
    affected: '180 shops & homes',
    lat: 19.8781,
    lng: 75.3312,
  },
  {
    code: 'MH-MC-DEMO-U10',
    dept: 'SWM',
    pair: 'swm-garbage',
    category: 'Garbage not collected',
    landmark: 'Behind Ganesh Mandir Lane',
    location: 'Lane 2, Shivaji Nagar, Ward 1',
    text: 'Door-to-door Ghanta Gadi vehicle skipped our lane for 2 consecutive days; household waste bags are piled near the corner bin.',
    beforeCaption: 'Citizen photo: Piled household waste bags beside full bin',
    priority: 'MEDIUM',
    urgency: 'MEDIUM',
    status: 'INSPECTION_PENDING',
    slaHours: 36,
    daysAgo: 2,
    affected: '65 households',
    lat: 19.8774,
    lng: 75.3329,
  },
  {
    code: 'MH-MC-DEMO-U11',
    dept: 'SWM',
    pair: 'swm-garbage',
    category: 'Illegal garbage dumping',
    landmark: 'Adjacent to Old Water Tank Compound',
    location: 'Sector 4 Service Alley, Ward 2',
    text: 'Open garbage dumping and overflowing plastic waste near the compound wall are blocking pedestrians and creating unhygienic mosquito breeding spots.',
    beforeCaption: 'Citizen photo: Scattered plastic waste pile along corner wall',
    priority: 'HIGH',
    urgency: 'HIGH',
    status: 'WORK_ASSIGNED',
    slaHours: 24,
    daysAgo: 2,
    affected: '95 households',
    lat: 19.8798,
    lng: 75.3354,
  },
  {
    code: 'MH-MC-DEMO-U12',
    dept: 'SWM',
    pair: 'swm-garbage',
    category: 'Overflowing garbage bin',
    landmark: 'Opposite City Library Gate',
    location: 'Main Road, Old City, Ward 1',
    text: 'Public waste bin is overflowing past capacity and stray dogs are spreading litter across the entrance steps.',
    beforeCaption: 'Citizen photo: Litter scattered around overflowing municipal bin',
    priority: 'MEDIUM',
    urgency: 'MEDIUM',
    status: 'ACTION_PLANNED',
    slaHours: 48,
    daysAgo: 3,
    affected: '110 visitors daily',
    lat: 19.8765,
    lng: 75.3301,
  },

  // WTR (4)
  {
    code: 'MH-MC-DEMO-U13',
    dept: 'WTR',
    pair: 'wtr-pipeline',
    category: 'Water pipeline leakage',
    landmark: 'Near Market Yard Arch',
    location: 'Station Road, Lane 1, Ward 4',
    text: 'Main drinking water pipeline joint burst this morning causing continuous clean water wastage and flooding the entire residential lane.',
    beforeCaption: 'Citizen photo: Burst municipal water pipe flooding lane',
    priority: 'CRITICAL',
    urgency: 'EMERGENCY',
    status: 'WORK_ASSIGNED',
    slaHours: 12,
    daysAgo: 0,
    affected: '250 households',
    lat: 19.8691,
    lng: 75.3245,
  },
  {
    code: 'MH-MC-DEMO-U14',
    dept: 'WTR',
    pair: 'wtr-pipeline',
    category: 'Water pipeline leakage',
    landmark: 'Opposite Gurudwara Road Crossing',
    location: 'Station Road, Ward 4',
    text: 'Underground supply pipe leaking steadily beneath cracked concrete edge, causing low tap pressure for upstream homes.',
    beforeCaption: 'Citizen photo: Water gushing out from cracked pipeline edge',
    priority: 'HIGH',
    urgency: 'HIGH',
    status: 'INSPECTION_PENDING',
    slaHours: 24,
    daysAgo: 1,
    affected: '140 households',
    lat: 19.8705,
    lng: 75.3258,
  },
  {
    code: 'MH-MC-DEMO-U15',
    dept: 'WTR',
    pair: 'wtr-pipeline',
    category: 'No water supply',
    landmark: 'Behind Krishi Utpanna Bazar',
    location: 'Market Yard Quarters, Ward 4',
    text: 'Pipe leakage at the corner valve has dropped pressure so severely that overhead tanks received no water for 2 days.',
    beforeCaption: 'Citizen photo: Heavy clean water pooling near leaking valve',
    priority: 'HIGH',
    urgency: 'HIGH',
    status: 'ASSIGNED',
    slaHours: 24,
    daysAgo: 2,
    affected: '90 families',
    lat: 19.8682,
    lng: 75.3231,
  },
  {
    code: 'MH-MC-DEMO-U16',
    dept: 'WTR',
    pair: 'wtr-pipeline',
    category: 'Water pipeline leakage',
    landmark: 'Near ST Bus Stand Back Gate',
    location: 'Depot Approach Lane, Ward 4',
    text: 'Cracked feeder pipe is continuously flooding the street shoulder and weakening adjacent road concrete.',
    beforeCaption: 'Citizen photo: Continuous water flow from broken supply line',
    priority: 'HIGH',
    urgency: 'MEDIUM',
    status: 'ACTION_PLANNED',
    slaHours: 36,
    daysAgo: 2,
    affected: '130 households',
    lat: 19.8675,
    lng: 75.3266,
  },

  // SAN (4)
  {
    code: 'MH-MC-DEMO-U17',
    dept: 'SAN',
    pair: 'san-drain',
    category: 'Drain blockage',
    landmark: 'Near Kranti Chowk Flyover Pillar 4',
    location: 'Kranti Chowk Belt, Ward 3',
    text: 'Open concrete stormwater drain is completely choked with plastic bottles and silt causing foul dark water to overflow onto the road edge.',
    beforeCaption: 'Citizen photo: Plastic-choked overflowing stormwater drain',
    priority: 'HIGH',
    urgency: 'HIGH',
    status: 'ASSIGNED',
    slaHours: 24,
    daysAgo: 1,
    affected: '210 commuters & shops',
    lat: 19.8742,
    lng: 75.3398,
  },
  {
    code: 'MH-MC-DEMO-U18',
    dept: 'SAN',
    pair: 'san-drain',
    category: 'Wastewater overflow',
    landmark: 'Outside Civil Hospital Gate 3',
    location: 'Hospital Belt Road, Ward 3',
    text: 'Blocked roadside drainage channel is backing up stagnant sewage near the hospital footpath, creating severe health hazard.',
    beforeCaption: 'Citizen photo: Stagnant dark water backing up open drain',
    priority: 'CRITICAL',
    urgency: 'EMERGENCY',
    status: 'WORK_ASSIGNED',
    slaHours: 12,
    daysAgo: 1,
    affected: '350+ patients & staff',
    lat: 19.8756,
    lng: 75.3412,
  },
  {
    code: 'MH-MC-DEMO-U19',
    dept: 'SAN',
    pair: 'san-drain',
    category: 'Drain blockage',
    landmark: 'Opposite Adalat Road Medical Store',
    location: 'Kranti Chowk West, Ward 3',
    text: 'Silt and construction waste have clogged the stormwater culvert so even light showers flood the shop fronts.',
    beforeCaption: 'Citizen photo: Silt and debris blocking concrete drain flow',
    priority: 'HIGH',
    urgency: 'HIGH',
    status: 'INSPECTION_PENDING',
    slaHours: 36,
    daysAgo: 2,
    affected: '110 shops',
    lat: 19.8729,
    lng: 75.3385,
  },
  {
    code: 'MH-MC-DEMO-U20',
    dept: 'SAN',
    pair: 'san-drain',
    category: 'Wastewater overflow',
    landmark: 'Near Laxmi Colony Entrance',
    location: 'Hospital Link Lane, Ward 3',
    text: 'Stormwater drain overflow due to jammed plastic debris; strong odour and mosquito breeding reported by colony residents.',
    beforeCaption: 'Citizen photo: Blocked roadside drain overflowing onto pavement',
    priority: 'MEDIUM',
    urgency: 'MEDIUM',
    status: 'ACTION_PLANNED',
    slaHours: 48,
    daysAgo: 3,
    affected: '75 families',
    lat: 19.8718,
    lng: 75.3406,
  },
];

// 20 OFFICER-RESOLVED COMPLAINTS (Citizen BEFORE + Officer AFTER fixed photo + full lifecycle)
const RESOLVED_COMPLAINTS = [
  // ELE (4)
  {
    code: 'MH-MC-DEMO-R01',
    dept: 'ELE',
    pair: 'ele-streetlight',
    category: 'Streetlight not working',
    landmark: 'Pole #14, Near Datta Mandir',
    location: 'Garkheda Main Lane, Ward 6',
    text: 'LED streetlight Pole #14 was completely dead for 4 nights causing pitch-dark road near Datta Mandir turning.',
    beforeCaption: 'BEFORE (Citizen): Broken unlit streetlight Pole #14 at dusk',
    afterCaption: 'AFTER (Officer): New 90W LED fixture installed & tested glowing at night',
    actions: 'Replaced burnt LED driver and cracked acrylic diffuser on Pole #14; verified automatic timer relay and earthing.',
    materials: '90W LED Luminaire (1), Waterproof Driver (1), 2.5 sqmm Cable (3m)',
    cost: 4200,
    priority: 'HIGH',
    status: 'CLOSED',
    rating: 5,
    feedback: 'Light is working brightly now. Thank you for quick electrical repair!',
    daysAgo: 6,
    resolvedHoursLater: 18,
  },
  {
    code: 'MH-MC-DEMO-R02',
    dept: 'ELE',
    pair: 'ele-streetlight',
    category: 'Streetlight not working',
    landmark: 'Pole #22, Shantinagar Square',
    location: 'Garkheda Sector B, Ward 6',
    text: 'Streetlight near Shantinagar Square went off during storm; cracked lamp cover exposed internal wiring.',
    beforeCaption: 'BEFORE (Citizen): Dark unlit square with damaged lamp housing',
    afterCaption: 'AFTER (Officer): Fixture replaced and bright white LED restored',
    actions: 'Isolated feeder, replaced damaged luminaire housing, sealed junction box, and verified evening illumination.',
    materials: 'LED Streetlight Head (1), MCB 10A (1), Junction Box Seal Kit',
    cost: 3800,
    priority: 'HIGH',
    status: 'RESOLUTION_REPORTED',
    daysAgo: 4,
    resolvedHoursLater: 16,
  },
  {
    code: 'MH-MC-DEMO-R03',
    dept: 'ELE',
    pair: 'ele-streetlight',
    category: 'Streetlight not working',
    landmark: 'Near Ambedkar Chowk Auto Stand',
    location: 'Garkheda Link Road, Ward 6',
    text: 'Auto stand streetlight was non-functional for 3 evenings causing difficulty for late-night commuters.',
    beforeCaption: 'BEFORE (Citizen): Unlit streetlight pole above auto stand',
    afterCaption: 'AFTER (Officer): Bright LED light restored above auto stand',
    actions: 'Replaced blown fuse link and corroded overhead connector; checked lux output and pole voltage stability.',
    materials: 'HRC Fuse Link (2), Piercing Connector (2), LED Tube Assembly',
    cost: 2950,
    priority: 'MEDIUM',
    status: 'CLOSED',
    rating: 5,
    feedback: 'Fixed within one day. Area feels safe again after 8 PM.',
    daysAgo: 8,
    resolvedHoursLater: 20,
  },
  {
    code: 'MH-MC-DEMO-R04',
    dept: 'ELE',
    pair: 'ele-streetlight',
    category: 'Streetlight not working',
    landmark: 'Opposite Sainik Garden Gate',
    location: 'Ulkanagari Road, Ward 6',
    text: 'Entrance lamp pole failed completely leaving the garden walkway dark after sunset.',
    beforeCaption: 'BEFORE (Citizen): Dark street outside garden gate at night',
    afterCaption: 'AFTER (Officer): Working bright LED pole illuminating garden entry',
    actions: 'Restored underground feeder joint, mounted energy-efficient LED luminaire, and tested photocell switch.',
    materials: 'Photocell Switch (1), 70W LED Fixture (1), Heat-shrink Sleeves',
    cost: 3400,
    priority: 'MEDIUM',
    status: 'RESOLUTION_REPORTED',
    daysAgo: 3,
    resolvedHoursLater: 14,
  },

  // PWD (4)
  {
    code: 'MH-MC-DEMO-R05',
    dept: 'PWD',
    pair: 'pwd-pothole',
    category: 'Road damage or pothole',
    landmark: 'Near Renuka Mata Temple Turn',
    location: 'MIDC Service Road, Ward 5',
    text: 'Large rainwater-filled pothole at Renuka Mata Temple turn caused severe traffic congestion and bike skids.',
    beforeCaption: 'BEFORE (Citizen): Deep muddy water-filled pothole blocking lane',
    afterCaption: 'AFTER (Officer): Hot-mix asphalt patch laid, levelled & compacted',
    actions: 'Drained standing water, excavated loose edges, applied tack coat, laid hot-mix bitumen concrete, and compacted smooth.',
    materials: 'Hot-Mix Asphalt (0.8 MT), Bitumen Emulsion Tack Coat (15L)',
    cost: 14500,
    priority: 'CRITICAL',
    status: 'CLOSED',
    rating: 5,
    feedback: 'Smooth flat road patch completed quickly. No waterlogging now.',
    daysAgo: 7,
    resolvedHoursLater: 22,
  },
  {
    code: 'MH-MC-DEMO-R06',
    dept: 'PWD',
    pair: 'pwd-pothole',
    category: 'Road damage or pothole',
    landmark: 'Outside Bajaj Nagar Gate 1',
    location: 'Bypass Industrial Road, Ward 5',
    text: 'Cracked deep pothole right after speed breaker damaged car tyres during monsoon showers.',
    beforeCaption: 'BEFORE (Citizen): Deep broken pothole after speed breaker',
    afterCaption: 'AFTER (Officer): Dry smooth asphalt resurfacing completed',
    actions: 'Chipped loose aggregate, compacted sub-base WMM layer, sealed with dense bituminous macadam, and rolled flush.',
    materials: 'WMM Aggregate (0.5 cum), Bituminous Concrete (0.6 MT)',
    cost: 16800,
    priority: 'HIGH',
    status: 'RESOLUTION_REPORTED',
    daysAgo: 5,
    resolvedHoursLater: 26,
  },
  {
    code: 'MH-MC-DEMO-R07',
    dept: 'PWD',
    pair: 'pwd-pothole',
    category: 'Road damage or pothole',
    landmark: 'Near Waluj Bus Stop Bay',
    location: 'MIDC Main Road, Ward 5',
    text: 'Wide crater formed in the bus bay stopping city buses from pulling safely to the kerb.',
    beforeCaption: 'BEFORE (Citizen): Wide pothole filled with murky rainwater',
    afterCaption: 'AFTER (Officer): Level blacktop repair finished and cured',
    actions: 'Barricaded bay, removed saturated base, laid cold/hot patch mix in two compacted lifts, verified drainage camber.',
    materials: 'Dense Bituminous Macadam (1.1 MT), Primer Coat (20L)',
    cost: 28500,
    priority: 'HIGH',
    status: 'CLOSED',
    rating: 4,
    feedback: 'Good work by PWD team, bus bay is usable and smooth now.',
    daysAgo: 10,
    resolvedHoursLater: 30,
  },
  {
    code: 'MH-MC-DEMO-R08',
    dept: 'PWD',
    pair: 'pwd-pothole',
    category: 'Road damage or pothole',
    landmark: 'In front of Saraswati High School',
    location: 'Bypass School Lane, Ward 5',
    text: 'Deep pothole in front of school gate splashed dirty water on students and slowed morning buses.',
    beforeCaption: 'BEFORE (Citizen): Flooded pothole right outside school gate',
    afterCaption: 'AFTER (Officer): Smooth levelled asphalt patch completed',
    actions: 'Cleared slurry, squared cut edges, laid compacted asphalt patch flush with existing road grade.',
    materials: 'Bitumen Patch Mix (0.7 MT), Crushed Stone Chips (0.2 cum)',
    cost: 11200,
    priority: 'HIGH',
    status: 'RESOLUTION_REPORTED',
    daysAgo: 4,
    resolvedHoursLater: 19,
  },

  // SWM (4)
  {
    code: 'MH-MC-DEMO-R09',
    dept: 'SWM',
    pair: 'swm-garbage',
    category: 'Overflowing garbage bin',
    landmark: 'Near Tilak Path Corner',
    location: 'Shivaji Nagar Main Corner, Ward 1',
    text: 'Municipal garbage bin overflowed for two days spilling plastic bags across the entire pavement corner.',
    beforeCaption: 'BEFORE (Citizen): Overflowing bin and garbage mound on corner',
    afterCaption: 'AFTER (Officer): Waste lifted, pavement swept & closed bin sanitized',
    actions: 'Dispatched compactor truck, lifted all accumulated waste, swept corner pavement, applied bleaching powder, and closed bin lid.',
    materials: 'Bleaching Powder (2 kg), Heavy-Duty Broom & Disinfectant Spray',
    cost: 1200,
    priority: 'HIGH',
    status: 'CLOSED',
    rating: 5,
    feedback: 'Corner is spotless now and smell is completely gone.',
    daysAgo: 6,
    resolvedHoursLater: 10,
  },
  {
    code: 'MH-MC-DEMO-R10',
    dept: 'SWM',
    pair: 'swm-garbage',
    category: 'Garbage not collected',
    landmark: 'Opposite Balaji Dairy',
    location: 'CIDCO Sector 4 Cross Road, Ward 2',
    text: 'Roadside waste bin remained overflowing since Sunday morning attracting dogs and flies.',
    beforeCaption: 'BEFORE (Citizen): Spilled waste bags surrounding open bin',
    afterCaption: 'AFTER (Officer): Spot cleared, swept clean & bin emptied',
    actions: 'Emptied twin bin into tipper vehicle, collected scattered plastic litter, and sanitized base platform.',
    materials: 'Disinfectant Solution (3L), Garbage Liner Bags (4)',
    cost: 950,
    priority: 'MEDIUM',
    status: 'RESOLUTION_REPORTED',
    daysAgo: 3,
    resolvedHoursLater: 8,
  },
  {
    code: 'MH-MC-DEMO-R11',
    dept: 'SWM',
    pair: 'swm-garbage',
    category: 'Illegal garbage dumping',
    landmark: 'Near Old Grain Market Gate',
    location: 'Shivaji Nagar Ward 1',
    text: 'Heaped commercial plastic and organic refuse blocked sidewalk movement outside the grain market.',
    beforeCaption: 'BEFORE (Citizen): Market waste mound overflowing on street',
    afterCaption: 'AFTER (Officer): Full clearance completed & clean bin placed',
    actions: 'Cleared 1.2 tonnes of mixed waste with JCB/tipper, pressure-washed corner slab, and installed warning stencil.',
    materials: 'Lime Powder (5 kg), Litter Pickers & Tipper Trip',
    cost: 2400,
    priority: 'HIGH',
    status: 'CLOSED',
    rating: 5,
    feedback: 'Very clean work. Please keep daily pickup regular.',
    daysAgo: 9,
    resolvedHoursLater: 12,
  },
  {
    code: 'MH-MC-DEMO-R12',
    dept: 'SWM',
    pair: 'swm-garbage',
    category: 'Overflowing garbage bin',
    landmark: 'Beside Municipal Health Post',
    location: 'Old City Lane 5, Ward 1',
    text: 'Overflowing garbage point adjacent to the health post entrance raised hygiene concerns.',
    beforeCaption: 'BEFORE (Citizen): Litter spilled across health post corner',
    afterCaption: 'AFTER (Officer): Cleared, disinfected & closed bin restored',
    actions: 'Cleared bin and loose debris, scrubbed curb, sprayed sodium hypochlorite solution around health post periphery.',
    materials: 'Sanitization Spray (2L), Bleaching Powder (1.5 kg)',
    cost: 1100,
    priority: 'HIGH',
    status: 'RESOLUTION_REPORTED',
    daysAgo: 4,
    resolvedHoursLater: 9,
  },

  // WTR (4)
  {
    code: 'MH-MC-DEMO-R13',
    dept: 'WTR',
    pair: 'wtr-pipeline',
    category: 'Water pipeline leakage',
    landmark: 'Near Station Road Milk Booth',
    location: 'Station Road, Ward 4',
    text: 'Burst 100mm municipal drinking water pipeline flooded the lane wasting thousands of litres of potable water.',
    beforeCaption: 'BEFORE (Citizen): Water gushing from burst underground pipe',
    afterCaption: 'AFTER (Officer): Pipe joint clamped, sealed & concrete patch cured',
    actions: 'Shut zone sluice valve, excavated trench, replaced split rubber gasket & coupler collar, pressure-tested at 3 bar, restored concrete patch.',
    materials: '100mm DI Repair Collar (1), Rubber Gasket (2), Cement/Sand Mix',
    cost: 8900,
    priority: 'CRITICAL',
    status: 'CLOSED',
    rating: 5,
    feedback: 'No more leakage and full water pressure returned immediately.',
    daysAgo: 7,
    resolvedHoursLater: 14,
  },
  {
    code: 'MH-MC-DEMO-R14',
    dept: 'WTR',
    pair: 'wtr-pipeline',
    category: 'Water pipeline leakage',
    landmark: 'Opposite Joshi Clinic',
    location: 'Market Yard Lane 3, Ward 4',
    text: 'Steady leak from cracked pipe edge turned the street into a puddle and lowered water supply pressure.',
    beforeCaption: 'BEFORE (Citizen): Clean water pooling along cracked pipe edge',
    afterCaption: 'AFTER (Officer): Sealed new joint & dry concrete cover completed',
    actions: 'Cut out cracked PVC feeder section, solvent-welded heavy-duty coupler, verified zero seepage, backfilled and paved neat patch.',
    materials: '90mm uPVC Pipe (1.5m), Repair Coupler (2), M20 Concrete Mix',
    cost: 5400,
    priority: 'HIGH',
    status: 'RESOLUTION_REPORTED',
    daysAgo: 4,
    resolvedHoursLater: 11,
  },
  {
    code: 'MH-MC-DEMO-R15',
    dept: 'WTR',
    pair: 'wtr-pipeline',
    category: 'Water pipeline leakage',
    landmark: 'Near Padampura Water Tank Gate',
    location: 'Station Road West, Ward 4',
    text: 'High-pressure feeder line leak sprayed water across the concrete lane during morning supply hours.',
    beforeCaption: 'BEFORE (Citizen): Active pipeline burst flooding lane',
    afterCaption: 'AFTER (Officer): Leak arrested and lane restored dry',
    actions: 'Isolated feeder line, fitted stainless steel repair clamp, inspected adjoining joints, sealed surface concrete.',
    materials: 'SS Repair Clamp (1), Fast-set Mortar (2 bags)',
    cost: 7600,
    priority: 'HIGH',
    status: 'CLOSED',
    rating: 4,
    feedback: 'Leakage stopped quickly. Appreciate the fast response.',
    daysAgo: 9,
    resolvedHoursLater: 15,
  },
  {
    code: 'MH-MC-DEMO-R16',
    dept: 'WTR',
    pair: 'wtr-pipeline',
    category: 'No water supply',
    landmark: 'Behind Central Warehouse Road',
    location: 'Market Yard Sector A, Ward 4',
    text: 'Broken pipe joint diverted entire morning supply onto the road leaving 40 homes dry.',
    beforeCaption: 'BEFORE (Citizen): Broken supply pipe wasting water on street',
    afterCaption: 'AFTER (Officer): Sealed pipe patch verified leak-free',
    actions: 'Excavated damaged elbow joint, fitted new CI flanged bend, pressure-tested line during full supply, finished concrete restoration.',
    materials: 'CI Flanged Bend (1), Bolt Set, Concrete Patch Mix',
    cost: 9200,
    priority: 'HIGH',
    status: 'RESOLUTION_REPORTED',
    daysAgo: 3,
    resolvedHoursLater: 13,
  },

  // SAN (4)
  {
    code: 'MH-MC-DEMO-R17',
    dept: 'SAN',
    pair: 'san-drain',
    category: 'Drain blockage',
    landmark: 'Near Kranti Chowk Bus Bay',
    location: 'Kranti Chowk Road, Ward 3',
    text: 'Open stormwater drain was choked solid with plastic bottles and silt causing foul stagnant water overflow.',
    beforeCaption: 'BEFORE (Citizen): Plastic-clogged overflowing stormwater drain',
    afterCaption: 'AFTER (Officer): Drain desilted & cleared for free water flow',
    actions: 'Removed plastic debris and 1.4m3 silt using suction/manual crew, flushed channel with jetting water, carted waste to disposal site.',
    materials: 'De-silting Tools, Lime Powder (3 kg), Waste Carting Trip',
    cost: 3600,
    priority: 'HIGH',
    status: 'CLOSED',
    rating: 5,
    feedback: 'Drain is completely clear now and rainwater flows smoothly.',
    daysAgo: 7,
    resolvedHoursLater: 15,
  },
  {
    code: 'MH-MC-DEMO-R18',
    dept: 'SAN',
    pair: 'san-drain',
    category: 'Wastewater overflow',
    landmark: 'Outside District Hospital Parking',
    location: 'Hospital Belt, Ward 3',
    text: 'Blocked roadside drainage channel flooded stagnant dark water beside the hospital parking exit.',
    beforeCaption: 'BEFORE (Citizen): Blocked drain overflowing dark water',
    afterCaption: 'AFTER (Officer): Clean desilted concrete drain channel',
    actions: 'Jet-cleared cross culvert, scooped silt traps clean, applied anti-larval spray along channel walls.',
    materials: 'Jetting Unit Hours (2h), Anti-Larval Spray (2L)',
    cost: 4100,
    priority: 'CRITICAL',
    status: 'RESOLUTION_REPORTED',
    daysAgo: 4,
    resolvedHoursLater: 12,
  },
  {
    code: 'MH-MC-DEMO-R19',
    dept: 'SAN',
    pair: 'san-drain',
    category: 'Drain blockage',
    landmark: 'Near Sangam Talkies Square',
    location: 'Kranti Chowk South, Ward 3',
    text: 'Stormwater channel jammed with discarded bags caused persistent backflow into nearby shop steps.',
    beforeCaption: 'BEFORE (Citizen): Silt & plastic clogging roadside drain',
    afterCaption: 'AFTER (Officer): Unblocked & cleaned stormwater channel',
    actions: 'Extracted jammed bags and hardened silt, flushed line downstream, checked grating alignment, dusted bleaching powder.',
    materials: 'Bleaching Powder (2 kg), Silt Removal Crew',
    cost: 2800,
    priority: 'HIGH',
    status: 'CLOSED',
    rating: 4,
    feedback: 'Drain cleared properly and bad smell reduced a lot.',
    daysAgo: 10,
    resolvedHoursLater: 18,
  },
  {
    code: 'MH-MC-DEMO-R20',
    dept: 'SAN',
    pair: 'san-drain',
    category: 'Wastewater overflow',
    landmark: 'Opposite Nutan College Footpath',
    location: 'Hospital Link Road, Ward 3',
    text: 'Open drain blocked by silt and plastic waste caused stagnant water right next to student footpath.',
    beforeCaption: 'BEFORE (Citizen): Overflowing blocked drain along footpath',
    afterCaption: 'AFTER (Officer): Cleared desilted drain with neat slab edge',
    actions: 'Manually desilted 40m drain stretch, cleared culvert mouth, washed footpath slab, and sprayed mosquito larvicide.',
    materials: 'Larvicide (1.5L), Disinfectant & Silt Carting',
    cost: 3200,
    priority: 'MEDIUM',
    status: 'RESOLUTION_REPORTED',
    daysAgo: 3,
    resolvedHoursLater: 14,
  },
];

async function ensureRole(name, description) {
  const existing = await prisma.role.findUnique({ where: { name } });
  if (existing) return existing;
  return prisma.role.create({ data: { name, description } });
}

async function ensureDeptOfficer(deptCode, dept, fieldRole, demoPassHash) {
  const meta = DEPT_META[deptCode];
  let user = await prisma.user.findUnique({ where: { email: meta.officerEmail } });
  if (!user) {
    user = await prisma.user.create({
      data: {
        name: meta.officerName,
        email: meta.officerEmail,
        phone: meta.phone,
        role: 'FIELD_OFFICER',
        department_id: dept.id,
        password_hash: demoPassHash,
      },
    });
    await prisma.userRole.upsert({
      where: { user_id_role_id: { user_id: user.id, role_id: fieldRole.id } },
      update: {},
      create: { user_id: user.id, role_id: fieldRole.id },
    });
  }

  let officer = await prisma.officer.findFirst({
    where: {
      OR: [{ user_id: user.id }, { employee_id: meta.employeeId }],
    },
    include: { user: true },
  });
  if (!officer) {
    officer = await prisma.officer.create({
      data: {
        user_id: user.id,
        department_id: dept.id,
        designation: meta.designation,
        employee_id: meta.employeeId,
        phone: meta.phone,
        badge_no: meta.badgeNo,
        is_available: true,
      },
      include: { user: true },
    });
  }
  return officer;
}

async function main() {
  console.log('🚀 Seeding 20 active citizen + 20 officer-resolved demo complaints (non-destructive)...');

  const depts = await prisma.department.findMany();
  const deptByCode = Object.fromEntries(depts.map((d) => [d.code, d]));
  for (const code of ['ELE', 'PWD', 'SWM', 'WTR', 'SAN']) {
    if (!deptByCode[code]) {
      throw new Error(`Required department "${code}" missing in database.`);
    }
  }

  const zones = await prisma.departmentZone.findMany();
  const zoneByCode = Object.fromEntries(zones.map((z) => [z.zone_code, z]));

  const fieldRole = await ensureRole(
    'FIELD_OFFICER',
    'Junior Engineer / Sanitary Inspector conducting field inspections'
  );
  const demoPassHash = hashPasswordScrypt('demo123');

  const officersByDept = {};
  for (const code of ['ELE', 'PWD', 'SWM', 'WTR', 'SAN']) {
    officersByDept[code] = await ensureDeptOfficer(code, deptByCode[code], fieldRole, demoPassHash);
    console.log(`  👮 ${code}: ${officersByDept[code].user.name}`);
  }

  const citizens = await prisma.user.findMany({ where: { role: 'CITIZEN' }, orderBy: { created_at: 'asc' } });
  if (citizens.length === 0) throw new Error('No CITIZEN users found in database.');
  const adminUser =
    (await prisma.user.findFirst({ where: { role: 'ADMIN' } })) ||
    (await prisma.user.findFirst({ where: { role: 'SENIOR_OFFICER' } }));
  const seniorUser =
    (await prisma.user.findFirst({ where: { role: 'SENIOR_OFFICER' } })) || adminUser;

  // Verify all required image files exist before writing to DB
  const imageCache = {};
  for (const pair of ['ele-streetlight', 'pwd-pothole', 'swm-garbage', 'wtr-pipeline', 'san-drain']) {
    imageCache[`${pair}-before`] = resolveDemoImage(`${pair}-before`);
    imageCache[`${pair}-after`] = resolveDemoImage(`${pair}-after`);
  }
  console.log('  🖼️ All 10 photorealistic BEFORE/AFTER image files verified on disk.');

  const now = Date.now();
  let activeUpserted = 0;
  let resolvedUpserted = 0;

  // Helper to replace children idempotently for a single DEMO complaint only
  async function resetDemoChildren(complaintDbId, legacyKey) {
    await prisma.citizenFeedback.deleteMany({ where: { OR: [{ complaint_id: complaintDbId }, { legacy_key: legacyKey }] } });
    await prisma.resolutionReport.deleteMany({ where: { complaint_id: complaintDbId } });
    await prisma.workOrder.deleteMany({ where: { complaint_id: complaintDbId } });
    await prisma.approval.deleteMany({ where: { complaint_id: complaintDbId } });
    await prisma.inspectionReport.deleteMany({ where: { complaint_id: complaintDbId } });
    await prisma.complaintEvidence.deleteMany({ where: { complaint_id: complaintDbId } });
    await prisma.complaintAssignment.deleteMany({ where: { complaint_id: complaintDbId } });
    await prisma.complaintStatusHistory.deleteMany({ where: { complaint_id: complaintDbId } });
    await prisma.complaintEvent.deleteMany({ where: { complaint_id: complaintDbId } });
  }

  // 1. Seed 20 active citizen complaints
  for (let i = 0; i < ACTIVE_COMPLAINTS.length; i++) {
    const item = ACTIVE_COMPLAINTS[i];
    const dept = deptByCode[item.dept];
    const officer = officersByDept[item.dept];
    const zone = zoneByCode[DEPT_META[item.dept].zoneCode] || zones[0];
    const citizen = citizens[i % citizens.length];
    const createdAt = new Date(now - item.daysAgo * 86400000 - (i % 6) * 3600000);
    const slaDeadline = new Date(createdAt.getTime() + item.slaHours * 3600000);
    const beforeImg = imageCache[`${item.pair}-before`];
    const fp = crypto.createHash('sha256').update(item.code).digest('hex');

    const aiJson = JSON.stringify({
      summary: item.text.slice(0, 140),
      sentiment: item.priority === 'CRITICAL' ? 'URGENT' : 'CONCERNED',
      sentiment_source: 'DETERMINISTIC_LEXICON',
      department_code: item.dept,
      routing_reason: `Matched ${item.category} directly to ${dept.name}`,
      affected_population: item.affected,
      is_mock: true,
    });

    const complaint = await prisma.complaint.upsert({
      where: { complaint_id: item.code },
      update: {
        citizen_id: citizen.id,
        department_id: dept.id,
        zone_id: zone?.id || null,
        assigned_officer_id: officer.id,
        category: item.category,
        subcategory: item.landmark,
        description: item.text,
        original_text: item.text,
        location: item.location,
        latitude: item.lat,
        longitude: item.lng,
        priority: item.priority,
        urgency: item.urgency,
        status: item.status,
        sla_deadline: slaDeadline,
        affected_population: item.affected,
        confidence_score: 0.94,
        ai_extracted_json: aiJson,
        needs_officer: false,
        sensitive_flag: false,
        identity_protection_flag: false,
        created_at: createdAt,
        updated_at: new Date(createdAt.getTime() + 2 * 3600000),
      },
      create: {
        complaint_id: item.code,
        citizen_id: citizen.id,
        department_id: dept.id,
        zone_id: zone?.id || null,
        assigned_officer_id: officer.id,
        category: item.category,
        subcategory: item.landmark,
        description: item.text,
        original_text: item.text,
        language: 'en',
        location: item.location,
        latitude: item.lat,
        longitude: item.lng,
        priority: item.priority,
        urgency: item.urgency,
        status: item.status,
        sla_deadline: slaDeadline,
        affected_population: item.affected,
        confidence_score: 0.94,
        ai_extracted_json: aiJson,
        content_fingerprint: fp,
        needs_officer: false,
        sensitive_flag: false,
        identity_protection_flag: false,
        created_by: citizen.id,
        created_at: createdAt,
        updated_at: new Date(createdAt.getTime() + 2 * 3600000),
      },
    });

    await resetDemoChildren(complaint.id, `fb-${item.code}`);

    await prisma.complaintEvidence.create({
      data: {
        complaint_id: complaint.id,
        file_url: beforeImg.url,
        file_type: beforeImg.fileType,
        caption: item.beforeCaption,
        uploaded_by_id: citizen.id,
        role: 'BEFORE',
        sha256_hash: beforeImg.sha256,
        captured_at: createdAt,
        exif_lat: item.lat,
        exif_lng: item.lng,
        verification_status: 'ACCEPTED',
        created_at: createdAt,
      },
    });

    await prisma.complaintAssignment.create({
      data: {
        complaint_id: complaint.id,
        assigned_to_user_id: officer.user_id,
        assigned_by_user_id: adminUser.id,
        role: officer.designation,
        notes: `Assigned to ${officer.user.name} (${dept.name}) for field inspection and resolution.`,
        created_at: new Date(createdAt.getTime() + 30 * 60000),
      },
    });

    await prisma.complaintStatusHistory.createMany({
      data: [
        {
          complaint_id: complaint.id,
          from_status: 'DRAFT',
          to_status: 'REGISTERED',
          changed_by_id: citizen.id,
          remarks: 'Complaint registered with citizen photo evidence.',
          created_at: createdAt,
        },
        {
          complaint_id: complaint.id,
          from_status: 'REGISTERED',
          to_status: item.status,
          changed_by_id: adminUser.id,
          remarks: `Routed to ${dept.name} and assigned to ${officer.user.name}.`,
          created_at: new Date(createdAt.getTime() + 45 * 60000),
        },
      ],
    });

    await prisma.complaintEvent.createMany({
      data: [
        {
          complaint_id: complaint.id,
          event_type: 'REGISTERED',
          actor_id: citizen.id,
          actor_role: 'CITIZEN',
          description: `Citizen uploaded complaint photo and lodged grievance in ${dept.name}.`,
          payload_json: JSON.stringify({ actor_name: citizen.name, attachment_url: beforeImg.url }),
          created_at: createdAt,
        },
        {
          complaint_id: complaint.id,
          event_type: 'ASSIGNED',
          actor_id: adminUser.id,
          actor_role: 'ADMIN',
          description: `Assigned to ${officer.user.name} (${dept.name}) — SLA ${item.slaHours}h.`,
          payload_json: JSON.stringify({ actor_name: adminUser.name }),
          created_at: new Date(createdAt.getTime() + 45 * 60000),
        },
      ],
    });

    activeUpserted++;
  }

  // 2. Seed 20 officer-resolved complaints (BEFORE citizen + AFTER officer photo + full lifecycle)
  for (let i = 0; i < RESOLVED_COMPLAINTS.length; i++) {
    const item = RESOLVED_COMPLAINTS[i];
    const dept = deptByCode[item.dept];
    const officer = officersByDept[item.dept];
    const zone = zoneByCode[DEPT_META[item.dept].zoneCode] || zones[0];
    const citizen = citizens[(i + 1) % citizens.length];
    const createdAt = new Date(now - item.daysAgo * 86400000 - (i % 5) * 3600000);
    const inspectedAt = new Date(createdAt.getTime() + 4 * 3600000);
    const resolvedAt = new Date(createdAt.getTime() + item.resolvedHoursLater * 3600000);
    const slaDeadline = new Date(createdAt.getTime() + 48 * 3600000);
    const beforeImg = imageCache[`${item.pair}-before`];
    const afterImg = imageCache[`${item.pair}-after`];
    const fp = crypto.createHash('sha256').update(item.code).digest('hex');

    const aiJson = JSON.stringify({
      summary: item.text.slice(0, 140),
      sentiment: 'RESOLVED_POSITIVE',
      sentiment_source: 'DETERMINISTIC_LEXICON',
      department_code: item.dept,
      routing_reason: `Auto-routed ${item.category} to ${dept.name}`,
      is_mock: true,
    });

    const complaint = await prisma.complaint.upsert({
      where: { complaint_id: item.code },
      update: {
        citizen_id: citizen.id,
        department_id: dept.id,
        zone_id: zone?.id || null,
        assigned_officer_id: officer.id,
        category: item.category,
        subcategory: item.landmark,
        description: item.text,
        original_text: item.text,
        location: item.location,
        priority: item.priority,
        urgency: item.priority === 'CRITICAL' ? 'EMERGENCY' : item.priority,
        status: item.status,
        sla_deadline: slaDeadline,
        confidence_score: 0.96,
        ai_extracted_json: aiJson,
        needs_officer: false,
        sensitive_flag: false,
        identity_protection_flag: false,
        created_at: createdAt,
        updated_at: resolvedAt,
      },
      create: {
        complaint_id: item.code,
        citizen_id: citizen.id,
        department_id: dept.id,
        zone_id: zone?.id || null,
        assigned_officer_id: officer.id,
        category: item.category,
        subcategory: item.landmark,
        description: item.text,
        original_text: item.text,
        language: 'en',
        location: item.location,
        priority: item.priority,
        urgency: item.priority === 'CRITICAL' ? 'EMERGENCY' : item.priority,
        status: item.status,
        sla_deadline: slaDeadline,
        confidence_score: 0.96,
        ai_extracted_json: aiJson,
        content_fingerprint: fp,
        needs_officer: false,
        sensitive_flag: false,
        identity_protection_flag: false,
        created_by: citizen.id,
        created_at: createdAt,
        updated_at: resolvedAt,
      },
    });

    await resetDemoChildren(complaint.id, `fb-${item.code}`);

    // BEFORE citizen photo (earlier timestamp)
    await prisma.complaintEvidence.create({
      data: {
        complaint_id: complaint.id,
        file_url: beforeImg.url,
        file_type: beforeImg.fileType,
        caption: item.beforeCaption,
        uploaded_by_id: citizen.id,
        role: 'BEFORE',
        sha256_hash: beforeImg.sha256,
        captured_at: createdAt,
        verification_status: 'ACCEPTED',
        created_at: createdAt,
      },
    });

    // AFTER officer resolution photo (later timestamp)
    await prisma.complaintEvidence.create({
      data: {
        complaint_id: complaint.id,
        file_url: afterImg.url,
        file_type: afterImg.fileType,
        caption: item.afterCaption,
        uploaded_by_id: officer.user_id,
        role: 'AFTER',
        sha256_hash: afterImg.sha256,
        captured_at: resolvedAt,
        verification_status: 'VERIFIED_IMPROVEMENT',
        verification_json: JSON.stringify({
          decision: 'VERIFIED_IMPROVEMENT',
          duplicateDetected: false,
          beforeAfterChecked: true,
          humanReviewed: true,
          reviewerNote: `Field work verified by ${officer.user.name}.`,
        }),
        created_at: resolvedAt,
      },
    });

    await prisma.complaintAssignment.create({
      data: {
        complaint_id: complaint.id,
        assigned_to_user_id: officer.user_id,
        assigned_by_user_id: adminUser.id,
        role: officer.designation,
        notes: `Assigned to ${officer.user.name} (${dept.name}).`,
        created_at: new Date(createdAt.getTime() + 20 * 60000),
      },
    });

    await prisma.inspectionReport.create({
      data: {
        complaint_id: complaint.id,
        inspector_id: officer.user_id,
        inspection_date: inspectedAt,
        findings: `Site inspected at ${item.landmark}. Confirmed ${item.category.toLowerCase()} requiring ${DEPT_META[item.dept].crew}.`,
        estimated_cost: item.cost,
        recommended_action: item.actions,
        location_verified: true,
        problem_confirmed: true,
        severity: item.priority === 'CRITICAL' ? 'HIGH' : item.priority,
        required_work: item.actions,
        materials_required: item.materials,
        is_verified: true,
        created_at: inspectedAt,
      },
    });

    await prisma.workOrder.create({
      data: {
        complaint_id: complaint.id,
        order_code: `WO-${item.code.replace('MH-MC-', '')}`,
        contractor_or_crew: DEPT_META[item.dept].crew,
        description: item.actions,
        scheduled_start: inspectedAt,
        scheduled_end: resolvedAt,
        status: 'COMPLETED',
        idempotency_key: `wo-key-${item.code}`,
        policy_version_tag: 'V1',
        created_at: inspectedAt,
      },
    });

    await prisma.approval.create({
      data: {
        complaint_id: complaint.id,
        approver_id: seniorUser.id,
        approval_type: item.cost > 25000 ? 'FINANCIAL_SANCTION' : 'WORK_COMPLETION',
        status: 'APPROVED',
        comments: `Sanctioned INR ${item.cost} work completion verified with AFTER site photo.`,
        approved_at: new Date(inspectedAt.getTime() + 3600000),
        created_at: new Date(inspectedAt.getTime() + 3600000),
      },
    });

    await prisma.resolutionReport.create({
      data: {
        complaint_id: complaint.id,
        resolved_by_id: officer.user_id,
        actions_taken: item.actions,
        materials_used: item.materials,
        completion_date: resolvedAt,
        citizen_signoff: item.status === 'CLOSED',
        verification_notes: `${item.afterCaption} (Verified by ${officer.user.name})`,
        is_verified: true,
        created_at: resolvedAt,
      },
    });

    const historyRows = [
      {
        complaint_id: complaint.id,
        from_status: 'DRAFT',
        to_status: 'REGISTERED',
        changed_by_id: citizen.id,
        remarks: 'Citizen registered complaint with BEFORE photograph.',
        created_at: createdAt,
      },
      {
        complaint_id: complaint.id,
        from_status: 'REGISTERED',
        to_status: 'INSPECTION_PENDING',
        changed_by_id: adminUser.id,
        remarks: `Routed to ${dept.name}, assigned to ${officer.user.name}.`,
        created_at: new Date(createdAt.getTime() + 20 * 60000),
      },
      {
        complaint_id: complaint.id,
        from_status: 'INSPECTION_PENDING',
        to_status: 'WORK_ASSIGNED',
        changed_by_id: officer.user_id,
        remarks: `Field inspection complete; ${DEPT_META[item.dept].crew} dispatched.`,
        created_at: inspectedAt,
      },
      {
        complaint_id: complaint.id,
        from_status: 'WORK_ASSIGNED',
        to_status: 'RESOLUTION_REPORTED',
        changed_by_id: officer.user_id,
        remarks: `Work completed with AFTER photo proof: ${item.afterCaption}`,
        created_at: resolvedAt,
      },
    ];
    if (item.status === 'CLOSED') {
      historyRows.push({
        complaint_id: complaint.id,
        from_status: 'RESOLUTION_REPORTED',
        to_status: 'CLOSED',
        changed_by_id: citizen.id,
        remarks: `Citizen confirmed resolution (${item.rating}/5 stars).`,
        created_at: new Date(resolvedAt.getTime() + 2 * 3600000),
      });
    }
    await prisma.complaintStatusHistory.createMany({ data: historyRows });

    const eventRows = [
      {
        complaint_id: complaint.id,
        event_type: 'REGISTERED',
        actor_id: citizen.id,
        actor_role: 'CITIZEN',
        description: `Citizen filed complaint with BEFORE photo (${item.category}).`,
        payload_json: JSON.stringify({ actor_name: citizen.name, attachment_url: beforeImg.url }),
        created_at: createdAt,
      },
      {
        complaint_id: complaint.id,
        event_type: 'ASSIGNED',
        actor_id: adminUser.id,
        actor_role: 'ADMIN',
        description: `Assigned to ${officer.user.name} (${dept.name}).`,
        payload_json: JSON.stringify({ actor_name: adminUser.name }),
        created_at: new Date(createdAt.getTime() + 20 * 60000),
      },
      {
        complaint_id: complaint.id,
        event_type: 'INSPECTION_SUBMITTED',
        actor_id: officer.user_id,
        actor_role: 'FIELD_OFFICER',
        description: `Inspection completed (est. INR ${item.cost}). ${item.materials}.`,
        payload_json: JSON.stringify({ actor_name: officer.user.name }),
        created_at: inspectedAt,
      },
      {
        complaint_id: complaint.id,
        event_type: 'RESOLVED',
        actor_id: officer.user_id,
        actor_role: 'FIELD_OFFICER',
        description: `Officer resolved issue and uploaded AFTER proof photo: ${item.actions}`,
        payload_json: JSON.stringify({ actor_name: officer.user.name, attachment_url: afterImg.url }),
        created_at: resolvedAt,
      },
    ];
    if (item.status === 'CLOSED') {
      eventRows.push({
        complaint_id: complaint.id,
        event_type: 'CLOSED',
        actor_id: citizen.id,
        actor_role: 'CITIZEN',
        description: `Citizen verified fix & closed ticket (${item.rating}/5): "${item.feedback}"`,
        payload_json: JSON.stringify({ actor_name: citizen.name }),
        created_at: new Date(resolvedAt.getTime() + 2 * 3600000),
      });
      await prisma.citizenFeedback.create({
        data: {
          grievance_id: complaint.id,
          complaint_id: complaint.id,
          citizen_user_id: citizen.id,
          citizen_name: citizen.name,
          rating: item.rating,
          comment: item.feedback,
          reopened: false,
          legacy_key: `fb-${item.code}`,
          created_at: new Date(resolvedAt.getTime() + 2 * 3600000),
        },
      });
    }
    await prisma.complaintEvent.createMany({ data: eventRows });

    resolvedUpserted++;
  }

  const totalComplaints = await prisma.complaint.count();
  const totalEvidence = await prisma.complaintEvidence.count();
  console.log(`\n✅ Done!`);
  console.log(`   Active user-side demo complaints upserted:   ${activeUpserted}`);
  console.log(`   Officer-resolved demo complaints upserted:   ${resolvedUpserted}`);
  console.log(`   Total complaints in DB (existing preserved): ${totalComplaints}`);
  console.log(`   Total evidence rows in DB:                   ${totalEvidence}`);
}

main()
  .catch((e) => {
    console.error('❌ Demo seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
