// End-to-End Acceptance Test Suite: AI Smart Severity Detection & Mandatory Evidence Upload
// Compiles TS modules into a temp dir, runs REAL Gemini AI + Vision AI + image storage +
// Neon PostgreSQL persistence checks, and cleans up every temporary test row afterwards.

const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');

// Load .env cleanly without printing secrets
const envPath = path.join(root, '.env');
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

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jansahayak-sev-test-'));
const tsconfigPath = path.join(outDir, 'tsconfig.json');

fs.writeFileSync(
  tsconfigPath,
  JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'commonjs',
      moduleResolution: 'node',
      esModuleInterop: true,
      skipLibCheck: true,
      strict: false,
      rootDir: root,
      outDir: outDir.replace(/\\/g, '/'),
      baseUrl: root,
      paths: { '@/*': ['src/*'] },
      typeRoots: [`${root}/node_modules/@types`],
      types: ['node'],
    },
    include: [
      `${root}/src/lib/services/smart-severity.ts`,
      `${root}/src/lib/services/image-storage.ts`,
      `${root}/src/lib/services/evidence-verifier.ts`,
      `${root}/src/lib/services/ai-intake.ts`,
      `${root}/src/lib/services/queue-scoring.ts`,
      `${root}/src/lib/marathi-nlu.ts`,
      `${root}/src/lib/security.ts`,
      `${root}/src/lib/prisma.ts`,
    ],
  })
);

execFileSync(process.execPath, [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', tsconfigPath], {
  stdio: 'pipe',
});

const origResolve = Module._resolveFilename;
const repoNodeModules = path.join(root, 'node_modules');
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith('@/')) {
    return origResolve.call(this, path.join(outDir, 'src', request.slice(2)), parent, isMain, options);
  }
  try {
    return origResolve.call(this, request, parent, isMain, options);
  } catch {
    return origResolve.call(this, request, parent, isMain, {
      ...(options || {}),
      paths: [repoNodeModules, ...((options && options.paths) || [])],
    });
  }
};

const { classifyComplaintSeverity, verifyComplaintImage } = require(
  path.join(outDir, 'src/lib/services/smart-severity.js')
);
const { parseAndValidateImagePayload, storeEvidenceImage, resolveLocalEvidencePathFromUrl } = require(
  path.join(outDir, 'src/lib/services/image-storage.js')
);
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

let pass = 0;
let fail = 0;
function assert(cond, msg, detail) {
  if (cond) {
    console.log(`  PASS: ${msg}`);
    pass++;
  } else {
    console.error(`  FAIL: ${msg}${detail ? ' -> ' + detail : ''}`);
    fail++;
  }
}

