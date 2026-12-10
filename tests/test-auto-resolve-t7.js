// T7 Verification Suite: Safe Auto-Resolve, Condition Verdicts & AI_SYSTEM Transition Gate
const path = require('path');
const { createIsolatedTestDb, compileLibToTemp } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t7-db-');
process.env.USE_MOCK_AI = 'true';
process.env.AI_PROVIDER_MODE = 'mock';
process.env.GEMINI_API_KEY = '';

async function run() {
  console.log('🔄 Starting T7 Safe Auto-Resolve Verification Suite (Isolated Temp DB)...\n');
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
    libCtx = compileLibToTemp('jansahayak-t7-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { validateStateTransition } = require(path.join(outDir, 'src/lib/state-machine.js'));
    const { evaluateSafeAutoResolve } = require(path.join(outDir, 'src/lib/services/auto-resolve.js'));
    const { CaseOrchestrator } = require(path.join(outDir, 'src/lib/services/case-orchestrator.js'));

    const citizen = await libPrisma.user.findFirst({ where: { role: 'CITIZEN' } });
    assert(Boolean(citizen), 'Seeded citizen exists in isolated DB');

    // Find a routine non-field auto-resolvable category (prefer C013 or C022 or C025)
    const routineMaster =
      (await libPrisma.grievanceCategoryMaster.findFirst({
        where: { category_id: 'C013' },
      })) ||
      (await libPrisma.grievanceCategoryMaster.findFirst({
        where: {
          sensitive: false,
          identity_hiding: false,
          auto_resolution_allowed: true,
        },
      }));
    assert(Boolean(routineMaster), `Found routine master category: ${routineMaster && routineMaster.category_id}`);

    const sensitiveMaster = await libPrisma.grievanceCategoryMaster.findFirst({
      where: { sensitive: true },
    });
    assert(Boolean(sensitiveMaster), `Found sensitive master category: ${sensitiveMaster && sensitiveMaster.category_id}`);

    const fieldMaster =
      (await libPrisma.grievanceCategoryMaster.findFirst({
        where: { category_id: 'C007' },
      })) ||
      (await libPrisma.grievanceCategoryMaster.findFirst({
        where: { auto_resolution_allowed: false, sensitive: false },
      }));
    assert(Boolean(fieldMaster), `Found field/non-auto category: ${fieldMaster && fieldMaster.category_id}`);

    const fallbackDept = await libPrisma.department.findFirst();
    const routineDept =
      (await libPrisma.department.findFirst({ where: { id: routineMaster.responsible_department_id } })) ||
      (await libPrisma.department.findFirst({ where: { code: routineMaster.responsible_department_id } })) ||
      fallbackDept;
    const sensitiveDept =
      (await libPrisma.department.findFirst({ where: { id: sensitiveMaster.responsible_department_id } })) ||
      fallbackDept;

    // -------------------------------------------------------------------------
    // PART 1: Pure Policy Evaluation (evaluateSafeAutoResolve)
    // -------------------------------------------------------------------------
    console.log('\n📋 Part 1: evaluateSafeAutoResolve All-Condition Matrix');

    const baseRoutineIntake = {
      category: routineMaster.category,
      subcategory: routineMaster.subcategory,
      description: 'Delayed birth certificate copy request beyond portal SLA',
      location_text: 'Ward 4 Civic E-Center',
      urgency: 'MEDIUM',
      affected_population: 'Citizen',
      missing_details: [],
      language: 'en',
      sensitive: false,
      confidence: 0.94,
      public_safety_flag: false,
      legal_or_enforcement_flag: false,
      suggested_department_code: routineDept ? routineDept.code : 'GEN',
      provider_mode: 'MOCK_EXPLICIT',
      is_mock: true,
      model_used: 'mock-deterministic-v1',
      ai_failed: false,
      model_invalid: false,
    };

    const baseRoutinePolicy = {
      category_id: routineMaster.category_id,
      matched_category: routineMaster.category,
      matched_subcategory: routineMaster.subcategory,
      match_method: 'MASTER_CATEGORY',
      match_confidence: 0.95,
      department_id: routineDept.id,
      department_code: routineDept.code,
      department_name: routineDept.name,
      default_assignee: routineMaster.default_assignee || null,
      sla_hours: (routineMaster.sla_days || 3) * 24,
      sensitive_case: false,
      identity_protection_required: false,
      priority: 'MEDIUM',
      auto_resolution_allowed: true,
      mandatory_human_review: false,
      mandatory_human_review_reasons: [],
      requires_senior_approval: false,
      recommended_initial_status: 'REGISTERED',
      policy_reasons: ['Routine category allows safe auto-resolve'],
      policy_rule_ids: ['DATA_POLICY_MASTER'],
      primary_rule_id: 'DATA_POLICY_MASTER',
      confidence_threshold_used: 0.85,
      confidence_threshold_source: 'test',
      sensitive_keywords_matched: [],
    };

    const vApproved = evaluateSafeAutoResolve({
      intake: baseRoutineIntake,
      policy: baseRoutinePolicy,
      complaintText: 'My birth certificate application #9921 has been delayed beyond normal portal turnaround time.',
      estimatedCost: 0,
      requiresFieldWork: false,
      requiresContractor: false,
      requiresApproval: false,
      precedents: [],
      masterPolicyNote: 'Standard portal SLA notice and e-certificate download link.',
      language: 'en',
    });

    assert(vApproved.ruleId === 'AUTO_RESOLVE_V1', `Verdict ruleId is AUTO_RESOLVE_V1 (got ${vApproved.ruleId})`);
    assert(vApproved.approved === true, 'Routine non-field high-confidence case approves auto-resolve');
    assert(vApproved.targetStatus === 'CITIZEN_NOTIFIED', `Approved targetStatus is CITIZEN_NOTIFIED (got ${vApproved.targetStatus})`);
    assert(Array.isArray(vApproved.conditions) && vApproved.conditions.length === 7, `Verdict records all 7 condition checks (got ${vApproved.conditions && vApproved.conditions.length})`);
    assert(vApproved.conditions.every((c) => c.passed === true), 'All 7 conditions passed for routine case');
    assert(typeof vApproved.resolutionText === 'string' && vApproved.resolutionText.includes('AI-generated, not verified'), 'Resolution text includes "AI-generated, not verified" label');

    // Sensitive case must NEVER approve even if intake looks clean
    const vSensitive = evaluateSafeAutoResolve({
      intake: { ...baseRoutineIntake, category: sensitiveMaster.category, sensitive: true },
      policy: {
        ...baseRoutinePolicy,
        category_id: sensitiveMaster.category_id,
        sensitive_case: true,
        auto_resolution_allowed: false,
      },
      complaintText: 'Confidential harassment report needing urgent protection.',
      estimatedCost: 0,
      requiresFieldWork: false,
      requiresContractor: false,
      requiresApproval: false,
      language: 'en',
    });
    assert(vSensitive.approved === false, 'Sensitive case NEVER approves auto-resolve');
    assert(vSensitive.targetStatus === null, 'Rejected sensitive verdict targetStatus is null');

    // Identity-hiding case must NEVER approve
    const vIdentityHiding = evaluateSafeAutoResolve({
      intake: baseRoutineIntake,
      policy: { ...baseRoutinePolicy, identity_protection_required: true },
      complaintText: 'Anonymous whistleblower report about record tampering.',
      estimatedCost: 0,
      requiresFieldWork: false,
      language: 'en',
    });
    assert(vIdentityHiding.approved === false, 'Identity-hiding case NEVER approves auto-resolve');

    // Low confidence (0.60) must NEVER approve
    const vLowConf = evaluateSafeAutoResolve({
      intake: { ...baseRoutineIntake, confidence: 0.60 },
      policy: baseRoutinePolicy,
      complaintText: 'Birth certificate status unclear.',
      estimatedCost: 0,
      requiresFieldWork: false,
      language: 'en',
    });
    assert(vLowConf.approved === false, 'Low confidence (0.60) NEVER approves auto-resolve');

    // AI failed must NEVER approve
    const vAiFailed = evaluateSafeAutoResolve({
      intake: { ...baseRoutineIntake, ai_failed: true },
      policy: baseRoutinePolicy,
      complaintText: 'Birth certificate delay.',
      estimatedCost: 0,
      requiresFieldWork: false,
      language: 'en',
    });
    assert(vAiFailed.approved === false, 'AI failure case NEVER approves auto-resolve');

    // Costed (₹5000) must NEVER approve
    const vCosted = evaluateSafeAutoResolve({
      intake: baseRoutineIntake,
      policy: baseRoutinePolicy,
      complaintText: 'Certificate fee refund and repair cost estimate Rs 5000.',
      estimatedCost: 5000,
      requiresFieldWork: false,
      language: 'en',
    });
    assert(vCosted.approved === false, 'Costed case (estimatedCost: 5000) NEVER approves auto-resolve');

    // Field work / physical category must NEVER approve
    const vField = evaluateSafeAutoResolve({
      intake: { ...baseRoutineIntake, category: fieldMaster.category },
      policy: { ...baseRoutinePolicy, category_id: fieldMaster.category_id },
      complaintText: 'Broken water pipe on main street needs excavation crew.',
      estimatedCost: 0,
      requiresFieldWork: true,
      language: 'en',
    });
    assert(vField.approved === false, 'Field work case NEVER approves auto-resolve');

    // Not permitted by master must NEVER approve
    const vDisallowed = evaluateSafeAutoResolve({
      intake: baseRoutineIntake,
      policy: { ...baseRoutinePolicy, auto_resolution_allowed: false },
      complaintText: 'Routine enquiry where master disables auto resolution.',
      estimatedCost: 0,
      requiresFieldWork: false,
      language: 'en',
    });
    assert(vDisallowed.approved === false, 'Non-permitted category (!auto_resolution_allowed) NEVER approves auto-resolve');

    // -------------------------------------------------------------------------
    // PART 2: State Machine AI_SYSTEM Transition Proof & CLOSED Block
    // -------------------------------------------------------------------------
    console.log('\n📋 Part 2: State Machine Proof Gate & AI_SYSTEM CLOSED Guard');

    const trNonAi = validateStateTransition('REGISTERED', 'CITIZEN_NOTIFIED', {
      actorRole: 'OFFICER',
      autoResolveProof: vApproved,
    });
    assert(trNonAi.isValid === false, 'OFFICER cannot transition REGISTERED -> CITIZEN_NOTIFIED via auto-resolve path');

    const trNoProof = validateStateTransition('REGISTERED', 'CITIZEN_NOTIFIED', {
      actorRole: 'AI_SYSTEM',
    });
    assert(trNoProof.isValid === false, 'AI_SYSTEM cannot transition REGISTERED -> CITIZEN_NOTIFIED without proof');

    const trRejectedProof = validateStateTransition('REGISTERED', 'CITIZEN_NOTIFIED', {
      actorRole: 'AI_SYSTEM',
      autoResolveProof: vSensitive,
    });
    assert(trRejectedProof.isValid === false, 'AI_SYSTEM cannot transition REGISTERED -> CITIZEN_NOTIFIED with REJECTED proof');

    const trAiClosed = validateStateTransition('CITIZEN_NOTIFIED', 'CLOSED', {
      actorRole: 'AI_SYSTEM',
      autoResolveProof: vApproved,
    });
    assert(trAiClosed.isValid === false, 'AI_SYSTEM can NEVER transition any case to CLOSED');

    const trAiApproved = validateStateTransition('REGISTERED', 'CITIZEN_NOTIFIED', {
      actorRole: 'AI_SYSTEM',
      autoResolveProof: vApproved,
    });
    assert(trAiApproved.isValid === true, 'AI_SYSTEM can transition REGISTERED -> CITIZEN_NOTIFIED with valid approved proof');

    // -------------------------------------------------------------------------
    // PART 3: End-to-End CaseOrchestrator.confirmAndRegister on Isolated Temp DB
    // -------------------------------------------------------------------------
    console.log('\n📋 Part 3: CaseOrchestrator End-to-End Auto-Resolve & Blocked Cases');

    const ctx = {
      actorId: citizen.id,
      actorRole: 'CITIZEN',
    };

    const rConfirmRoutine = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: routineMaster.category,
        confirmedSubcategory: routineMaster.subcategory,
        confirmedDescription: 'My delayed birth certificate request ID BC-2026-881 is pending portal download.',
        confirmedLocation: 'Ward 4 Civic E-Center',
        confirmedUrgency: 'MEDIUM',
        confirmedDepartmentId: routineDept.id,
        originalText: 'My delayed birth certificate request ID BC-2026-881 is still pending portal dispatch.',
        language: 'en',
        estimatedCost: 0,
        requiresFieldWork: false,
        requiresContractor: false,
        requiresApproval: false,
        aiExtractedJson: {
          confidence: 0.95,
          provider_mode: 'MOCK_EXPLICIT',
          is_mock: true,
          model_used: 'mock-deterministic-v1',
          ai_failed: false,
          suggested_department_code: routineDept.code,
        },
      },
      ctx
    );

    assert(rConfirmRoutine.success === true && Boolean(rConfirmRoutine.complaint), 'Routine confirmAndRegister succeeded');

    const dbRoutine = await libPrisma.complaint.findUnique({
      where: { id: rConfirmRoutine.complaint.id },
      include: { resolution_reports: true },
    });
    assert(dbRoutine.status === 'CITIZEN_NOTIFIED', `Routine ${routineMaster.category_id} complaint moved to CITIZEN_NOTIFIED (got ${dbRoutine.status})`);
    assert(dbRoutine.status !== 'CLOSED', 'Auto-resolved complaint is NEVER set directly to CLOSED');
    assert(Boolean(dbRoutine.auto_resolve_verdict_json), 'auto_resolve_verdict_json persisted on complaint');
    assert(Array.isArray(dbRoutine.resolution_reports) && dbRoutine.resolution_reports.length >= 1, 'ResolutionReport created for auto-resolved complaint');
    assert(
      dbRoutine.resolution_reports[0].is_verified === false &&
        String(dbRoutine.resolution_reports[0].actions_taken || '').includes('AI-generated, not verified'),
      'ResolutionReport marks is_verified=false and carries AI-generated unverified label'
    );

    const routineAudit = await libPrisma.auditLog.findFirst({
      where: {
        complaint_id: dbRoutine.id,
        actor_type: 'AI_SYSTEM',
        action: { contains: 'AUTO_RESOLVE' },
      },
      orderBy: { created_at: 'desc' },
    });
    assert(Boolean(routineAudit), 'AI_SYSTEM audit log written for routine AUTO_RESOLVE_V1');
    assert(
      String(routineAudit.reasoning || '').includes('APPROVED') && String(routineAudit.reasoning || '').includes('AUTO_RESOLVE_V1'),
      'Routine audit log records APPROVED & AUTO_RESOLVE_V1'
    );

    // Sensitive complaint via orchestrator
    const rConfirmSensitive = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: sensitiveMaster.category,
        confirmedSubcategory: sensitiveMaster.subcategory,
        confirmedDescription: 'Confidential workplace harassment complaint by sanitation staff in Ward 2 office.',
        confirmedLocation: 'Ward 2 Office',
        confirmedUrgency: 'HIGH',
        confirmedDepartmentId: sensitiveDept.id,
        originalText: 'Confidential workplace harassment complaint by sanitation staff in Ward 2 office.',
        language: 'en',
        aiExtractedJson: {
          sensitive: true,
          confidence: 0.98,
          provider_mode: 'MOCK_EXPLICIT',
          is_mock: true,
          model_used: 'mock-deterministic-v1',
          ai_failed: false,
          suggested_department_code: sensitiveDept.code,
        },
      },
      ctx
    );

    const dbSensitive = await libPrisma.complaint.findUnique({
      where: { id: rConfirmSensitive.complaint.id },
      include: { resolution_reports: true },
    });
    assert(
      dbSensitive.status !== 'CITIZEN_NOTIFIED' && dbSensitive.status !== 'CLOSED',
      `Sensitive case NEVER auto-resolves or closes (status=${dbSensitive.status})`
    );
    assert(dbSensitive.resolution_reports.length === 0, 'Sensitive case has zero AI auto-resolution reports');

    const sensitiveAudit = await libPrisma.auditLog.findFirst({
      where: {
        complaint_id: dbSensitive.id,
        actor_type: 'AI_SYSTEM',
        action: { contains: 'AUTO_RESOLVE' },
      },
      orderBy: { created_at: 'desc' },
    });
    assert(
      Boolean(sensitiveAudit) && String(sensitiveAudit.reasoning || '').includes('REJECTED'),
      'Sensitive case records REJECTED condition verdict in AI_SYSTEM audit log'
    );

    // Low-confidence complaint via orchestrator
    const rConfirmLow = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: routineMaster.category,
        confirmedSubcategory: routineMaster.subcategory,
        confirmedDescription: 'Delayed birth certificate copy request unsure details.',
        confirmedLocation: 'Ward 5',
        confirmedUrgency: 'MEDIUM',
        confirmedDepartmentId: routineDept.id,
        originalText: 'Delayed birth certificate copy request unsure details.',
        language: 'en',
        estimatedCost: 0,
        requiresFieldWork: false,
        aiExtractedJson: {
          confidence: 0.55,
          provider_mode: 'MOCK_EXPLICIT',
          is_mock: true,
          model_used: 'mock-deterministic-v1',
          ai_failed: false,
          suggested_department_code: routineDept.code,
        },
      },
      ctx
    );
    const dbLow = await libPrisma.complaint.findUnique({ where: { id: rConfirmLow.complaint.id } });
    assert(dbLow.status !== 'CITIZEN_NOTIFIED' && dbLow.status !== 'CLOSED', `Low-confidence case NEVER auto-resolves (status=${dbLow.status})`);

    // Costed complaint via orchestrator
    const rConfirmCosted = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: routineMaster.category,
        confirmedSubcategory: routineMaster.subcategory,
        confirmedDescription: 'Need Rs 5000 reimbursement for damaged records on delayed certificate.',
        confirmedLocation: 'Ward 6',
        confirmedUrgency: 'MEDIUM',
        confirmedDepartmentId: routineDept.id,
        originalText: 'Need Rs 5000 reimbursement for damaged records on delayed certificate.',
        language: 'en',
        estimatedCost: 5000,
        requiresFieldWork: false,
        aiExtractedJson: {
          confidence: 0.95,
          provider_mode: 'MOCK_EXPLICIT',
          is_mock: true,
          model_used: 'mock-deterministic-v1',
          ai_failed: false,
          suggested_department_code: routineDept.code,
        },
      },
      ctx
    );
    const dbCosted = await libPrisma.complaint.findUnique({ where: { id: rConfirmCosted.complaint.id } });
    assert(dbCosted.status !== 'CITIZEN_NOTIFIED' && dbCosted.status !== 'CLOSED', `Costed case NEVER auto-resolves (status=${dbCosted.status})`);

    console.log(`\n📊 T7 Results: ${passed} Passed, ${failed} Failed`);
    process.exitCode = failed > 0 ? 1 : 0;
  } catch (err) {
    console.error('❌ T7 Suite Exception:', err);
    process.exitCode = 1;
  } finally {
    if (libCtx) libCtx.cleanup();
    dbCtx.cleanup();
  }
}

run();
