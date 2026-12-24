// Verification test for Master Marathi NLU & Fluent Chatbot Comprehension
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { execFileSync, spawn } = require('child_process');
const http = require('http');
const { createIsolatedTestDb } = require('./tests/test-db-helper');

function compileLibToTemp() {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jansahayak-mr-'));
  const tsconfigPath = path.join(outDir, 'tsconfig.json');
  const rootDir = __dirname.replace(/\\/g, '/');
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
        rootDir,
        outDir: outDir.replace(/\\/g, '/'),
        baseUrl: rootDir,
        paths: { '@/*': ['src/*'] },
      },
      include: [`${rootDir}/src/lib/**/*.ts`],
    })
  );
  execFileSync(process.execPath, [path.join(__dirname, 'node_modules/typescript/bin/tsc'), '-p', tsconfigPath], {
    stdio: 'pipe',
  });

  const origResolve = Module._resolveFilename;
  const repoNodeModules = path.join(__dirname, 'node_modules');
  Module._resolveFilename = function (request, parent, isMain, options) {
    if (request.startsWith('@/')) {
      return origResolve.call(this, path.join(outDir, 'src', request.slice(2)), parent, isMain, options);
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

function postJson(urlStr, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const dataStr = JSON.stringify(body);
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(dataStr),
        },
      },
      (res) => {
        let out = '';
        res.on('data', (c) => (out += c));
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(out); } catch {}
          resolve({ statusCode: res.statusCode, json });
        });
      }
    );
    req.on('error', reject);
    req.write(dataStr);
    req.end();
  });
}

