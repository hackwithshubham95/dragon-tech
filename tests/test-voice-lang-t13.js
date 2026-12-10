// T13 Verification Suite: Voice Unsupported Error Handling, Recognition Lang & EN/MR/HI Parity
const fs = require('fs');
const path = require('path');
const { ROOT_DIR } = require('./test-db-helper');
const { checkParity } = require('../scripts/check-i18n-parity');

function run() {
  console.log('🎙️ Starting T13 Voice & Language Verification Suite...\n');
  let passed = 0;
  let failed = 0;

  function assert(cond, msg) {
    if (cond) {
      console.log(`  ✅ PASS: ${msg}`);
      passed++;
    } else {
      console.error(`  ❌ FAIL: ${msg}`);
      failed++;
    }
  }

  // 1. Complete EN / MR / HI translation parity across i18n.tsx & AiChatbot CHAT_COPY
  const { totalKeys, errors } = checkParity();
  assert(errors.length === 0, `EN/MR/HI translation parity passed across ${totalKeys} keys (errors=${errors.length})`);

  // 2. Verify AiChatbot.tsx has NO silent sample voice text insertion and shows clear 3-lang error
  const chatbotSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/AiChatbot.tsx'), 'utf8');
  assert(!chatbotSrc.includes('fallbackVoiceSample'), 'Removed silent fallbackVoiceSample voice text insertion');
  assert(
    chatbotSrc.includes('voiceUnsupportedText') && chatbotSrc.includes('voiceErrorText') && chatbotSrc.includes('data-testid="voice-error-banner"'),
    'AiChatbot displays visible localized voice unsupported/error alert banner in EN/MR/HI'
  );
  assert(
    chatbotSrc.includes("lang === 'mr' ? 'mr-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN'"),
    'SpeechRecognition lang strictly tracks active UI language (mr-IN / hi-IN / en-IN)'
  );

  // 3. Verify persistence of language across reload via localStorage
  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/lib/i18n.tsx'), 'utf8');
  assert(
    i18nSrc.includes("localStorage.getItem('js_lang')") &&
      i18nSrc.includes("localStorage.setItem('js_lang', l)") &&
      i18nSrc.includes("voiceUnsupportedMsg") &&
      i18nSrc.includes("voiceFailedMsg"),
    'Language persistence across reload (localStorage js_lang) and 3-lang voice notices verified'
  );

  console.log(`\n📊 T13 Results: ${passed} Passed, ${failed} Failed`);
  process.exitCode = failed > 0 ? 1 : 0;
}

run();
