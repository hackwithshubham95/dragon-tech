// JanSahayak AI - Live 4-Step Tracking Line Verification & Status Transition Suite
const assert = require('assert');
const fs = require('fs');
const Module = require('module');
const path = require('path');
const ts = require('typescript');

function loadRoadmapExports() {
  const filePath = path.join(__dirname, '..', 'src', 'components', 'ComplaintRoadmapChart.tsx');
  const source = fs.readFileSync(filePath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
  });

  const m = new Module(filePath);
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'react') {
      return {
        default: { createElement: () => null },
        useCallback: (fn) => fn,
        useEffect: () => {},
        useMemo: (fn) => fn(),
        useRef: (v) => ({ current: v }),
        useState: (v) => [v, () => {}],
      };
    }
    if (request === 'lucide-react') {
      return new Proxy({}, { get: () => () => null });
    }
    if (request === '@/lib/i18n') {
      return { useI18n: () => ({ lang: 'en' }) };
    }
    if (request === '@/lib/ui-api') {
      return {
        GRIEVANCE_LIVE_CHANNEL: 'jansahayak-grievance-live',
        GRIEVANCE_LIVE_EVENT: 'jansahayak:grievance-live',
      };
    }
    if (request === '@/lib/use-smart-auto-refresh') {
      return {
        useSmartAutoRefresh: () => {},
        AUTO_REFRESH_INTERVAL_MS: 30000,
        AUTO_REFRESH_IDLE_MS: 180000,
      };
    }
    return origLoad.apply(this, arguments);
  };

  try {
    m._compile(outputText, filePath);
  } finally {
    Module._load = origLoad;
  }
  return { exports: m.exports, source };
}

