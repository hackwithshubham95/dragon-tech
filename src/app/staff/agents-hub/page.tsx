'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import AdminShell from '@/components/AdminShell';
import { AccessGate } from '@/components/pages/admin/shared';
import {
  ArrowUpRight,
  BrainCircuit,
  CheckCircle2,
  Database,
  GitMerge,
  MessageSquare,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Wrench,
  Zap,
} from 'lucide-react';

interface CategoryRow {
  category_id: string;
  category_name: string;
  department_id: string;
  sla_days: number;
  sensitive: boolean;
  identity_hiding: boolean;
  auto_resolution_allowed: boolean;
  default_assignee: string;
  department?: { department_name: string; mock_webhook_id: string; contact_email_demo: string };
}

interface DeptRow {
  department_id: string;
  department_name: string;
  jurisdiction: string;
  sla_default_hours: number;
  escalation_role: string;
  contact_email_demo: string;
  mock_webhook_id: string;
}

interface HistoryRow {
  grievance_id: string;
  category_name: string;
  department_id: string;
  complaint_text: string;
  resolution_summary: string;
  resolution_hours: number;
  sla_met: boolean;
  location: string;
  ward_number: string;
  reported_date: string;
}

interface SlaRiskEval {
  internal_id: string;
  complaint_id: string;
  category: string;
  status: string;
  department_name?: string;
  time_elapsed_hours: number;
  sla_duration_hours: number;
  predicted_breach_probability: number;
  historical_avg_hours: number;
  historical_recurrence_count: number;
  risk_level: string;
  reason: string;
}