async function run() {
  console.log('🚀 Testing Master Marathi NLU & Fluent Chatbot Comprehension...\n');
  let passed = 0;
  let failed = 0;
  let tempDir = null;
  let serverChild = null;
  const isolatedDb = createIsolatedTestDb('jansahayak-mr-srv-');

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
    tempDir = compileLibToTemp();
    const { classifyCivicGrievance, detectChatbotConversationalReply } = require(
      path.join(tempDir, 'src/lib/marathi-nlu.js')
    );

    // 1. Plural / inflected / spoken fluent Marathi cases
    const mrWater = classifyCivicGrievance('आमच्या प्रभाग ५ मध्ये नळाला तीन दिवसांपासून गढूळ पाणी येत आहे.');
    assert(mrWater.deptCode === 'WTR' && mrWater.urgency === 'EMERGENCY' && mrWater.detectedLang === 'mr',
      `Contaminated tap water in fluent Marathi -> WTR EMERGENCY (${mrWater.category})`);

    const mrRoad = classifyCivicGrievance('स्टेशन रोडवर खूप मोठे खड्डे पडले आहेत आणि काल एका दुचाकीचा अपघात झाला.');
    assert(mrRoad.deptCode === 'PWD' && mrRoad.urgency === 'HIGH' && mrRoad.hasLandmark,
      `Fluent Marathi plural potholes + accident -> PWD HIGH (${mrRoad.locationText})`);

    const mrLight = classifyCivicGrievance('क्रांती चौकात आठवड्यापासून सगळे पथदिवे बंद असल्याने रात्री पूर्ण काळोख असतो.');
    assert(mrLight.deptCode === 'ELE' && mrLight.detectedLang === 'mr',
      `Fluent Marathi darkness + streetlights -> ELE (${mrLight.category})`);

    const mrSan = classifyCivicGrievance('शिवाजी नगरमधील चेंबर आणि नाल्या तुंबून सांडपाणी रस्त्यावर वाहत आहे.');
    assert(mrSan.deptCode === 'SAN' && mrSan.urgency === 'HIGH',
      `Fluent Marathi chamber/gutter overflow -> SAN HIGH (${mrSan.category})`);

    const mrMinglish = classifyCivicGrievance('amchya gallit 4 divas pani nahi prabhag 2');
    assert(mrMinglish.detectedLang === 'mr' && mrMinglish.deptCode === 'WTR' && mrMinglish.hasWardNumber,
      `Minglish (Romanized Marathi) water complaint -> mr / WTR (${mrMinglish.locationText})`);

    const mrSensitive = classifyCivicGrievance('तलावात रात्री कारखान्याचा विषारी रसायन कचरा अवैध टाकला जात आहे');
    assert(mrSensitive.sensitive === true, 'Sensitive illegal chemical dumping detected in Marathi');

    // 2. Conversational Marathi phrases must NOT turn into fake garbage drafts
    const greet = detectChatbotConversationalReply('नमस्कार भाऊ, मला प्रभाग तक्रार नोंदवायला मदत हवी आहे', 'mr', false);
    assert(greet && greet.intent === 'GREETING', 'Fluent 9-word Marathi greeting handled as GREETING (not fake complaint)');

    const editHint = detectChatbotConversationalReply('माझा पत्ता चुकला आहे, स्थळ बदलायचे आहे', 'mr', true);
    assert(editHint && editHint.intent === 'DRAFT_EDIT_HINT', 'Marathi edit follow-up handled as DRAFT_EDIT_HINT');

    // 3. Live /api/ai/chat verification on port 3097
    serverChild = spawn(process.execPath, [path.join(__dirname, 'node_modules/next/dist/bin/next'), 'dev', '-p', '3097'], {
      cwd: __dirname,
      stdio: 'pipe',
      env: { ...process.env, DATABASE_URL: isolatedDb.dbUrl },
    });

    let ready = false;
    for (let i = 0; i < 45; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const res = await postJson('http://127.0.0.1:3097/api/ai/chat', { message: 'नमस्कार भाऊ', language: 'mr' });
        if (res.statusCode === 200) { ready = true; break; }
      } catch {}
    }
    assert(ready, 'Next.js server started on port 3097 for Marathi chatbot test');

    if (ready) {
      const chatGreet = await postJson('http://127.0.0.1:3097/api/ai/chat', {
        message: 'नमस्कार, मला माझ्या प्रभागातील समस्येबद्दल तक्रार कशी नोंदवायची ते सांगाल का?',
        language: 'mr',
      });
      assert(chatGreet.statusCode === 200 && chatGreet.json?.intent === 'GREETING' && !chatGreet.json?.structuredDraft,
        'Chatbot handles fluent Marathi question warmly without bogus draft');

      const chatTrack = await postJson('http://127.0.0.1:3097/api/ai/chat', {
        message: 'माझी तक्रार स्थिती तपासा',
        language: 'mr',
      });
      assert(chatTrack.statusCode === 200 && chatTrack.json?.intent === 'TRACK_GRIEVANCE' && !chatTrack.json?.structuredDraft,
        'Chatbot asks for tracking token instead of creating bogus complaint');

      const chatRoad = await postJson('http://127.0.0.1:3097/api/ai/chat', {
        message: 'आमच्या स्टेशन रोडवर खूप खड्डे पडले आहेत, प्रभाग ३',
        language: 'en', // even with UI on English, auto-detects Marathi!
      });
      assert(
        chatRoad.statusCode === 200 &&
          chatRoad.json?.intent === 'LODGE_GRIEVANCE' &&
          chatRoad.json?.structuredDraft?.category?.toLowerCase().includes('road') &&
          chatRoad.json?.structuredDraft?.language === 'mr',
        'Chatbot auto-detects fluent Marathi potholes -> PWD Road card + Marathi reply'
      );
    }

    console.log(`\nMARATHI MASTER NLU & CHATBOT: ${passed} Passed, ${failed} Failed\n`);
    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('Fatal test error:', err);
    process.exitCode = 1;
  } finally {
    if (serverChild) serverChild.kill('SIGTERM');
    isolatedDb.cleanup();
    if (tempDir && fs.existsSync(tempDir)) fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

run();
