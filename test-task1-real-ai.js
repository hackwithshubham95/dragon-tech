// JanSahayak AI - Task 1 Verification Suite (Real AI, GEMINI_MODEL, Mock Fallback & Human Review Gate)
// Verifies ai-intake.ts, policy-service.ts, case-orchestrator.ts, Next.js APIs & UI routes.

const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { execFileSync, spawn } = require('child_process');
const http = require('http');
const { createIsolatedTestDb } = require('./tests/test-db-helper');
const isolatedDb = createIsolatedTestDb('jansahayak-t1real-');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

function compileLibToTemp() {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jansahayak-task1-'));
  const tsconfigPath = path.join(outDir, 'tsconfig.json');
  const rootDir = __dirname.replace(/\\/g, '/');
  const outDirPosix = outDir.replace(/\\/g, '/');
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
        rootDir: rootDir,
        outDir: outDirPosix,
        baseUrl: rootDir,
        paths: { '@/*': ['src/*'] },
      },
      include: [`${rootDir}/src/lib/**/*.ts`],
    })
  );

  execFileSync(
    process.execPath,
    [path.join(__dirname, 'node_modules/typescript/bin/tsc'), '-p', tsconfigPath],
    { stdio: 'pipe' }
  );

  const origResolve = Module._resolveFilename;
  const repoNodeModules = path.join(__dirname, 'node_modules');
  Module._resolveFilename = function (request, parent, isMain, options) {
    if (request.startsWith('@/')) {
      const mapped = path.join(outDir, 'src', request.slice(2));
      return origResolve.call(this, mapped, parent, isMain, options);
    }
    try {
      return origResolve.call(this, request, parent, isMain, options);
    } catch (e) {
      return origResolve.call(this, request, parent, isMain, {
        ...(options || {}),
        paths: [repoNodeModules, ...((options && options.paths) || [])],
      });
    }
  };

  return outDir;
}

function httpRequest(urlStr, options = {}, bodyObj = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : null;
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method: options.method || 'GET',
        headers: {
          ...(bodyStr ? { 'Content-Length': Buffer.byteLength(bodyStr) } : {}),
          ...(options.headers || {}),
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(data);
          } catch {}
          resolve({ statusCode: res.statusCode, headers: res.headers, body: data, json });
        });
      }
    );
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

