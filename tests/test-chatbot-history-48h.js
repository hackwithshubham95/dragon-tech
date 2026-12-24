// JanSahayak AI - Per-Account 48h Chatbot History Verification Suite
const fs = require('fs');
const path = require('path');
const { compileLibToTemp } = require('./test-db-helper');

function createMockStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    _map: map,
  };
}

async function run() {
  console.log('💬 Starting Per-Account 48h Chatbot History Verification...\n');
  const compiled = compileLibToTemp('jansahayak-chat-hist-');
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

  try {
    const {
      CHAT_HISTORY_TTL_MS,
      getChatHistoryStorageKey,
      loadAccountChatHistory,
      saveAccountChatHistory,
    } = require(path.join(compiled.outDir, 'src/lib/chat-history.js'));

    const storage = createMockStorage();
    const welcome = { id: 'welcome-msg', role: 'assistant', content: 'Welcome', timestamp: '10:00' };
    const t0 = 1_700_000_000_000;

    // 1. Account key isolation
    assert(
      getChatHistoryStorageKey('user-A') !== getChatHistoryStorageKey('user-B') &&
        getChatHistoryStorageKey(null) === 'jansahayak_chat_history_guest',
      'Storage keys isolate each authenticated account and fallback cleanly to guest'
    );

    // 2. Save User A messages & verify User B sees nothing from User A
    const userAMsgs = [
      welcome,
      { id: 'u-1', role: 'user', content: 'Water leak near Ward 3', timestamp: '10:01' },
      { id: 'b-1', role: 'assistant', content: 'Draft prepared', timestamp: '10:01' },
    ];
    const createdAtA = saveAccountChatHistory(storage, 'user-A', userAMsgs, null, t0);
    assert(createdAtA === t0, 'Initial save anchors createdAt at exact creation timestamp');

    const loadedB = loadAccountChatHistory(storage, 'user-B', welcome, t0 + 1000);
    assert(
      loadedB.messages.length === 1 && loadedB.messages[0].id === 'welcome-msg',
      'Second account (user-B) sees only clean welcome state, zero leakage from user-A'
    );

    // 3. Adding follow-up messages later preserves original createdAt (48h clock does NOT reset)
    const t1 = t0 + 20 * 60 * 60 * 1000; // +20h
    const updatedUserAMsgs = [
      ...userAMsgs,
      { id: 'u-2', role: 'user', content: 'Still leaking', timestamp: '06:01' },
    ];
    const updatedCreatedAt = saveAccountChatHistory(storage, 'user-A', updatedUserAMsgs, createdAtA, t1);
    assert(
      updatedCreatedAt === t0,
      'Subsequent messages preserve original createdAt timestamp (48h expiry measured from creation)'
    );

    // 4. At 47h 59m (< 48h), User A history is still fully preserved
    const before48h = t0 + CHAT_HISTORY_TTL_MS - 60_000;
    const restoredBefore = loadAccountChatHistory(storage, 'user-A', welcome, before48h);
    assert(
      restoredBefore.expired === false &&
        restoredBefore.messages.length === 4 &&
        restoredBefore.messages[3].content === 'Still leaking',
      'Chat history survives reloads cleanly up to 47h 59m (< 48h of creation)'
    );

    // 5. At exactly 48h (>= 48h), history auto-expires, deletes stored entry, and resets cleanly
    const at48h = t0 + CHAT_HISTORY_TTL_MS;
    const restoredAfter = loadAccountChatHistory(storage, 'user-A', welcome, at48h);
    assert(
      restoredAfter.expired === true &&
        restoredAfter.createdAt === null &&
        restoredAfter.messages.length === 1 &&
        restoredAfter.messages[0].id === 'welcome-msg' &&
        storage.getItem(getChatHistoryStorageKey('user-A')) === null,
      'At 48 hours from creation, history automatically resets to welcome and removes expired storage'
    );

    // 6. Corrupt JSON handling
    storage.setItem(getChatHistoryStorageKey('user-C'), '{not-valid-json');
    const corruptLoad = loadAccountChatHistory(storage, 'user-C', welcome, t0);
    assert(
      corruptLoad.messages.length === 1 && storage.getItem(getChatHistoryStorageKey('user-C')) === null,
      'Corrupt storage payload resets safely without crashing'
    );

    console.log(`\nCHAT HISTORY 48H SUITE: ${passed} Passed, ${failed} Failed\n`);
    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('Fatal test error:', err);
    process.exitCode = 1;
  } finally {
    compiled.cleanup();
  }
}

run();