function run() {
  console.log('📍 Starting Live 4-Step Tracking Line Transition Verification...\n');
  let passed = 0;
  let failed = 0;

  function check(cond, msg) {
    if (cond) {
      console.log(`  ✅ PASS: ${msg}`);
      passed++;
    } else {
      console.error(`  ❌ FAIL: ${msg}`);
      failed++;
    }
  }

  try {
    const { exports: mod, source } = loadRoadmapExports();
    const {
      resolveActiveRoadmapStep,
      mapStepToFourStageTrack,
      buildLiveTrackingSteps,
      mapStep10ToEightStepTrack,
      buildEightStepTrackingSteps,
    } = mod;

    // 1. Source hygiene: no static image or hardcoded screenshot sample text
    check(!source.includes('GRV-4821'), 'No hardcoded sample token #GRV-4821 in component');
    check(!source.includes('Nov 12'), 'No hardcoded date "Nov 12" in component');
    check(!source.includes('Est. Nov 14'), 'No hardcoded estimate "Est. Nov 14" in component');
    check(!source.includes('viewBox="0 0 1120 670"'), 'Old S-curve SVG roadmap removed cleanly');
    check(
      source.includes('GRIEVANCE_LIVE_CHANNEL') && source.includes("cache: 'no-store'"),
      'Automatic live polling + BroadcastChannel sync wired without page refresh'
    );

    // 2. Full Status Transition Lifecycle across the 4 steps
    const transitions = [
      { status: 'REGISTERED', stage: 'registered', expectStep: 1, allDone: false, cancelled: false },
      { status: 'TRIAGED', stage: 'triaged', expectStep: 2, allDone: false, cancelled: false },
      { status: 'HUMAN_REVIEW_REQUIRED', stage: 'human_review', expectStep: 2, allDone: false, cancelled: false },
      { status: 'ASSIGNED', stage: 'assigned', expectStep: 2, allDone: false, cancelled: false },
      { status: 'INSPECTION_PENDING', stage: 'inspection', expectStep: 2, allDone: false, cancelled: false },
      { status: 'ACTION_PLANNED', stage: 'estimation', expectStep: 3, allDone: false, cancelled: false },
      { status: 'APPROVAL_PENDING', stage: 'approval', expectStep: 3, allDone: false, cancelled: false },
      { status: 'WORK_ASSIGNED', stage: 'in_progress', expectStep: 3, allDone: false, cancelled: false },
      { status: 'ESCALATED', stage: 'in_progress', expectStep: 3, allDone: false, cancelled: false },
      { status: 'RESOLUTION_REPORTED', stage: 'resolved', expectStep: 4, allDone: false, cancelled: false },
      { status: 'CLOSED', stage: 'closed', expectStep: 4, allDone: true, cancelled: false },
      { status: 'REOPENED', stage: 'in_progress', expectStep: 3, allDone: false, cancelled: false },
      { status: 'CANCELLED_WITH_REASON', stage: 'rejected', expectStep: 4, allDone: false, cancelled: true },
    ];

    for (const tr of transitions) {
      const s10 = resolveActiveRoadmapStep(tr.stage, tr.status, []);
      const mapped = mapStepToFourStageTrack(s10, tr.status);
      check(
        mapped.activeStep === tr.expectStep &&
          mapped.allCompleted === tr.allDone &&
          mapped.isCancelled === tr.cancelled,
        `Status ${tr.status} -> Step 0${mapped.activeStep} (allCompleted=${mapped.allCompleted}, cancelled=${mapped.isCancelled})`
      );
    }

    // 3. Dynamic tracking data propagation into steps (Screenshot 2 state = Step 3 active)
    const stepsStep3 = buildLiveTrackingSteps({
      lang: 'en',
      step10: resolveActiveRoadmapStep('in_progress', 'WORK_ASSIGNED', []),
      status: 'WORK_ASSIGNED',
      stage: 'in_progress',
      token: 'MH-MC-2026-90901',
      assignedTo: 'Ramesh Deshmukh',
      departmentName: 'Public Works',
      createdAt: '2026-12-20T09:15:00.000Z',
      updatedAt: '2026-12-22T11:30:00.000Z',
      dueAt: '2026-12-28T17:00:00.000Z',
      events: [],
    });

    check(
      stepsStep3[0].state === 'completed' &&
        stepsStep3[1].state === 'completed' &&
        stepsStep3[2].state === 'active' &&
        stepsStep3[3].state === 'pending',
      'WORK_ASSIGNED activates Step 03 while Steps 01–02 are Completed and Step 04 is Pending'
    );
    check(stepsStep3[0].metaLine.includes('MH-MC-2026-90901'), 'Step 01 includes live token ID');
    check(stepsStep3[2].metaLine.includes('Ramesh Deshmukh'), 'Step 03 reflects live assigned field officer');
    check(stepsStep3[3].metaLine.includes('Est.'), 'Step 04 shows live estimated SLA deadline when pending');

    // 4. Transition to CLOSED marks all 4 steps completed with closed pill
    const stepsClosed = buildLiveTrackingSteps({
      lang: 'en',
      step10: resolveActiveRoadmapStep('closed', 'CLOSED', []),
      status: 'CLOSED',
      stage: 'closed',
      token: 'MH-MC-2026-90901',
      createdAt: '2026-12-20T09:15:00.000Z',
      closedAt: '2026-12-24T12:00:00.000Z',
      events: [],
    });
    check(
      stepsClosed.every((s) => s.state === 'completed') && stepsClosed[3].pillLabel.includes('Closed'),
      'CLOSED status completes all 4 steps and marks Step 04 Closed'
    );

    // 5. Multilingual parity (EN / MR / HI)
    for (const lang of ['mr', 'hi']) {
      const locSteps = buildLiveTrackingSteps({
        lang,
        step10: 8,
        status: 'REOPENED',
        stage: 'in_progress',
        token: 'MH-MC-2026-90901',
        createdAt: '2026-12-20T09:15:00.000Z',
        updatedAt: '2026-12-24T12:00:00.000Z',
        events: [],
      });
      check(
        locSteps.length === 4 && locSteps[2].state === 'active' && locSteps[2].title.length > 0,
        `Locale "${lang}" renders all 4 steps and handles REOPENED state accurately`
      );
    }

    // 6. Parent integration check: /my, /track, /g/[id], /trace
    const myView = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'pages', 'MyGrievancesView.tsx'), 'utf8');
    const trackView = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'pages', 'TrackTokenView.tsx'), 'utf8');
    const detailView = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'pages', 'GrievanceDetailView.tsx'), 'utf8');
    check(
      myView.includes('onLiveSync') && trackView.includes('onLiveSync') && detailView.includes('onLiveSync'),
      'MyGrievancesView, TrackTokenView, and GrievanceDetailView sync live status transitions without refresh'
    );
    check(
      trackView.includes('variant="stepper8"') && !myView.includes('stepper8') && !detailView.includes('stepper8'),
      '8-step stepper variant enabled ONLY on Track by token (/track); /my and /g/[id] stay on 4-step live line'
    );

    // 7. Track-by-token 8-step transition suite
    const transitions8 = [
      { status: 'REGISTERED', stage: 'registered', expect8: 1, allDone: false, cancelled: false },
      { status: 'ASSIGNED', stage: 'assigned', expect8: 2, allDone: false, cancelled: false },
      { status: 'INSPECTION_PENDING', stage: 'inspection', expect8: 3, allDone: false, cancelled: false },
      { status: 'ACTION_PLANNED', stage: 'estimation', expect8: 4, allDone: false, cancelled: false },
      { status: 'APPROVAL_PENDING', stage: 'approval', expect8: 5, allDone: false, cancelled: false },
      { status: 'WORK_ASSIGNED', stage: 'in_progress', expect8: 6, allDone: false, cancelled: false },
      { status: 'ESCALATED', stage: 'in_progress', expect8: 6, allDone: false, cancelled: false },
      { status: 'REOPENED', stage: 'in_progress', expect8: 6, allDone: false, cancelled: false },
      { status: 'RESOLUTION_REPORTED', stage: 'resolved', expect8: 7, allDone: false, cancelled: false },
      { status: 'CLOSED', stage: 'closed', expect8: 8, allDone: true, cancelled: false },
      { status: 'CANCELLED_WITH_REASON', stage: 'rejected', expect8: 8, allDone: false, cancelled: true },
    ];
    for (const tr of transitions8) {
      const s10 = resolveActiveRoadmapStep(tr.stage, tr.status, []);
      const m8 = mapStep10ToEightStepTrack(s10, tr.status);
      check(
        m8.activeStep === tr.expect8 && m8.allCompleted === tr.allDone && m8.isCancelled === tr.cancelled,
        `Track-by-token 8-step: ${tr.status} -> Step ${m8.activeStep}/8 (allDone=${m8.allCompleted})`
      );
    }

    const steps8Work = buildEightStepTrackingSteps({
      lang: 'en',
      step10: 8,
      status: 'WORK_ASSIGNED',
      stage: 'in_progress',
      token: 'MH-MC-2026-00137',
      assignedTo: 'Ramesh D.',
      departmentName: 'Public Works',
      estimatedCost: 18500,
      createdAt: '2026-12-24T04:44:00.000Z',
      dueAt: '2026-12-26T12:00:00.000Z',
      events: [],
    });
    check(
      steps8Work.length === 8 &&
        steps8Work.slice(0, 5).every((s) => s.state === 'completed') &&
        steps8Work[5].state === 'active' &&
        steps8Work[6].state === 'pending' &&
        steps8Work[7].state === 'pending' &&
        steps8Work[5].activePill === 'On-Site Repair',
      '8-step Track-by-token stepper activates Step 6 (Work in progress) with live officer/cost/SLA data'
    );

    console.log(`\nLIVE TRACKING LINE SUITE: ${passed} Passed, ${failed} Failed\n`);
    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('Fatal test-live-tracking-line error:', err);
    process.exitCode = 1;
  }
}

run();