async function runTask1Tests() {
  console.log('🚀 Starting JanSahayak AI Task 1 (Real AI & Safe Fallback) Verification...\n');
  let passed = 0;
  let failed = 0;
  let tempCompileDir = null;
  let serverChild = null;
  const createdComplaintIds = [];

  const origKey = process.env.GEMINI_API_KEY;
  const origModel = process.env.GEMINI_MODEL;
  const origFetch = global.fetch;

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
    // 1. Source hygiene check
    const aiIntakeSrc = fs.readFileSync(path.join(__dirname, 'src/lib/services/ai-intake.ts'), 'utf8');
    assert(!aiIntakeSrc.includes('gemini-1.5-flash'), 'Source check: deprecated gemini-1.5-flash removed from ai-intake.ts');
    assert(aiIntakeSrc.includes('gemini-3.6-flash'), 'Source check: supported default gemini-3.6-flash present');

    tempCompileDir = compileLibToTemp();
    const {
      getAiIntakeAdapter,
      RealAiProvider,
      validateGeminiModelConfig,
      getAiProviderStatus,
    } = require(path.join(tempCompileDir, 'src/lib/services/ai-intake.js'));
    const { PolicyService } = require(path.join(tempCompileDir, 'src/lib/services/policy-service.js'));
    const { CaseOrchestrator } = require(path.join(tempCompileDir, 'src/lib/services/case-orchestrator.js'));

    // 2. Test default GEMINI_MODEL + mocked Gemini HTTP 200 success
    console.log('\n--- TEST 1: Live Gemini Path & GEMINI_MODEL Env Config ---');
    delete process.env.GEMINI_MODEL;
    process.env.GEMINI_API_KEY = 'AIzaSyFakeUnitTestKeyFormat123456';
    let capturedUrl = '';
    global.fetch = async (url) => {
      capturedUrl = String(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      category: 'Solid Waste Management',
                      subcategory: 'Garbage not collected',
                      description: 'Overflowing bin near Ward 1 station road.',
                      location_text: 'Ward 1, Station Road',
                      urgency: 'HIGH',
                      affected_population: '200 residents',
                      missing_details: [],
                      language: 'mr',
                      sensitive: false,
                      confidence: 0.94,
                      public_safety_flag: false,
                      legal_or_enforcement_flag: false,
                      suggested_department_code: 'SWM',
                      clarification_questions: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      };
    };

    const adapterDefault = getAiIntakeAdapter();
    assert(adapterDefault instanceof RealAiProvider, 'Valid AIza... key selects RealAiProvider');
    const liveRes = await adapterDefault.extractGrievance({ text: 'कचरा साचला आहे प्रभाग १ स्टेशन रोड' });
    assert(capturedUrl.includes('/models/gemini-3.6-flash:generateContent'), 'Default GEMINI_MODEL routes to gemini-3.6-flash');
    assert(liveRes.provider_mode === 'GEMINI_LIVE' && liveRes.is_mock === false && liveRes.ai_failed === false, 'Live Gemini success sets GEMINI_LIVE & is_mock=false');
    assert(liveRes.model_used === 'gemini-3.6-flash', 'Live Gemini returns model_used=gemini-3.6-flash');

    // Custom GEMINI_MODEL override
    process.env.GEMINI_MODEL = 'gemini-3.6-flash-lite';
    const customRes = await getAiIntakeAdapter().extractGrievance({ text: 'Streetlight off near Ward 2' });
    assert(capturedUrl.includes('/models/gemini-3.6-flash-lite:generateContent'), 'GEMINI_MODEL env override changes Google API endpoint model');
    assert(customRes.model_used === 'gemini-3.6-flash-lite' && customRes.is_mock === false, 'model_used reflects GEMINI_MODEL env var');

    // 3. Mocked Gemini HTTP 500 failure -> fallback + HUMAN_REVIEW_REQUIRED
    console.log('\n--- TEST 2: Gemini Failure / Timeout / Invalid JSON -> Fallback & Human Review ---');
    process.env.GEMINI_MODEL = 'gemini-3.6-flash';
    global.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
    const httpErrRes = await getAiIntakeAdapter().extractGrievance({
      text: 'आमच्या गल्लीत कचरा साचला आहे प्रभाग १',
      location: 'Ward 1',
    });
    assert(httpErrRes.provider_mode === 'MOCK_FALLBACK' && httpErrRes.is_mock === true, 'HTTP 500 triggers MOCK_FALLBACK & is_mock=true');
    assert(httpErrRes.ai_failed === true && (httpErrRes.fallback_reason || '').includes('HTTP 500'), 'HTTP 500 sets ai_failed=true and safe fallback_reason');
    const httpErrPolicy = await PolicyService.evaluateFromMaster(httpErrRes);
    assert(httpErrPolicy.mandatory_human_review === true && httpErrPolicy.suggested_initial_status === 'HUMAN_REVIEW_REQUIRED', 'PolicyService routes failed AI extraction to HUMAN_REVIEW_REQUIRED');

    // Invalid JSON from Gemini -> fallback + HUMAN_REVIEW_REQUIRED
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ candidates: [{ content: { parts: [{ text: '{not-valid-json' }] } }] }),
    });
    const badJsonRes = await getAiIntakeAdapter().extractGrievance({ text: 'Water leak in Ward 3' });
    assert(badJsonRes.is_mock === true && badJsonRes.ai_failed === true, 'Malformed JSON from Gemini falls back safely with ai_failed=true');

    // T2: Invalid / Retired GEMINI_MODEL must fail visibly (not silently) and route to HUMAN_REVIEW_REQUIRED
    assert(
      validateGeminiModelConfig('gemini-3.8-flash').valid === true &&
        validateGeminiModelConfig('gemini-4-hydrogen').valid === true &&
        validateGeminiModelConfig('gemini-2.0-flash').valid === false &&
        validateGeminiModelConfig('invalid-unknown-model-999').valid === false,
      'validateGeminiModelConfig accepts official Gemini models and rejects retired/unknown models'
    );

    process.env.GEMINI_API_KEY = 'AIzaSyFakeUnitTestKeyFormat123456';
    process.env.GEMINI_MODEL = 'gemini-2.0-flash';
    const retiredRes = await getAiIntakeAdapter().extractGrievance({ text: 'Water pipeline broken in Ward 4' });
    const retiredPolicy = await PolicyService.evaluateFromMaster(retiredRes);
    assert(
      retiredRes.ai_failed === true &&
        retiredRes.model_invalid === true &&
        retiredRes.is_mock === true &&
        (retiredRes.fallback_reason || '').includes('deprecated/retired') &&
        retiredPolicy.suggested_initial_status === 'HUMAN_REVIEW_REQUIRED',
      'Retired GEMINI_MODEL (gemini-2.0-flash) fails visibly and routes to HUMAN_REVIEW_REQUIRED'
    );

    process.env.GEMINI_MODEL = 'bogus-nonexistent-model';
    const bogusRes = await getAiIntakeAdapter().extractGrievance({ text: 'Streetlight off in Ward 2' });
    assert(
      bogusRes.ai_failed === true &&
        bogusRes.model_invalid === true &&
        bogusRes.is_mock === true &&
        (bogusRes.fallback_reason || '').includes('bogus-nonexistent-model'),
      'Invalid GEMINI_MODEL fails visibly with explicit model error and fallback_reason'
    );
    delete process.env.GEMINI_MODEL;

    const statusInfo = getAiProviderStatus();
    assert(
      statusInfo.configured_model === 'gemini-3.6-flash' &&
        statusInfo.model_valid === true &&
        Array.isArray(statusInfo.supported_models) &&
        statusInfo.supported_models.includes('gemini-3.6-flash') &&
        !JSON.stringify(statusInfo).includes('AIzaSyFake'),
      'getAiProviderStatus reports active config and supported models without exposing secrets'
    );

    // Incompatible key format -> fallback + ai_failed + HUMAN_REVIEW_REQUIRED
    process.env.GEMINI_API_KEY = 'gsk_incompatible_format_for_unit_test';
    const incompatRes = await getAiIntakeAdapter().extractGrievance({ text: 'Drainage blocked Ward 2' });
    assert(incompatRes.is_mock === true && incompatRes.ai_failed === true, 'Incompatible API key marks ai_failed=true & routes via Mock AI');

    // Intentional mock mode ('mock' or empty) -> is_mock=true, ai_failed=false
    process.env.GEMINI_API_KEY = 'mock';
    const offlineMockRes = await getAiIntakeAdapter().extractGrievance({ text: 'Garbage bin overflowing Ward 1 Shivaji Nagar' });
    assert(offlineMockRes.provider_mode === 'MOCK_FALLBACK' && offlineMockRes.is_mock === true && offlineMockRes.ai_failed === false, 'Explicit mock mode marks is_mock=true without false alarm');

    // 4. Low confidence -> persisted HUMAN_REVIEW_REQUIRED + HumanReview row
    console.log('\n--- TEST 3: Low Confidence (<0.75) Persists HUMAN_REVIEW_REQUIRED & HumanReview ---');
    const citizen = await prisma.user.findFirst({ where: { role: 'CITIZEN' } });
    const dept = await prisma.department.findFirst({ where: { code: 'SWM' } });
    const lowConfIntake = {
      ...offlineMockRes,
      confidence: 0.62,
      ai_failed: true,
      fallback_reason: 'Simulated low-confidence & fallback verification test',
    };
    const lowPolicy = await PolicyService.evaluateFromMaster(lowConfIntake);
    assert(lowPolicy.mandatory_human_review === true && lowPolicy.suggested_initial_status === 'HUMAN_REVIEW_REQUIRED', 'Confidence 0.62 (<0.75) triggers mandatory_human_review');

    const regLow = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: citizen.id,
        confirmedCategory: 'Garbage not collected',
        confirmedSubcategory: 'Door to Door Collection',
        confirmedDescription: 'Task 1 verification: ambiguous short text for human review test',
        confirmedLocation: 'Shivaji Nagar, Ward 1',
        confirmedUrgency: 'MEDIUM',
        confirmedDepartmentId: dept.id,
        originalText: 'unclear issue',
        language: 'en',
        aiExtractedJson: lowConfIntake,
      },
      { actorId: citizen.id, actorRole: 'CITIZEN' }
    );
    assert(regLow.success === true && Boolean(regLow.complaint), `CaseOrchestrator.confirmAndRegister succeeded (${regLow.error || regLow.message || 'ok'})`);
    createdComplaintIds.push(regLow.complaint.id);
    assert(regLow.complaint.status === 'HUMAN_REVIEW_REQUIRED', 'Low-confidence/fallback case persisted as HUMAN_REVIEW_REQUIRED');
    const hrRow = await prisma.humanReview.findFirst({ where: { complaint_id: regLow.complaint.id } });
    assert(hrRow !== null && hrRow.status === 'PENDING', 'HumanReview task created automatically for Desk Operator');

    // Restore env + fetch for live HTTP Next.js test
    if (origKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = origKey;
    if (origModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = origModel;
    global.fetch = origFetch;

    // 5. Running Next.js App HTTP Verification (port 3098)
    console.log('\n--- TEST 4: Running Next.js App API & UI Verification (port 3098) ---');
    serverChild = spawn(process.execPath, [path.join(__dirname, 'node_modules/next/dist/bin/next'), 'dev', '-p', '3098'], {
      cwd: __dirname,
      stdio: 'pipe',
      env: { ...process.env, DATABASE_URL: isolatedDb.dbUrl },
    });

    let ready = false;
    for (let i = 0; i < 45; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const ping = await httpRequest('http://127.0.0.1:3098/api/auth/me');
        if (ping.statusCode === 200) {
          ready = true;
          break;
        }
      } catch {}
    }
    assert(ready, 'Next.js server started cleanly on port 3098');

    if (ready) {
      // Valid GET /api/ai/intake status telemetry (no secrets)
      const intakeStatusApi = await httpRequest('http://127.0.0.1:3098/api/ai/intake');
      assert(
        intakeStatusApi.statusCode === 200 &&
          Boolean(intakeStatusApi.json?.configured_model) &&
          typeof intakeStatusApi.json?.model_valid === 'boolean' &&
          Boolean(intakeStatusApi.json?.active_provider),
        'GET /api/ai/intake exposes non-secret active_provider, configured_model, and model_valid'
      );

      // Valid /api/ai/intake
      const intakeApi = await httpRequest(
        'http://127.0.0.1:3098/api/ai/intake',
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        { text: 'आमच्या गल्लीमध्ये ३ दिवसांपासून कचरा साचला आहे, प्रभाग १ शिवाजी नगर.', language: 'mr' }
      );
      assert(intakeApi.statusCode === 200 && intakeApi.json?.success === true, '/api/ai/intake returns 200 with structured analysis');
      assert(
        typeof intakeApi.json?.analysis?.intake?.is_mock === 'boolean' &&
          Boolean(intakeApi.json?.analysis?.intake?.model_used),
        '/api/ai/intake exposes is_mock, provider_mode, and model_used telemetry'
      );

      // Invalid empty /api/ai/intake error handling
      const emptyIntake = await httpRequest(
        'http://127.0.0.1:3098/api/ai/intake',
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        { text: '   ' }
      );
      assert(emptyIntake.statusCode === 400, `/api/ai/intake rejects empty text with HTTP 400 (got ${emptyIntake.statusCode})`);

      // /api/ai/chat returns aiMeta + structuredDraft telemetry
      const chatApi = await httpRequest(
        'http://127.0.0.1:3098/api/ai/chat',
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        { message: 'आमच्या गल्लीमध्ये ३ दिवसांपासून कचरा साचला आहे, घंटागाडी आलेली नाही. प्रभाग १, शिवाजी नगर.', language: 'mr' }
      );
      assert(
        chatApi.statusCode === 200 &&
          Boolean(chatApi.json?.aiMeta) &&
          typeof chatApi.json?.structuredDraft?.is_mock === 'boolean',
        `/api/ai/chat returns aiMeta and structuredDraft mock/live telemetry (status=${chatApi.statusCode}, intent=${chatApi.json?.intent}, err=${chatApi.json?.error || 'none'})`
      );

      // /api/ai/agent-workbench returns Stage 1 telemetry + HUMAN_REVIEW_REQUIRED if fallback failed
      const wbApi = await httpRequest(
        'http://127.0.0.1:3098/api/ai/agent-workbench',
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        { text: 'Garbage overflowing near Station Road Ward 1', language: 'en' }
      );
      assert(
        wbApi.statusCode === 200 &&
          Boolean(wbApi.json?.agent_1_intake?.model_used) &&
          wbApi.json?.chain_of_thought?.[0]?.details?.provider_mode,
        '/api/ai/agent-workbench exposes Stage 1 model_used & provider_mode in response and CoT'
      );

      // Unauthorized check on staff agent execution endpoint
      const unauthTools = await httpRequest(
        'http://127.0.0.1:3098/api/agent/tools/execute',
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        { toolName: 'check_sla_status', complaintId: 'nonexistent' }
      );
      assert(unauthTools.statusCode === 401 || unauthTools.statusCode === 403, 'Unauthorized /api/agent/tools/execute blocked (401/403)');

      // SSR page checks
      const [pNew, pChat, pAgents] = await Promise.all([
        httpRequest('http://127.0.0.1:3098/citizen/new'),
        httpRequest('http://127.0.0.1:3098/citizen/chat'),
        httpRequest('http://127.0.0.1:3098/agents'),
      ]);
      assert(pNew.statusCode === 200 && pChat.statusCode === 200 && pAgents.statusCode === 200, 'UI pages /citizen/new, /citizen/chat, /agents render HTTP 200');
    }

    console.log('\n======================================================');
    console.log(`TASK 1 REAL AI VERIFICATION: ${passed} Passed, ${failed} Failed`);
    console.log('======================================================\n');
    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('❌ Task 1 test fatal error:', err);
    process.exitCode = 1;
  } finally {
    if (serverChild) {
      serverChild.kill('SIGTERM');
    }
    try {
      if (createdComplaintIds.length > 0) {
        await prisma.humanReview.deleteMany({ where: { complaint_id: { in: createdComplaintIds } } });
        await prisma.notification.deleteMany({ where: { complaint_id: { in: createdComplaintIds } } });
        await prisma.complaint.deleteMany({ where: { id: { in: createdComplaintIds } } });
      }
    } catch (cleanErr) {
      console.warn('Cleanup warning:', cleanErr.message);
    }
    if (tempCompileDir && fs.existsSync(tempCompileDir)) {
      fs.rmSync(tempCompileDir, { recursive: true, force: true });
    }
    await prisma.$disconnect();
    isolatedDb.cleanup();
  }
}

runTask1Tests();
