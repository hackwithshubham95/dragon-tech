// T5 Verification Suite: Data-Driven Policy, Unseen Master Categories, /admin/ai Settings Wiring & Validated Import
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, createIsolatedTestDb, compileLibToTemp, httpRequest } = require('./test-db-helper');

const dbCtx = createIsolatedTestDb('jansahayak-t5-db-');
const GOV_STORE_PATH = path.join(ROOT_DIR, 'data', 'gov-store.json');
const ORIGINAL_GOV_STORE = fs.existsSync(GOV_STORE_PATH) ? fs.readFileSync(GOV_STORE_PATH, 'utf8') : null;

async function run() {
  console.log('📜 Starting T5 Data-Driven Policy Verification Suite (Isolated Temp DB)...\n');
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
    // 1. Source hygiene: fixed sensitiveOrder removed
    const policySrc = fs.readFileSync(path.join(ROOT_DIR, 'src/lib/services/policy-service.ts'), 'utf8');
    assert(!policySrc.includes('sensitiveOrder'), 'Fixed sensitiveOrder array removed from policy-service.ts');

    libCtx = compileLibToTemp('jansahayak-t5-lib-');
    const outDir = libCtx.outDir;
    const { prisma: libPrisma } = require(path.join(outDir, 'src/lib/prisma.js'));
    const { PolicyService, readRuntimeGovernanceConfig } = require(path.join(outDir, 'src/lib/services/policy-service.js'));
    const { validateAndImportDataset } = require(path.join(outDir, 'src/lib/services/dataset-importer.js'));

    // 2. Runtime /admin/ai settings wiring check (gov-store.json + env fallback)
    const runtimeCfgDefault = readRuntimeGovernanceConfig();
    assert(
      runtimeCfgDefault.confidenceThreshold === 0.85 &&
        runtimeCfgDefault.confidenceThresholdSource === 'ADMIN_AI_SETTINGS' &&
        runtimeCfgDefault.blockingKeywords.some((k) => k.keyword === 'bribe'),
      `Policy reads /admin/ai runtime threshold (${runtimeCfgDefault.confidenceThreshold}) and keywords from gov-store.json`
    );

    // Raise threshold via gov-store.json -> 0.90 intake drops below 0.95 -> HUMAN_REVIEW_REQUIRED
    const mutatedStore = JSON.parse(ORIGINAL_GOV_STORE);
    mutatedStore.ai_settings.confidence_threshold = 0.95;
    mutatedStore.keywords.push({
      id: 9999,
      keyword: 'radioactive_sludge',
      category: 'vigilance',
      blocks_auto_close: true,
    });
    fs.writeFileSync(GOV_STORE_PATH, JSON.stringify(mutatedStore, null, 2));

    const highThreshRes = await PolicyService.evaluateFromMaster(
      {
        category: 'Roads and Infrastructure',
        subcategory: 'Potholes / damaged roads',
        description: 'Pothole near station chowk',
        location_text: 'Ward 1',
        urgency: 'MEDIUM',
        affected_population: '100 citizens',
        missing_details: [],
        language: 'en',
        sensitive: false,
        confidence: 0.90,
        suggested_department_code: 'PWD',
        provider_mode: 'MOCK_FALLBACK',
        is_mock: true,
        model_used: 'mock-deterministic-v1',
        ai_failed: false,
      },
      undefined,
      { bypassCache: true }
    );
    assert(
      highThreshRes.confidence_threshold_used === 0.95 &&
        highThreshRes.mandatory_human_review === true &&
        highThreshRes.suggested_initial_status === 'HUMAN_REVIEW_REQUIRED',
      '/admin/ai confidence_threshold (0.95) governs runtime human-review gate cleanly'
    );

    const kwRes = await PolicyService.evaluateFromMaster(
      {
        category: 'Sanitation and Waste',
        subcategory: 'Missed waste collection',
        description: 'Unmarked barrels with radioactive_sludge dumped behind market',
        location_text: 'Ward 1',
        urgency: 'HIGH',
        affected_population: '200 citizens',
        missing_details: [],
        language: 'en',
        sensitive: false,
        confidence: 0.98,
        suggested_department_code: 'SWM',
        provider_mode: 'MOCK_FALLBACK',
        is_mock: true,
        model_used: 'mock-deterministic-v1',
        ai_failed: false,
      },
      undefined,
      { bypassCache: true }
    );
    assert(
      kwRes.matched_runtime_keywords.includes('radioactive_sludge') &&
        kwRes.sensitive_case === true &&
        kwRes.auto_resolution_allowed === false &&
        kwRes.suggested_initial_status === 'HUMAN_REVIEW_REQUIRED',
      '/admin/ai runtime sensitive keyword blocks auto-resolution and triggers sensitive review'
    );

    // Restore original gov-store.json for rest of tests
    if (ORIGINAL_GOV_STORE !== null) fs.writeFileSync(GOV_STORE_PATH, ORIGINAL_GOV_STORE);

    // 3. Validated CSV Importer checks (bad headers, FK failure, dry-run default, overwrite guard, transactional apply)
    const badHeaderRes = await validateAndImportDataset({
      departmentsCsv: 'wrong_id,wrong_name\nD1,Water\n',
      apply: true,
      overwrite: true,
    });
    assert(!badHeaderRes.valid && badHeaderRes.errors.some((e) => e.includes('missing required header')), 'Importer rejects missing required headers');

    const badFkRes = await validateAndImportDataset({
      departmentsCsv: 'department_id,department_name\nDEPT_NEW_01,Municipal Solar Cell\n',
      categoriesCsv:
        'category_id,category,subcategory,responsible_department_id,responsible_department,sla_days,sensitive,identity_hiding,default_priority,auto_resolution_allowed\n' +
        'CAT_UNSEEN_1,Solar Lighting,Broken Solar Array,NONEXISTENT_DEPT,Ghost Dept,3,False,False,MEDIUM,True\n',
      apply: true,
      overwrite: true,
    });
    assert(!badFkRes.valid && badFkRes.errors.some((e) => e.includes('foreign key violation')), 'Importer rejects foreign-key mismatch without mutating DB');

    // Unseen differently-structured master (changed IDs, changed names, flipped flags)
    const unseenDeptsCsv = [
      'department_id,department_name,service_scope,is_real_contact',
      'DEPT_AQUA,Aquatic Protection Board,Clean canals & wetlands,False',
      'D005,Electricity Distribution Department,Solar & streetlights,False',
    ].join('\n');

    const unseenCatsCsv = [
      'category_id,category,subcategory,responsible_department_id,responsible_department,sla_days,sensitive,identity_hiding,default_priority,auto_resolution_allowed,policy_note',
      'CAT-X1,Aquatic Biohazard,Canal Effluent Leak,DEPT_AQUA,Aquatic Protection Board,2,True,True,CRITICAL,False,Follow biohazard SOP.',
      'CAT-X2,Solar Streetlights,Solar Lamp Bulb Fault,D005,Electricity Distribution Department,9,False,False,LOW,True,Routine lamp swap.',
    ].join('\n');

    // Dry run default (apply omitted / false)
    const dryRunRes = await validateAndImportDataset({
      departmentsCsv: unseenDeptsCsv,
      categoriesCsv: unseenCatsCsv,
    });
    assert(dryRunRes.valid === true && dryRunRes.dryRun === true && dryRunRes.applied === false, 'Importer defaults to dry-run without writing DB');
    const preCount = await libPrisma.grievanceCategoryMaster.count();
    assert(preCount === 30, `Dry-run preserved existing 30 categories (count=${preCount})`);

    // Overwrite blocked by default when tables populated
    const noOverwriteRes = await validateAndImportDataset({
      departmentsCsv: unseenDeptsCsv,
      categoriesCsv: unseenCatsCsv,
      apply: true,
      overwrite: false,
    });
    assert(!noOverwriteRes.valid && noOverwriteRes.errors.some((e) => e.includes('Overwrite blocked')), 'Overwrite blocked unless explicit overwrite=true flag passed');

    // Transactional apply + overwrite with unseen master
    const appliedRes = await validateAndImportDataset({
      departmentsCsv: unseenDeptsCsv,
      categoriesCsv: unseenCatsCsv,
      apply: true,
      overwrite: true,
    });
    assert(appliedRes.valid === true && appliedRes.applied === true && appliedRes.counts.categories === 2, 'Transactional import applied unseen 2-category master cleanly');
    PolicyService.invalidateCache();

    // Verify behaviour follows unseen master data strictly (unseen category name not in keyword hints)
    const evalBiohazard = await PolicyService.evaluateFromMaster(
      {
        category: 'Aquatic Biohazard',
        subcategory: 'Canal Effluent Leak',
        description: 'Unknown dark effluent leaking in canal zone',
        location_text: 'Ward 2',
        urgency: 'MEDIUM',
        affected_population: 'Ward',
        missing_details: [],
        language: 'en',
        sensitive: false, // Even though AI intake didn't flag sensitive, DB row sets sensitive=true & identity_hiding=true!
        confidence: 0.95,
        suggested_department_code: 'SWM',
        provider_mode: 'MOCK_FALLBACK',
        is_mock: true,
        model_used: 'mock-deterministic-v1',
        ai_failed: false,
      },
      undefined,
      { bypassCache: true }
    );
    assert(
      evalBiohazard.category_id === 'CAT-X1' &&
        evalBiohazard.sensitive_case === true &&
        evalBiohazard.identity_protection_required === true &&
        evalBiohazard.default_sla_hours === 48 &&
        evalBiohazard.auto_resolution_allowed === false &&
        evalBiohazard.suggested_initial_status === 'HUMAN_REVIEW_REQUIRED',
      'Unseen category CAT-X1 inherits sensitive=true, identity_hiding=true, SLA=48h strictly from master row'
    );

    const evalSolar = await PolicyService.evaluateFromMaster(
      {
        category: 'Solar Streetlights',
        subcategory: 'Solar Lamp Bulb Fault',
        description: 'Solar lamp bulb fault near park gate',
        location_text: 'Ward 3',
        urgency: 'LOW',
        affected_population: '20 citizens',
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
      undefined,
      { bypassCache: true }
    );
    assert(
      evalSolar.category_id === 'CAT-X2' &&
        evalSolar.sensitive_case === false &&
        evalSolar.identity_protection_required === false &&
        evalSolar.default_sla_hours === 216 &&
        evalSolar.department_code === 'ELE' &&
        evalSolar.auto_resolution_allowed === true &&
        evalSolar.suggested_initial_status === 'REGISTERED',
      'Unseen category CAT-X2 routes to ELE with SLA=216h (9d), non-sensitive & REGISTERED from master row'
    );

    // Flip flags in DB row CAT-X1 dynamically -> behaviour must change immediately!
    await libPrisma.grievanceCategoryMaster.update({
      where: { category_id: 'CAT-X1' },
      data: {
        sensitive: false,
        identity_hiding: false,
        auto_resolution_allowed: true,
        sla_days: 4,
        default_priority: 'LOW',
      },
    });
    const evalBioFlipped = await PolicyService.evaluateFromMaster(
      {
        category: 'Aquatic Biohazard',
        subcategory: 'Canal Effluent Leak',
        description: 'Canal effluent leak report',
        location_text: 'Ward 2',
        urgency: 'LOW',
        affected_population: '10 citizens',
        missing_details: [],
        language: 'en',
        sensitive: true, // Master overrides even if intake had true
        confidence: 0.96,
        suggested_department_code: 'WTR',
        provider_mode: 'MOCK_FALLBACK',
        is_mock: true,
        model_used: 'mock-deterministic-v1',
        ai_failed: false,
      },
      undefined,
      { bypassCache: true }
    );
    assert(
      evalBioFlipped.category_id === 'CAT-X1' &&
        evalBioFlipped.sensitive_case === false &&
        evalBioFlipped.identity_protection_required === false &&
        evalBioFlipped.auto_resolution_allowed === true &&
        evalBioFlipped.default_sla_hours === 96 &&
        evalBioFlipped.suggested_initial_status === 'REGISTERED',
      'Flipping CAT-X1 DB flags dynamically flips runtime policy behavior (96h SLA, non-sensitive, REGISTERED)'
    );

    // 4. Admin-only API /api/dataset/import RBAC check
    const adminPassword = 'JudgeT5ImportPass#2026';
    const sessionSecret = 't5_policy_strong_session_secret_value_123456';
    const port = 3093;
    serverChild = spawn(process.execPath, [path.join(ROOT_DIR, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(port)], {
      cwd: ROOT_DIR,
      stdio: 'pipe',
      env: {
        ...process.env,
        DATABASE_URL: dbCtx.dbUrl,
        DEMO_MODE: 'false',
        SESSION_SECRET: sessionSecret,
        JUDGE_EMAIL: 'judge.t5@jansahayak.gov.in',
        JUDGE_PASSWORD: adminPassword,
        JUDGE_ROLE: 'ADMIN',
        DISABLE_SLA_SCHEDULER: 'true',
      },
    });

    let ready = false;
    for (let i = 0; i < 45; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const ping = await httpRequest(`http://127.0.0.1:${port}/api/auth/me`);
        if (ping.statusCode === 200) {
          ready = true;
          break;
        }
      } catch {}
    }
    assert(ready, `Next.js test server ready on port ${port}`);

    if (ready) {
      const unauthImport = await httpRequest(`http://127.0.0.1:${port}/api/dataset/import`, { method: 'POST' }, { departmentsCsv: unseenDeptsCsv });
      assert(unauthImport.statusCode === 401, `Unauthenticated POST /api/dataset/import blocked with 401 (got ${unauthImport.statusCode})`);

      const adminLogin = await httpRequest(
        `http://127.0.0.1:${port}/api/auth/login`,
        { method: 'POST' },
        { email: 'judge.t5@jansahayak.gov.in', password: adminPassword }
      );
      const adminCookie = (adminLogin.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
      const adminDryRun = await httpRequest(
        `http://127.0.0.1:${port}/api/dataset/import`,
        { method: 'POST', headers: { Cookie: adminCookie } },
        { departmentsCsv: unseenDeptsCsv, categoriesCsv: unseenCatsCsv }
      );
      assert(
        adminDryRun.statusCode === 200 && adminDryRun.json?.dryRun === true && adminDryRun.json?.valid === true,
        'ADMIN POST /api/dataset/import executes validated dry-run successfully'
      );
    }

    await libPrisma.$disconnect();
    console.log('\n======================================================');
    console.log(`T5 DATA-DRIVEN POLICY TESTS: ${passed} Passed, ${failed} Failed`);
    console.log('======================================================\n');
    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('❌ T5 fatal error:', err);
    process.exitCode = 1;
  } finally {
    if (serverChild) serverChild.kill('SIGTERM');
    if (ORIGINAL_GOV_STORE !== null) {
      fs.writeFileSync(GOV_STORE_PATH, ORIGINAL_GOV_STORE);
    }
    if (libCtx) libCtx.cleanup();
    dbCtx.cleanup();
  }
}

run();
