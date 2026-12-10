// Validates 100% EN / MR / HI translation key parity across src/lib/i18n.tsx and AiChatbot CHAT_COPY.
// Exits with non-zero code if any key is missing or empty in English, Marathi, or Hindi.
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

function loadTsModuleExportingObjects(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  // Strip React/JSX runtime bits and make internal const maps exported for static parity inspection
  let patched = src
    .replace(/import\s+[^;]+;/g, '')
    .replace(/export\s+function\s+I18nProvider[\s\S]*$/m, '');
  patched += '\nmodule.exports = { D, STATUS, STAGE, PRIORITY, CATEGORIES, DESIGNATIONS };\n';

  const transpiled = ts.transpileModule(patched, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;

  const mod = { exports: {} };
  const fn = new vm.Script(transpiled, { filename: filePath });
  fn.runInNewContext({
    module: mod,
    exports: mod.exports,
    console,
    createContext: () => ({ Provider: null }),
    useContext: () => ({}),
    useState: (v) => [v, () => {}],
    useEffect: () => {},
    useMemo: (f) => f(),
  });
  return mod.exports;
}

function loadChatbotCopy(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  const start = src.indexOf('const CHAT_COPY:');
  const end = src.indexOf('export default function AiChatbot');
  if (start === -1 || end === -1) {
    throw new Error('Could not locate CHAT_COPY in AiChatbot.tsx');
  }
  const slice = src.slice(start, end) + '\nmodule.exports = { CHAT_COPY };\n';
  const transpiled = ts.transpileModule(slice, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new vm.Script(transpiled, { filename: filePath }).runInNewContext({ module: mod, exports: mod.exports });
  return mod.exports.CHAT_COPY;
}

function checkParity() {
  const errors = [];
  const i18nPath = path.join(ROOT, 'src/lib/i18n.tsx');
  const i18nMaps = loadTsModuleExportingObjects(i18nPath);

  let totalKeys = 0;
  for (const mapName of ['D', 'STATUS', 'STAGE', 'PRIORITY', 'DESIGNATIONS']) {
    const map = i18nMaps[mapName];
    if (!map || typeof map !== 'object') {
      errors.push(`Missing map '${mapName}' in src/lib/i18n.tsx`);
      continue;
    }
    for (const [k, tri] of Object.entries(map)) {
      totalKeys++;
      if (!Array.isArray(tri) || tri.length !== 3) {
        errors.push(`${mapName}.${k} does not have exactly 3 translations [en, mr, hi]`);
        continue;
      }
      ['en', 'mr', 'hi'].forEach((lang, idx) => {
        if (typeof tri[idx] !== 'string' || tri[idx].trim().length === 0) {
          errors.push(`${mapName}.${k} missing/empty '${lang}' translation`);
        }
      });
    }
  }

  for (const cat of i18nMaps.CATEGORIES || []) {
    totalKeys++;
    if (!Array.isArray(cat.label) || cat.label.length !== 3) {
      errors.push(`CATEGORIES.${cat.key} does not have 3 [en, mr, hi] labels`);
    } else {
      ['en', 'mr', 'hi'].forEach((lang, idx) => {
        if (typeof cat.label[idx] !== 'string' || cat.label[idx].trim().length === 0) {
          errors.push(`CATEGORIES.${cat.key} missing/empty '${lang}' label`);
        }
      });
    }
  }

  const chatPath = path.join(ROOT, 'src/components/AiChatbot.tsx');
  const chatCopy = loadChatbotCopy(chatPath);
  const baseKeys = Object.keys(chatCopy.en || {});
  for (const lang of ['en', 'mr', 'hi']) {
    const block = chatCopy[lang];
    if (!block) {
      errors.push(`CHAT_COPY.${lang} missing`);
      continue;
    }
    for (const k of baseKeys) {
      const val = block[k];
      if (val === undefined || val === null) {
        errors.push(`CHAT_COPY.${lang}.${k} is missing`);
      } else if (typeof val === 'string' && val.trim().length === 0) {
        errors.push(`CHAT_COPY.${lang}.${k} is empty string`);
      } else if (Array.isArray(val) && val.length === 0) {
        errors.push(`CHAT_COPY.${lang}.${k} is empty array`);
      }
    }
    for (const extraKey of Object.keys(block)) {
      if (!baseKeys.includes(extraKey)) {
        errors.push(`CHAT_COPY.${lang} has extra key '${extraKey}' missing from CHAT_COPY.en`);
      }
    }
  }
  totalKeys += baseKeys.length;

  return { totalKeys, errors };
}

if (require.main === module) {
  const { totalKeys, errors } = checkParity();
  if (errors.length > 0) {
    console.error('❌ i18n Parity Check FAILED:');
    errors.forEach((e) => console.error(`  - ${e}`));
    process.exit(1);
  }
  console.log(`✅ i18n Parity Check PASSED across EN / MR / HI (${totalKeys} keys verified, 0 missing/empty).`);
}

module.exports = { checkParity };