export default function AgentsHubPage() {
  const [activeTab, setActiveTab] = useState<'all' | '01' | '02' | '03' | '04' | '05' | '06' | 'dataset'>('all');
  const [summary, setSummary] = useState<any>(null);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [departments, setDepartments] = useState<DeptRow[]>([]);
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [historyQuery, setHistoryQuery] = useState('water pipeline leakage');
  const [auditCount, setAuditCount] = useState<number>(0);

  // Agent 01 state
  const [intakeText, setIntakeText] = useState(
    'आमच्या प्रभाग 5 मधील शिवाजी चौकात तीन दिवसांपासून पिण्याचे पाणी येत नाहीये आणि पाईपलाइन फुटली आहे. त्वरित मदत करा.'
  );
  const [intakeResult, setIntakeResult] = useState<any>(null);
  const [intakeLoading, setIntakeLoading] = useState(false);

  // Agent 02 & 03 workbench state
  const [workbenchText, setWorkbenchText] = useState(
    'Contractor demanded ₹5000 bribe at Ward 7 office to clear sanitary work bill and threatened citizen complainant.'
  );
  const [workbenchResult, setWorkbenchResult] = useState<any>(null);
  const [workbenchLoading, setWorkbenchLoading] = useState(false);

  // Agent 04 duplicate clustering state
  const [clusterText, setClusterText] = useState('Major drinking water pipe burst near Shivaji Chowk Ward 5');
  const [clusterLocation, setClusterLocation] = useState('Ward 5 - Shivaji Chowk');
  const [clusterCategory] = useState('Water Supply & Leakage');
  const [clusterData, setClusterData] = useState<any>(null);
  const [clusterLoading, setClusterLoading] = useState(false);
  const [cascadeResult, setCascadeResult] = useState<any>(null);

  // Agent 05 predictive SLA state
  const [slaData, setSlaData] = useState<{
    counts?: Record<string, number>;
    urgent_risks?: SlaRiskEval[];
    total_active_monitored?: number;
  } | null>(null);
  const [slaEscalationResult, setSlaEscalationResult] = useState<any>(null);
  const [slaLoading, setSlaLoading] = useState(false);

  // Agent 06 tool execution state
  const [toolResult, setToolResult] = useState<any>(null);
  const [toolLogsCount, setToolLogsCount] = useState(0);
  const [toolLoading, setToolLoading] = useState(false);

  // Langfuse A2A observability state
  const [observability, setObservability] = useState<any>(null);

  const loadBootstrap = useCallback(async () => {
    try {
      const [sumRes, catRes, deptRes, histRes, slaRes, rootRes, logsRes, auditRes, obsRes] = await Promise.all([
        fetch('/api/dataset?type=summary'),
        fetch('/api/categories'),
        fetch('/api/departments'),
        fetch('/api/grievances/history?limit=12'),
        fetch('/api/sla-risks'),
        fetch('/api/root-incidents'),
        fetch('/api/agent/tools/logs'),
        fetch('/api/audit-logs?limit=10'),
        fetch('/api/observability'),
      ]);

      if (sumRes.ok) setSummary(await sumRes.json());
      if (catRes.ok) {
        const d = await catRes.json();
        setCategories(d.categories || []);
      }
      if (deptRes.ok) {
        const d = await deptRes.json();
        setDepartments(d.department_directory || []);
      }
      if (histRes.ok) {
        const d = await histRes.json();
        setHistoryRows(d.records || []);
      }
      if (slaRes.ok) {
        setSlaData(await slaRes.json());
      }
      if (rootRes.ok) {
        setClusterData(await rootRes.json());
      }
      if (logsRes.ok) {
        const d = await logsRes.json();
        setToolLogsCount(d.logs?.length || 0);
      }
      if (auditRes.ok) {
        const d = await auditRes.json();
        setAuditCount((d.audit_logs?.length || 0) + (d.agent_events?.length || 0));
      }
      if (obsRes.ok) {
        setObservability(await obsRes.json());
      }
    } catch (e) {
      console.error('Failed to bootstrap agents hub', e);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const runAgent01 = async () => {
    setIntakeLoading(true);
    try {
      const res = await fetch('/api/ai/intake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: intakeText, location: 'Ward 5' }),
      });
      setIntakeResult(await res.json());
    } finally {
      setIntakeLoading(false);
    }
  };

  const runAgent02And03 = async (sampleText?: string, sampleCategory?: string) => {
    const queryText = sampleText ?? workbenchText;
    if (sampleText) setWorkbenchText(sampleText);
    setWorkbenchLoading(true);
    try {
      const res = await fetch('/api/ai/agent-workbench', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: queryText,
          category: sampleCategory,
          confidenceThreshold: 0.72,
        }),
      });
      setWorkbenchResult(await res.json());
    } finally {
      setWorkbenchLoading(false);
    }
  };

  const searchHistory = async () => {
    const res = await fetch(`/api/grievances/history?q=${encodeURIComponent(historyQuery)}&limit=15`);
    if (res.ok) {
      const d = await res.json();
      setHistoryRows(d.records || []);
    }
  };

  const runAgent04Detect = async () => {
    setClusterLoading(true);
    try {
      const res = await fetch('/api/root-incidents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'DETECT_CLUSTER',
          description: clusterText,
          location: clusterLocation,
          category: clusterCategory,
        }),
      });
      const data = await res.json();
      setClusterData((prev: any) => ({ ...prev, liveDetect: data.result }));
    } finally {
      setClusterLoading(false);
    }
  };

  const runAgent04Cascade = async (rootIncidentId: string) => {
    setClusterLoading(true);
    try {
      const res = await fetch('/api/root-incidents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CASCADE_UPDATE',
          rootIncidentId,
          incidentStatus: 'IN_PROGRESS',
          updateMessage: 'Root cause engineering team dispatched; individual citizen updates sent cleanly.',
        }),
      });
      setCascadeResult(await res.json());
      await loadBootstrap();
    } finally {
      setClusterLoading(false);
    }
  };

  const runAgent05Escalate = async () => {
    setSlaLoading(true);
    try {
      const res = await fetch('/api/sla-risks', { method: 'POST' });
      setSlaEscalationResult(await res.json());
      const refreshed = await fetch('/api/sla-risks');
      if (refreshed.ok) setSlaData(await refreshed.json());
    } finally {
      setSlaLoading(false);
    }
  };

  const runAgent06Pipeline = async () => {
    setToolLoading(true);
    try {
      const res = await fetch('/api/agent/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'RUN_PIPELINE',
          params: {
            complaintToken: 'MH-MC-2026-0001',
            departmentCode: 'WTR',
            priority: 'HIGH',
            channel: 'WHATSAPP',
            targetStatus: 'ASSIGNED',
          },
        }),
      });
      setToolResult(await res.json());
      const logsRes = await fetch('/api/agent/tools/logs');
      if (logsRes.ok) {
        const d = await logsRes.json();
        setToolLogsCount(d.logs?.length || 0);
      }
    } finally {
      setToolLoading(false);
    }
  };

  const showSection = (id: typeof activeTab) => activeTab === 'all' || activeTab === id;

  return (
    <AdminShell>
      <AccessGate module="agents_hub">
      <div className="space-y-6">
        {/* Header & Datasheet Summary */}
        <div className="rounded-2xl bg-slate-950 text-white p-6 border border-slate-800 shadow-lg">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-orange-500/20 border border-orange-500/30 text-orange-300 text-[11px] font-bold uppercase tracking-wider mb-2">
                <Sparkles className="w-3.5 h-3.5" /> HackFusion 6-Agent Architecture + Synthetic Dataset
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight">All 6 AI Agents &amp; Datasheet Command Hub</h1>
              <p className="text-sm text-slate-300 mt-1 max-w-3xl">
                End-to-end live workbench powered by <code className="text-orange-300">department_directory.csv</code>,{' '}
                <code className="text-orange-300">grievance_category_master.csv</code>, and{' '}
                <code className="text-orange-300">mock_grievance_history.csv</code>.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/citizen/chat"
                className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <MessageSquare className="w-3.5 h-3.5" /> Citizen AI Chat (01)
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
              <Link
                href="/staff/agentic-tools"
                className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Wrench className="w-3.5 h-3.5" /> Tool Console (06)
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
              <button
                onClick={() => void loadBootstrap()}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold inline-flex items-center gap-1.5 border border-slate-700"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh All
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-5">
            <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
              <p className="text-[11px] text-slate-400 font-semibold uppercase">Departments</p>
              <p className="text-xl font-extrabold text-white mt-0.5">
                {summary?.summary?.department_directory_count ?? departments.length}
              </p>
              <p className="text-[10px] text-emerald-400">SYNTHETIC_DEMO CSV</p>
            </div>
            <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
              <p className="text-[11px] text-slate-400 font-semibold uppercase">Category Master</p>
              <p className="text-xl font-extrabold text-white mt-0.5">
                {summary?.summary?.grievance_category_master_count ?? categories.length}
              </p>
              <p className="text-[10px] text-rose-400">Source of Truth Policy</p>
            </div>
            <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
              <p className="text-[11px] text-slate-400 font-semibold uppercase">Historical Corpus</p>
              <p className="text-xl font-extrabold text-white mt-0.5">
                {summary?.summary?.mock_grievance_history_count ?? 800}
              </p>
              <p className="text-[10px] text-cyan-400">RAG + Predictive SLA</p>
            </div>
            <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
              <p className="text-[11px] text-slate-400 font-semibold uppercase">Active SLA Risks</p>
              <p className="text-xl font-extrabold text-amber-400 mt-0.5">{slaData?.total_active_monitored ?? 0}</p>
              <p className="text-[10px] text-amber-300">
                Breached: {slaData?.counts?.breached ?? 0} · High: {slaData?.counts?.high ?? 0}
              </p>
            </div>
            <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
              <p className="text-[11px] text-slate-400 font-semibold uppercase">Tool &amp; Audit Logs</p>
              <p className="text-xl font-extrabold text-blue-400 mt-0.5">{toolLogsCount + auditCount}</p>
              <p className="text-[10px] text-slate-400">Tools + Compliance</p>
            </div>
          </div>

          {/* Filter Tabs */}
          <div className="flex flex-wrap gap-1.5 mt-5 pt-4 border-t border-slate-800">
            {[
              { id: 'all', label: 'All 6 Agents' },
              { id: '01', label: '01 Conversational Intake' },
              { id: '02', label: '02 Policy Gatekeeper' },
              { id: '03', label: '03 Case Memory (RAG)' },
              { id: '04', label: '04 Duplicate Clustering' },
              { id: '05', label: '05 Predictive SLA' },
              { id: '06', label: '06 Real-World Tools' },
              { id: 'dataset', label: 'Datasheet Tables' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  activeTab === tab.id ? 'bg-orange-600 text-white' : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* 01: CONVERSATIONAL INTAKE */}
        {showSection('01') && (
          <section className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 grid place-items-center font-black text-sm">01</span>
                <div>
                  <h2 className="font-bold text-slate-900">Conversational Intake (Voice + Text · Marathi / Hindi / English)</h2>
                  <p className="text-xs text-slate-500">Extracts Category, Description, Location, Urgency &amp; Missing Details with citizen confirmation gate.</p>
                </div>
              </div>
              <Link href="/citizen/chat" className="text-xs font-bold text-emerald-700 hover:underline inline-flex items-center gap-1">
                Open Live Voice &amp; Chat UI <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() =>
                      setIntakeText('आमच्या प्रभाग 5 मधील शिवाजी चौकात तीन दिवसांपासून पिण्याचे पाणी येत नाहीये आणि पाईपलाइन फुटली आहे.')
                    }
                    className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold"
                  >
                    Marathi Sample
                  </button>
                  <button
                    onClick={() => setIntakeText('वार्ड 4 के मुख्य रोड पर स्ट्रीट लाइट 5 दिनों से बंद है और रात में अंधेरा रहता है।')}
                    className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold"
                  >
                    Hindi Sample
                  </button>
                  <button
                    onClick={() => setIntakeText('Huge garbage pile near Ward 2 school gate not lifted for 4 days, foul smell.')}
                    className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold"
                  >
                    English Sample
                  </button>
                </div>
                <textarea
                  value={intakeText}
                  onChange={(e) => setIntakeText(e.target.value)}
                  rows={3}
                  className="w-full rounded-xl border border-slate-300 p-3 text-sm"
                />
                <button
                  onClick={() => void runAgent01()}
                  disabled={intakeLoading}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" /> {intakeLoading ? 'Extracting...' : 'Extract Structured Draft'}
                </button>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-2">
                <p className="font-bold text-slate-700">Structured Draft Output (Confirmation Gate Ready):</p>
                {intakeResult?.analysis?.intake ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`px-2 py-0.5 rounded font-bold text-[10.5px] border ${
                          !intakeResult.analysis.intake.is_mock && !intakeResult.analysis.intake.ai_failed
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : intakeResult.analysis.intake.ai_failed || intakeResult.analysis.intake.model_invalid
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {!intakeResult.analysis.intake.is_mock ? 'Live Gemini' : 'MockAiProvider'} · {intakeResult.analysis.intake.model_used}
                      </span>
                      {intakeResult.analysis.intake.ai_failed && (
                        <span className="text-[10.5px] font-semibold text-rose-700">
                          {intakeResult.analysis.intake.fallback_reason || 'Fallback active -> Human Review'}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 bg-white border border-slate-200 rounded-lg p-2.5">
                      <div>Language: <strong>{intakeResult.analysis.intake.language}</strong></div>
                      <div>Urgency: <strong>{intakeResult.analysis.intake.urgency}</strong></div>
                      <div>Category: <strong>{intakeResult.analysis.intake.category}</strong></div>
                      <div>Location: <strong>{intakeResult.analysis.intake.location_text}</strong></div>
                    </div>
                    <pre className="whitespace-pre-wrap text-[11px] text-slate-700 font-mono max-h-36 overflow-auto">
                      {JSON.stringify(intakeResult.analysis.intake, null, 2)}
                    </pre>
                  </>
                ) : (
                  <p className="text-slate-400 italic">Click &ldquo;Extract Structured Draft&rdquo; to parse colloquial Marathi/Hindi/English text.</p>
                )}
              </div>
            </div>
          </section>
        )}

        {/* 02 & 03: SAFETY GATEKEEPER + RAG CASE MEMORY */}
        {(showSection('02') || showSection('03')) && (
          <section className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-rose-100 text-rose-700 grid place-items-center font-black text-sm">02+03</span>
                <div>
                  <h2 className="font-bold text-slate-900">Safety &amp; Policy Enforcement (Source of Truth) + Case Memory RAG</h2>
                  <p className="text-xs text-slate-500">
                    Enforces <code className="text-rose-700">GrievanceCategoryMaster</code> flags (<strong>SENSITIVE CASES NEVER AUTO-CLOSED</strong>) and retrieves top-k precedents from 800 history rows.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={() =>
                  void runAgent02And03(
                    'Contractor demanded ₹5000 bribe at Ward 7 office to clear bill and threatened complainant.',
                    'Corruption / Bribery'
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <ShieldAlert className="w-3.5 h-3.5" /> Test Sensitive Case (Corruption · Human Review Mandatory)
              </button>
              <button
                onClick={() =>
                  void runAgent02And03(
                    'LED street light flickering near Ward 3 post office for two nights.',
                    'Streetlight Outage'
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-cyan-50 hover:bg-cyan-100 border border-cyan-200 text-cyan-800 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Test Routine Case (Auto-Triage Eligible)
              </button>
            </div>

            <div className="flex gap-2">
              <input
                value={workbenchText}
                onChange={(e) => setWorkbenchText(e.target.value)}
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                placeholder="Enter any grievance text to run Policy Gatekeeper (02) + RAG Case Memory (03)..."
              />
              <button
                onClick={() => void runAgent02And03()}
                disabled={workbenchLoading}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <BrainCircuit className="w-3.5 h-3.5" /> {workbenchLoading ? 'Running...' : 'Evaluate Policy + RAG'}
              </button>
            </div>

            {workbenchResult?.agent_2_policy && (
              <div className="grid md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-rose-900">Agent 02 · Policy Gatekeeper Verdict</span>
                    <span
                      className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                        workbenchResult.agent_2_policy.mandatory_human_review
                          ? 'bg-rose-600 text-white'
                          : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {workbenchResult.agent_2_policy.suggested_initial_status}
                    </span>
                  </div>
                  <p className="text-slate-700">
                    {(workbenchResult.agent_2_policy.mandatory_human_review_reasons || []).join(' | ') ||
                      'Cleared routine statutory checks against GrievanceCategoryMaster.'}
                  </p>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div>Category ID: <strong>{workbenchResult.agent_2_policy.category_master_row?.category_id || '-'}</strong></div>
                    <div>SLA Hours: <strong>{workbenchResult.agent_2_policy.default_sla_hours}h</strong></div>
                    <div>Sensitive: <strong>{String(workbenchResult.agent_2_policy.sensitive_case)}</strong></div>
                    <div>Identity Hiding: <strong>{String(workbenchResult.agent_2_policy.identity_protection_required)}</strong></div>
                    <div>Auto-Resolution Allowed: <strong>{String(workbenchResult.pipeline_decision?.can_auto_resolve)}</strong></div>
                    <div>Dept: <strong>{workbenchResult.agent_2_policy.department_name}</strong></div>
                  </div>
                </div>

                <div className="rounded-xl border border-cyan-200 bg-cyan-50/50 p-4 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-cyan-900">Agent 03 · RAG Top-K Supporting Precedents</span>
                    <span className="px-2 py-0.5 rounded bg-cyan-700 text-white font-bold text-[10px]">
                      {workbenchResult.agent_3_rag?.precedents?.length ?? 0} Matches
                    </span>
                  </div>
                  <p className="text-[11px] text-cyan-800 italic">
                    {workbenchResult.agent_3_rag?.disclaimer || 'Supporting evidence only; never overrides Grievance Category Master.'}
                  </p>
                  <div className="space-y-1.5 max-h-40 overflow-auto">
                    {(workbenchResult.agent_3_rag?.precedents || []).slice(0, 3).map((c: any) => (
                      <div key={c.case_id} className="rounded-lg bg-white border border-cyan-100 p-2">
                        <div className="flex justify-between font-bold text-slate-800">
                          <span>{c.case_id} · {c.category}</span>
                          <span className="text-cyan-700">{Math.round((c.similarity_score || 0) * 100)}% match</span>
                        </div>
                        <p className="text-slate-600 line-clamp-2 mt-0.5">{c.resolution_summary}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* 04: DUPLICATE DETECTION & GROUPING */}
        {showSection('04') && (
          <section className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 grid place-items-center font-black text-sm">04</span>
              <div>
                <h2 className="font-bold text-slate-900">Duplicate Detection &amp; Grouping (Semantic + Geo + Time · No Silent Drops)</h2>
                <p className="text-xs text-slate-500">Clusters related complaints into one root incident while keeping every citizen&rsquo;s unique MH-MC-2026-XXXXX reference &amp; individual updates.</p>
              </div>
            </div>

            <div className="grid md:grid-cols-3 gap-2">
              <input
                value={clusterText}
                onChange={(e) => setClusterText(e.target.value)}
                className="md:col-span-2 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                placeholder="Complaint text..."
              />
              <div className="flex gap-2">
                <input
                  value={clusterLocation}
                  onChange={(e) => setClusterLocation(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  placeholder="Ward / Location"
                />
                <button
                  onClick={() => void runAgent04Detect()}
                  disabled={clusterLoading}
                  className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1"
                >
                  <GitMerge className="w-3.5 h-3.5" /> Scan Cluster
                </button>
              </div>
            </div>

            {clusterData?.liveDetect && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs space-y-1.5">
                <p className="font-bold text-amber-900">
                  Live Multi-Factor Detection: {clusterData.liveDetect.has_duplicates ? 'Matched Existing Root Incident' : 'Unique Incident'} (Confidence:{' '}
                  {Math.round((clusterData.liveDetect.confidence || 0) * 100)}% · {clusterData.liveDetect.recommendation})
                </p>
                {clusterData.liveDetect.matched_complaints?.[0]?.factor_breakdown && (
                  <p className="text-amber-800">
                    Semantic: <strong>{Math.round(clusterData.liveDetect.matched_complaints[0].factor_breakdown.semantic_score * 100)}%</strong> · Geo:{' '}
                    <strong>{Math.round(clusterData.liveDetect.matched_complaints[0].factor_breakdown.geo_score * 100)}%</strong> · Temporal:{' '}
                    <strong>{Math.round(clusterData.liveDetect.matched_complaints[0].factor_breakdown.temporal_score * 100)}%</strong>
                  </p>
                )}
                <p className="text-emerald-800 font-semibold">{clusterData.liveDetect.no_silent_drops_guarantee}</p>
              </div>
            )}

            <div className="grid md:grid-cols-2 gap-3">
              {(clusterData?.incidents || []).slice(0, 4).map((inc: any) => (
                <div key={inc.id} className="rounded-xl border border-slate-200 p-3.5 text-xs space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-slate-900">{inc.title}</p>
                      <p className="text-slate-500">{inc.category} · {inc.location} · {inc.complaints?.length || inc.linkedCount || 0} linked tokens</p>
                    </div>
                    <button
                      onClick={() => void runAgent04Cascade(inc.id)}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold shrink-0"
                    >
                      Cascade Update
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(inc.complaints || []).map((c: any) => (
                      <span key={c.id} className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                        {c.complaint_id}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {cascadeResult && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900">
                <strong>No-Silent-Drops Cascade Verified:</strong> Updated {cascadeResult.updatedCount} individual tickets (
                {(cascadeResult.notifiedTokens || []).join(', ')}) and issued individual citizen notifications.
              </div>
            )}
          </section>
        )}

        {/* 05: PREDICTIVE SLA INTELLIGENCE */}
        {showSection('05') && (
          <section className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-purple-100 text-purple-800 grid place-items-center font-black text-sm">05</span>
                <div>
                  <h2 className="font-bold text-slate-900">Predictive Intelligence (Proactive SLA Breach &amp; Recurrence Alerts)</h2>
                  <p className="text-xs text-slate-500">Compares active tickets against 800-record historical resolution times &amp; department SLAs to alert supervisors before breaches happen.</p>
                </div>
              </div>
              <button
                onClick={() => void runAgent05Escalate()}
                disabled={slaLoading}
                className="px-3.5 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Zap className="w-3.5 h-3.5" /> {slaLoading ? 'Escalating...' : 'Dispatch Pre-Emptive Escalation Alerts'}
              </button>
            </div>

            {slaEscalationResult && (
              <div className="rounded-xl bg-purple-50 border border-purple-200 p-3 text-xs text-purple-900">
                <strong>Pre-Emptive Escalation Complete:</strong> Dispatched <strong>{slaEscalationResult.alerts_dispatched}</strong> supervisor alerts for tickets:{' '}
                {(slaEscalationResult.alerted_cases || []).map((a: any) => `${a.complaint_id} (${a.probability}%)`).join(', ') || 'None needed'}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                  <tr>
                    <th className="p-2.5">Token</th>
                    <th className="p-2.5">Category &amp; Dept</th>
                    <th className="p-2.5">Elapsed / SLA</th>
                    <th className="p-2.5">Hist Avg / Recurrence</th>
                    <th className="p-2.5">Breach Prob</th>
                    <th className="p-2.5">Risk Level</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(slaData?.urgent_risks || []).slice(0, 6).map((r) => (
                    <tr key={r.internal_id}>
                      <td className="p-2.5 font-mono font-bold text-slate-900">{r.complaint_id}</td>
                      <td className="p-2.5">
                        <div className="font-semibold text-slate-800">{r.category}</div>
                        <div className="text-[10px] text-slate-500">{r.department_name || '-'} · {r.status}</div>
                      </td>
                      <td className="p-2.5">{r.time_elapsed_hours}h / {r.sla_duration_hours}h</td>
                      <td className="p-2.5">{r.historical_avg_hours}h avg · {r.historical_recurrence_count} prior</td>
                      <td className="p-2.5 font-bold">{r.predicted_breach_probability}%</td>
                      <td className="p-2.5">
                        <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold text-[10px]">
                          {r.risk_level}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 06: REAL-WORLD ACTION (TOOL USE) */}
        {showSection('06') && (
          <section className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-blue-100 text-blue-800 grid place-items-center font-black text-sm">06</span>
                <div>
                  <h2 className="font-bold text-slate-900">Real-World Action (Tool Use · Autonomous Backend Execution)</h2>
                  <p className="text-xs text-slate-500">Executes DB state changes, assigns department officers from datasheet, dispatches mock webhooks, and sends WhatsApp/Email updates.</p>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => void runAgent06Pipeline()}
                  disabled={toolLoading}
                  className="px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Zap className="w-3.5 h-3.5" /> {toolLoading ? 'Executing...' : 'Execute 4-Tool Autonomous Pipeline'}
                </button>
                <Link href="/staff/agentic-tools" className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold">
                  Full Tool Console
                </Link>
              </div>
            </div>

            {toolResult?.result && (
              <div className="rounded-xl bg-slate-950 text-slate-100 p-4 text-xs font-mono max-h-56 overflow-auto">
                <p className="text-emerald-400 font-bold mb-1">
                  Pipeline Executed (4 Autonomous Tools · Assignment + DB State + Webhook + Notification):
                </p>
                <pre className="whitespace-pre-wrap text-[11px]">{JSON.stringify(toolResult.result, null, 2)}</pre>
              </div>
            )}
          </section>
        )}

        {/* A2A OBSERVABILITY: LANGFUSE */}
        {activeTab === 'all' && (
          <section className="rounded-2xl bg-slate-900 text-white border border-slate-800 p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-sm text-white">
                  Agent-to-Agent (A2A) Observability · Langfuse
                </h2>
                <p className="text-xs text-slate-400">
                  Tracks parent/child agent handoffs (`01 → 02 → 03/04 → 06 → 05`) with automatic sensitive-case PII redaction.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                <span
                  className={`px-2.5 py-1 rounded-lg border ${
                    observability?.langfuse?.configured
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                >
                  Langfuse: {observability?.langfuse?.configured ? 'CONNECTED' : 'STANDBY (Add keys in .env)'}
                </span>
              </div>
            </div>
            {(observability?.recentHops || []).length > 0 && (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
                {observability.recentHops.slice(0, 6).map((h: any) => (
                  <div key={h.id} className="rounded-xl bg-slate-950 border border-slate-800 p-2.5 text-[11px]">
                    <div className="flex justify-between font-bold text-orange-300">
                      <span>{h.fromAgent} → {h.toAgent}</span>
                      <span className="text-emerald-400">{h.durationMs}ms</span>
                    </div>
                    <p className="text-slate-300 truncate">{h.traceName}</p>
                    <p className="text-[10px] text-slate-500 font-mono truncate">{h.correlationId}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* DATASHEET EXPLORER */}
        {showSection('dataset') && (
          <section className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm space-y-5">
            <div className="flex items-center gap-2.5">
              <Database className="w-6 h-6 text-orange-600" />
              <div>
                <h2 className="font-bold text-slate-900">HackFusion Datasheet Explorer (SQLite + CSV Source of Truth)</h2>
                <p className="text-xs text-slate-500">Live browse across 20 synthetic municipal departments, 30 grievance categories, and 800 historical resolutions.</p>
              </div>
            </div>

            {/* 800-row History Search */}
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  placeholder="Search 800 historical grievance cases..."
                />
                <button
                  onClick={() => void searchHistory()}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Search className="w-3.5 h-3.5" /> Search 800 Records
                </button>
              </div>
              <div className="grid md:grid-cols-2 gap-2 max-h-60 overflow-auto">
                {historyRows.map((h) => (
                  <div key={h.grievance_id} className="rounded-xl border border-slate-200 p-3 text-xs">
                    <div className="flex justify-between font-bold text-slate-800">
                      <span>{h.grievance_id} · {h.category_name}</span>
                      <span className={h.sla_met ? 'text-emerald-700' : 'text-rose-700'}>
                        {h.resolution_hours}h · {h.sla_met ? 'SLA Met' : 'Breached'}
                      </span>
                    </div>
                    <p className="text-slate-600 mt-1">{h.complaint_text}</p>
                    <p className="text-slate-500 text-[11px] mt-1">SOP: {h.resolution_summary}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* 30-row Category Master */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                Grievance Category Master ({categories.length} Categories)
              </h3>
              <div className="overflow-x-auto max-h-64 border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 sticky top-0 text-[10px] uppercase text-slate-600">
                    <tr>
                      <th className="p-2">ID</th>
                      <th className="p-2">Category</th>
                      <th className="p-2">Dept</th>
                      <th className="p-2">SLA</th>
                      <th className="p-2">Sensitive</th>
                      <th className="p-2">Identity Hiding</th>
                      <th className="p-2">Auto-Close</th>
                      <th className="p-2">Assignee</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {categories.map((c) => (
                      <tr key={c.category_id}>
                        <td className="p-2 font-mono font-bold">{c.category_id}</td>
                        <td className="p-2 font-semibold">{c.category_name}</td>
                        <td className="p-2">{c.department_id}</td>
                        <td className="p-2">{c.sla_days}d</td>
                        <td className="p-2">{c.sensitive ? 'YES' : 'No'}</td>
                        <td className="p-2">{c.identity_hiding ? 'YES' : 'No'}</td>
                        <td className="p-2">{c.auto_resolution_allowed ? 'Allowed' : 'Blocked'}</td>
                        <td className="p-2">{c.default_assignee}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}
      </div>
      </AccessGate>
    </AdminShell>
  );
}