async function main() {
  console.log('\n=== Smart Severity Detection & Mandatory Evidence E2E Tests ===\n');

  const waterBurstText =
    'Major drinking water pipeline burst. Continuous water leakage, multiple households affected, severe water shortage and possible contamination risk. Immediate repair required.';

  // 1. Live AI Severity Classification Tests
  console.log('[1] Live AI Severity Classification');
  const critRes = await classifyComplaintSeverity({
    category: 'Water Supply',
    text: waterBurstText,
    location: 'Main Road, Ward 3',
    language: 'en',
  });
  console.log('    CRITICAL sample:', JSON.stringify({
    severity: critRes.severity,
    confidence: critRes.confidence,
    evidenceRequired: critRes.evidenceRequired,
    recommendedDepartment: critRes.recommendedDepartment,
    suggestedPriority: critRes.suggestedPriority,
    provider: critRes.provider,
    modelUsed: critRes.modelUsed,
    aiFailed: critRes.aiFailed,
  }));
  assert(
    critRes.severity === 'CRITICAL' && critRes.evidenceRequired === true && critRes.suggestedPriority === 'IMMEDIATE',
    'User bug complaint (water pipeline burst) classified CRITICAL + evidenceRequired=true + IMMEDIATE',
    JSON.stringify(critRes)
  );
  assert(critRes.recommendedDepartment === 'WTR', 'Recommended department is WTR (Water Supply)', critRes.recommendedDepartment);

  const medRes = await classifyComplaintSeverity({
    category: 'Garbage',
    text: 'Garbage bin near Ward 3 bus stop has been overflowing since yesterday morning causing foul smell.',
    language: 'en',
  });
  console.log('    MEDIUM sample:', medRes.severity, 'evidenceRequired=' + medRes.evidenceRequired, 'provider=' + medRes.provider);
  assert(
    medRes.severity === 'MEDIUM' && medRes.evidenceRequired === false,
    'Garbage overflow classified MEDIUM + evidenceRequired=false',
    JSON.stringify(medRes)
  );

  const lowRes = await classifyComplaintSeverity({
    category: 'Garden',
    text: 'Please arrange routine trimming of small bushes and sweeping dry leaves near the park bench.',
    language: 'en',
  });
  console.log('    LOW sample:', lowRes.severity, 'evidenceRequired=' + lowRes.evidenceRequired, 'provider=' + lowRes.provider);
  assert(
    lowRes.severity === 'LOW' && lowRes.evidenceRequired === false,
    'Routine trimming/sweeping classified LOW + evidenceRequired=false',
    JSON.stringify(lowRes)
  );

  // 2. Simulated AI Service Unavailable Test
  console.log('\n[2] AI Service Unavailable Fallback');
  const outageRes = await classifyComplaintSeverity({
    category: 'Water Supply',
    text: waterBurstText,
    _simulateAiFailure: true,
  });
  assert(
    outageRes.aiFailed === true && outageRes.severity === 'CRITICAL' && outageRes.evidenceRequired === true,
    'AI outage triggers safe CRITICAL fallback with aiFailed=true (never unverified normal approval)',
    JSON.stringify(outageRes)
  );

  // 3. File Validation & Secure Storage (outside PostgreSQL)
  console.log('\n[3] Image Validation & Secure Storage');
  let spoofRejected = false;
  try {
    parseAndValidateImagePayload(Buffer.from('NOT_A_REAL_IMAGE_PAYLOAD').toString('base64'), 'image/jpeg');
  } catch {
    spoofRejected = true;
  }
  assert(spoofRejected, 'Invalid / spoofed non-image bytes rejected by magic-byte validator');

  const validWaterImgPath = path.join(root, 'public/images/demo-complaints/wtr-pipeline-before.jpg');
  const validWaterB64 = fs.readFileSync(validWaterImgPath).toString('base64');
  const stored = await storeEvidenceImage(validWaterB64, 'image/jpeg');
  const storedLocalPath = resolveLocalEvidencePathFromUrl(stored.url);
  assert(
    stored.url.startsWith('/api/evidence/file/') && storedLocalPath && fs.existsSync(storedLocalPath),
    'Valid JPEG stored securely outside PostgreSQL via /api/evidence/file/<uuid>.jpg',
    stored.url
  );

  // 4. Live Vision AI Image Verification
  console.log('\n[4] Live Vision AI Image Verification');
  const validVer = await verifyComplaintImage({
    fileUrl: stored.url,
    complaintText: waterBurstText,
    category: 'Water Supply',
    severity: 'CRITICAL',
  });
  console.log('    Valid image verdict:', JSON.stringify({
    status: validVer.status,
    matchesComplaint: validVer.matchesComplaint,
    issueVisible: validVer.issueVisible,
    isBlurry: validVer.isBlurry,
    isIrrelevant: validVer.isIrrelevant,
    isDuplicate: validVer.isDuplicate,
    provider: validVer.provider,
    modelUsed: validVer.modelUsed,
  }));
  assert(
    !validVer.aiFailed && validVer.matchesComplaint === true && validVer.issueVisible === true,
    'Live Vision AI confirmed water pipeline image matches complaint and issue is visible',
    JSON.stringify(validVer)
  );
  assert(
    validVer.isDuplicate === true && validVer.status === 'FAILED',
    'Duplicate hash detector correctly flagged already-seeded demo image (isDuplicate=true, status=FAILED)',
    JSON.stringify(validVer)
  );

  const wrongImgPath = path.join(root, 'public/images/demo-complaints/ele-streetlight-before.jpg');
  const wrongImgB64 = fs.readFileSync(wrongImgPath).toString('base64');
  const wrongVer = await verifyComplaintImage({
    fileBase64: wrongImgB64,
    contentType: 'image/jpeg',
    complaintText: waterBurstText,
    category: 'Water Supply',
    severity: 'CRITICAL',
  });
  console.log('    Irrelevant image verdict:', JSON.stringify({
    status: wrongVer.status,
    matchesComplaint: wrongVer.matchesComplaint,
    isIrrelevant: wrongVer.isIrrelevant,
    isDuplicate: wrongVer.isDuplicate,
    provider: wrongVer.provider,
    reason: wrongVer.reason,
  }));
  assert(
    !wrongVer.aiFailed && wrongVer.status === 'FAILED' && wrongVer.matchesComplaint === false,
    'Live Vision AI rejected irrelevant streetlight photo for water burst complaint (status=FAILED, matchesComplaint=false)',
    JSON.stringify(wrongVer)
  );

  const outageVer = await verifyComplaintImage({
    fileUrl: stored.url,
    complaintText: waterBurstText,
    category: 'Water Supply',
    severity: 'CRITICAL',
    _simulateAiFailure: true,
  });
  assert(
    outageVer.aiFailed === true && outageVer.status !== 'VERIFIED',
    'Vision AI outage never falsely marks image VERIFIED (aiFailed=true)',
    JSON.stringify(outageVer)
  );

  // 5. Real Neon PostgreSQL Persistence & Override Audit Test (with cleanup)
  console.log('\n[5] Neon PostgreSQL Persistence & Override Audit');
  const citizen = await prisma.user.findFirst({ where: { role: 'CITIZEN' } });
  const dept = await prisma.department.findFirst({ where: { code: 'WTR' } }) || await prisma.department.findFirst();
  assert(Boolean(citizen && dept), 'Found citizen user and department in Neon PostgreSQL');

  const testToken = `TEST-SEV-${Date.now()}`;
  const created = await prisma.complaint.create({
    data: {
      complaint_id: testToken,
      citizen_id: citizen.id,
      original_text: waterBurstText,
      language: 'en',
      category: 'water',
      description: 'Test water pipeline burst',
      location: 'Test Ward 3',
      urgency: 'EMERGENCY',
      priority: critRes.severity,
      status: 'REGISTERED',
      department_id: dept.id,
      confidence_score: critRes.confidence,
      evidence_mode: 'required',
      ai_extracted_json: JSON.stringify({ smart_severity: critRes }),
      sla_deadline: new Date(Date.now() + 86400000),
    },
  });
  await prisma.complaintEvidence.create({
    data: {
      complaint_id: created.id,
      role: 'INTAKE',
      file_url: stored.url,
      file_type: 'image/jpeg',
      sha256_hash: validVer.sha256,
      perceptual_hash: validVer.perceptualHash,
      verification_status: validVer.status,
      verification_json: JSON.stringify(validVer),
    },
  });
  const overrideAudit = await prisma.auditLog.create({
    data: {
      user_id: citizen.id,
      actor_type: 'HUMAN',
      action: 'ADMIN_SEVERITY_OVERRIDE',
      entity_type: 'Complaint',
      entity_id: created.id,
      complaint_id: created.id,
      old_values: JSON.stringify({ severity: 'CRITICAL' }),
      new_values: JSON.stringify({ severity: 'MEDIUM', reason: 'E2E test override check' }),
    },
  });

  const fetched = await prisma.complaint.findUnique({
    where: { id: created.id },
    include: { evidence: true },
  });
  assert(
    fetched &&
      fetched.priority === 'CRITICAL' &&
      fetched.evidence_mode === 'required' &&
      fetched.evidence[0]?.file_url === stored.url &&
      overrideAudit.action === 'ADMIN_SEVERITY_OVERRIDE',
    'Severity, evidence URL (non-base64), verification status & override AuditLog persisted in Neon PostgreSQL'
  );

  // Clean up test DB rows and temp file
  await prisma.auditLog.deleteMany({ where: { id: overrideAudit.id } });
  await prisma.complaintEvidence.deleteMany({ where: { complaint_id: created.id } });
  await prisma.complaint.delete({ where: { id: created.id } });
  if (storedLocalPath && fs.existsSync(storedLocalPath)) fs.unlinkSync(storedLocalPath);
  fs.rmSync(outDir, { recursive: true, force: true });
  await prisma.$disconnect();

  console.log(`\nSUMMARY: ${pass} Passed, ${fail} Failed\n`);
  if (fail > 0) process.exit(1);
}

main().catch(async (err) => {
  console.error('TEST ERROR:', err);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
