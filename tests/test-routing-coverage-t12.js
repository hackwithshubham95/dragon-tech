// T12 Verification Suite: 100% Category Master Routing Coverage, Safe Human Queue & Zero Invented Officers
const path = require('path');
const { createIsolatedTestDb, compileLibToTemp } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t12-db-');
process.env.USE_MOCK_AI = 'true';
process.env.AI_PROVIDER_MODE = 'mock';

async function run() {
  console.log('🗺️ Starting T12 All-Category Routing Coverage Verification Suite...\n');
  let passed = 0;
  let failed = 0;
  let libCtx = null;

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
    libCtx = compileLibToTemp('jansahayak-t12-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { PolicyService } = require(path.join(outDir, 'src/lib/services/policy-service.js'));
    const { CaseOrchestrator } = require(path.join(outDir, 'src/lib/services/case-orchestrator.js'));
    const { resolveMasterDeptCodeStrict } = require(path.join(outDir, 'src/lib/services/fk-resolver.js'));

    const citizen = await libPrisma.user.findFirst({ where: { role: 'CITIZEN' } });
    const categories = await libPrisma.grievanceCategoryMaster.findMany({ orderBy: { category_id: 'asc' } });
    const departments = await libPrisma.department.findMany();
    const validDeptIds = new Set(departments.map((d) => d.id));
    const eleDept = departments.find((d) => d.code === 'ELE');
    const officersBefore = await libPrisma.officer.findMany({ select: { id: true, badge_no: true, department_id: true } });

    assert(categories.length >= 30, `Loaded ${categories.length} categories from GrievanceCategoryMaster`);
    assert(departments.length >= 5, `Loaded ${departments.length} valid Prisma municipal departments`);

    let routedCount = 0;
    let humanQueueCount = 0;
    let autoResolvedCount = 0;
    let uninventedEleConfirmed = false;

    for (const cat of categories) {
      const intake = {
        category: cat.category,
        subcategory: cat.subcategory,
        description: `T12 routing verification for ${cat.category_id}: ${cat.category} - ${cat.subcategory} at Ward 3`,
        location_text: 'Ward 3 Main Street',
        urgency: cat.default_priority === 'CRITICAL' ? 'EMERGENCY' : cat.default_priority || 'MEDIUM',
        affected_population: 'Ward residents',
        missing_details: [],
        language: 'en',
        sensitive: Boolean(cat.sensitive),
        confidence: 0.94,
        public_safety_flag: false,
        legal_or_enforcement_flag: false,
        suggested_department_code: 'SWM',
        provider_mode: 'MOCK_FALLBACK',
        is_mock: true,
        model_used: 'mock-deterministic-v1',
        ai_failed: false,
      };

      const policyEval = await PolicyService.evaluateFromMaster(intake, cat.category_id, { bypassCache: true });
      const res = await CaseOrchestrator.confirmAndRegister(
        {
          citizenId: citizen.id,
          confirmedCategory: cat.category,
          confirmedSubcategory: cat.subcategory,
          confirmedDescription: `T12 test case (${cat.category_id}): ${cat.subcategory}`,
          confirmedLocation: 'Ward 3 Main Street',
          confirmedUrgency: intake.urgency,
          confirmedDepartmentId: '', // force policy-master department lookup
          originalText: `T12 test case (${cat.category_id}): ${cat.subcategory}`,
          language: 'en',
          aiExtractedJson: {
            confidence: 0.94,
            provider_mode: 'MOCK_FALLBACK',
            is_mock: true,
            model_used: 'mock-deterministic-v1',
            ai_failed: false,
          },
        },
        { actorId: citizen.id, actorRole: 'CITIZEN' }
      );

      const okDept = res.success && res.complaint && validDeptIds.has(res.complaint.department_id);
      const isHumanQueue = res.complaint?.status === 'HUMAN_REVIEW_REQUIRED';
      const hasReason =
        Array.isArray(policyEval.mandatory_human_review_reasons) &&
        policyEval.mandatory_human_review_reasons.length > 0;

      if (!okDept || (!res.complaint.department_id && (!isHumanQueue || !hasReason))) {
        assert(false, `${cat.category_id} (${cat.subcategory}) failed safe routing/human-queue check`);
      }

      if (cat.sensitive || cat.identity_hiding) {
        if (!isHumanQueue) {
          assert(false, `${cat.category_id} is sensitive/identity-hiding but status=${res.complaint.status}`);
        }
      }

      if (eleDept && res.complaint.department_id === eleDept.id && !cat.sensitive) {
        const eleOfficers = officersBefore.filter((o) => o.department_id === eleDept.id);
        if (eleOfficers.length === 0) {
          uninventedEleConfirmed = res.complaint.assigned_officer_id === null;
          if (!uninventedEleConfirmed) {
            assert(false, `${cat.category_id} routed to ELE (0 officers) should not invent assigned_officer_id`);
          }
        }
      }

      if (res.complaint.assigned_officer_id) {
        const realOfficer = officersBefore.some((o) => o.id === res.complaint.assigned_officer_id);
        if (!realOfficer) {
          assert(false, `${cat.category_id} assigned to invented officer ${res.complaint.assigned_officer_id}`);
        }
      }

      if (res.complaint.status === 'HUMAN_REVIEW_REQUIRED') humanQueueCount++;
      else if (res.complaint.status === 'CITIZEN_NOTIFIED') autoResolvedCount++;
      else routedCount++;
    }

    assert(
      routedCount + humanQueueCount + autoResolvedCount === categories.length,
      `All ${categories.length} categories handled cleanly (${routedCount} dept-routed, ${humanQueueCount} human-review, ${autoResolvedCount} safe-auto)`
    );
    assert(uninventedEleConfirmed, 'Category routed to dept with 0 seeded officers (ELE) left assigned_officer_id=null (no officer invented)');

    const officersAfter = await libPrisma.officer.findMany({ select: { id: true } });
    assert(officersAfter.length === officersBefore.length, `No synthetic officers created during full coverage sweep (${officersAfter.length} === ${officersBefore.length})`);

    // Negative / Missing Department Mapping Test
    console.log('\n📋 Missing Department Mapping Safeguard Test');
    await libPrisma.departmentDirectory.upsert({
      where: { department_id: 'D999' },
      update: {},
      create: {
        department_id: 'D999',
        department_name: 'Unmapped Interstellar Bureau',
        service_scope: 'Test unmapped department safeguard',
      },
    });
    await libPrisma.grievanceCategoryMaster.upsert({
      where: { category_id: 'C999' },
      update: {},
      create: {
        category_id: 'C999',
        category: 'Unmapped Specialty Bureau',
        subcategory: 'Alien Permit Inquiry',
        responsible_department_id: 'D999',
        responsible_department: 'Unmapped Interstellar Bureau',
        sla_days: 5,
        sensitive: false,
        identity_hiding: false,
        default_priority: 'MEDIUM',
        auto_resolution_allowed: true,
        policy_note: 'Test missing department mapping',
      },
    });
    PolicyService.invalidateCache();

    assert(resolveMasterDeptCodeStrict('D999', 'Unmapped Interstellar Bureau', 'C999') === null, 'resolveMasterDeptCodeStrict returns null for unmapped D999');

    const unmappedPolicy = await PolicyService.evaluateFromMaster(
      {
        category: 'Unmapped Specialty Bureau',
        subcategory: 'Alien Permit Inquiry',
        description: 'Routing test for unmapped department D999',
        location_text: 'Ward 1',
        urgency: 'MEDIUM',
        affected_population: 'Citizen',
        missing_details: [],
        language: 'en',
        sensitive: false,
        confidence: 0.96,
        suggested_department_code: 'SWM',
        provider_mode: 'MOCK_FALLBACK',
        is_mock: true,
        model_used: 'mock-deterministic-v1',
        ai_failed: false,
      },
      'C999',
      { bypassCache: true }
    );
    assert(unmappedPolicy.unmapped_department === true, 'Missing dept mapping sets unmapped_department=true');
    assert(unmappedPolicy.mandatory_human_review === true, 'Missing dept mapping forces mandatory_human_review=true');
    assert(
      unmappedPolicy.applicable_rules.includes('RULE-UNMAPPED-DEPT-01: Missing department mapping routed to Human Review Queue.'),
      'Missing dept mapping logs RULE-UNMAPPED-DEPT-01'
    );

    const unmappedRes = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: 'Unmapped Specialty Bureau',
        confirmedSubcategory: 'Alien Permit Inquiry',
        confirmedDescription: 'Alien Permit Inquiry unmapped dept routing check',
        confirmedLocation: 'Ward 1',
        confirmedUrgency: 'MEDIUM',
        confirmedDepartmentId: '',
        originalText: 'Alien Permit Inquiry unmapped dept routing check',
        language: 'en',
        aiExtractedJson: { confidence: 0.96, provider_mode: 'MOCK_FALLBACK', is_mock: true, model_used: 'mock-deterministic-v1', ai_failed: false },
      },
      { actorId: citizen.id, actorRole: 'CITIZEN' }
    );
    assert(
      unmappedRes.success && unmappedRes.complaint.status === 'HUMAN_REVIEW_REQUIRED' && unmappedRes.complaint.assigned_officer_id === null,
      `Unmapped D999 category routed safely to HUMAN_REVIEW_REQUIRED with no invented officer (status=${unmappedRes.complaint?.status})`
    );

    const unmappedAudit = await libPrisma.auditLog.findFirst({
      where: { complaint_id: unmappedRes.complaint.id, actor_type: 'AI_SYSTEM', action: 'AI_POLICY_EVALUATE' },
    });
    assert(
      Boolean(unmappedAudit) && String(unmappedAudit.reasoning || '').includes('RULE-UNMAPPED-DEPT-01'),
      'Unmapped department human-queue escalation logged in AI_SYSTEM AuditLog'
    );

    console.log(`\n📊 T12 Results: ${passed} Passed, ${failed} Failed`);
    process.exitCode = failed > 0 ? 1 : 0;
  } catch (err) {
    console.error('❌ T12 Suite Exception:', err);
    process.exitCode = 1;
  } finally {
    if (libCtx) libCtx.cleanup();
    dbCtx.cleanup();
  }
}

run();
