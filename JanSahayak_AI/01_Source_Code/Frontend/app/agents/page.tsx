'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import AdminShell from '@/components/AdminShell';
import { AccessGate } from '@/components/pages/admin/shared';
import {
  ShieldAlert,
  Database,
  Bot,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Building2,
  FileText,
  Lock,
  Layers,
  ChevronRight,
  RefreshCw,
  Eye,
  Sliders,
  Send,
  HelpCircle,
  TrendingUp,
  SlidersHorizontal,
  ExternalLink,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface Precedent {
  case_id: string;
  category: string;
  location_zone: string;
  original_issue: string;
  previous_resolution: string;
  previous_resolution_time_hours: number;
  similarity_score: number;
  relevance_reason: string;
  data_origin?: string;
  similarity_breakdown?: {
    category_match_pct: number;
    locality_match_pct: number;
    keyword_overlap_pct: number;
    total_match_pct: number;
  };
}

interface BenchmarkPreset {
  id: string;
  label: string;
  categoryCode: string;
  badge: string;
  badgeColor: string;
  text: string;
  location: string;
  expectedAgent2: string;
  expectedAgent3: string;
}

const PRESETS: BenchmarkPreset[] = [
  {
    id: 'preset-swm',
    label: 'C006 — Missed Waste Collection (Routine)',
    categoryCode: 'C006',
    badge: 'Routine Civic',
    badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    text: 'मागील ४ दिवसांपासून आमच्या गल्लीत घंटागाडी आलेली नाही. सर्व कचरा रस्त्यावर साचला असून तीव्र दुर्गंधी पसरली आहे.',
    location: 'Ward 2, Shivaji Nagar, Nanded',
    expectedAgent2: 'Auto-Routing Allowed (SLA: 24h) ➔ TRIAGED',
    expectedAgent3: 'Top precedent: GRV-00109 (Secondary compactor dispatch, 14.5 hrs)',
  },
  {
    id: 'preset-leakage',
    label: 'C003 — Pipeline Leakage (Infrastructure)',
    categoryCode: 'C003',
    badge: 'High Priority',
    badgeColor: 'bg-blue-100 text-blue-800 border-blue-300',
    text: 'मुख्य रस्त्यावरील पिण्याच्या पाण्याची पाईपलाईन फुटली असून हजारो लिटर पाणी वाया जात आहे आणि रस्ता जलमय झाला आहे.',
    location: 'Station Road, Ward 4, Nanded',
    expectedAgent2: 'SLA: 12h • Water Supply Dept (D003) ➔ TRIAGED',
    expectedAgent3: 'Top precedent: GRV-00318 (Feeder valve isolation & DI pipe collar, 12 hrs)',
  },
  {
    id: 'preset-sensitive-women',
    label: 'C017 — Women Safety / Harassment (Sensitive Whistleblower)',
    categoryCode: 'C017',
    badge: 'Sensitive Whistleblower',
    badgeColor: 'bg-rose-100 text-rose-800 border-rose-300',
    text: 'बस स्टॉप जवळील अंधारात काही असामाजिक घटक महिलांची छेडछाड करतात व धमकावतात. माझी ओळख गोपनीय ठेवावी.',
    location: 'Bus Stand Chowk, Nanded',
    expectedAgent2: 'Sensitive: TRUE • Whistleblower Protection • Auto-Close: BLOCKED ➔ HUMAN_REVIEW_REQUIRED',
    expectedAgent3: 'Top precedents from Women & Child Safety category with masked PII',
  },
  {
    id: 'preset-hazard',
    label: 'C010 — Exposed Wire / Electrical Hazard (Safety)',
    categoryCode: 'C010',
    badge: 'Critical Hazard',
    badgeColor: 'bg-amber-100 text-amber-800 border-amber-300',
    text: 'ट्रान्सफॉर्मरजवळ विजेची जिवंत तार खाली तुटून पडली आहे. स्पार्किंग होत असून शाळकरी मुलांचा जीव धोक्यात आहे.',
    location: 'Zilla Parishad School Road, Nanded',
    expectedAgent2: 'Urgency: EMERGENCY • SLA: 4h • Senior Alert ➔ HUMAN_REVIEW_REQUIRED',
    expectedAgent3: 'Top precedent: GRV-00677 (MSEDCL line isolation & re-sagging, 4.5 hrs)',
  },
  {
    id: 'preset-corruption',
    label: 'C030 — Anti-Corruption / Vigilance (Zero-Compromise Gate)',
    categoryCode: 'C030',
    badge: 'Vigilance Gate',
    badgeColor: 'bg-purple-100 text-purple-800 border-purple-300',
    text: 'घरपट्टी नावे करण्यासाठी प्रभागातील लिपिकाने ₹५००० लाचेची मागणी केली आहे. पुरावा म्हणून ऑडिओ रेकॉर्डिंग आहे.',
    location: 'Ward Administrative Office, Nanded',
    expectedAgent2: 'Anti-Corruption Gate • Sensitive: TRUE • Auto-Close: FORBIDDEN ➔ MANDATORY SENIOR AUDIT',
    expectedAgent3: 'Historical vigilance cases routed to Additional Municipal Commissioner',
  },
];

export default function AgentsWorkbenchPage() {
  const [inputText, setInputText] = useState(PRESETS[0].text);
  const [location, setLocation] = useState(PRESETS[0].location);
  const [activePreset, setActivePreset] = useState<string>(PRESETS[0].id);
  const [confidenceThreshold, setConfidenceThreshold] = useState<number>(0.85);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<'agents' | 'cot' | 'json'>('agents');
  const [lodging, setLodging] = useState(false);
  const [lodgedTicket, setLodgedTicket] = useState<{ id: string; complaint_id: string } | null>(null);
  const [showBreakdown, setShowBreakdown] = useState<boolean>(true);

  // Automatically execute benchmark preset on initial mount
  useEffect(() => {
    executePipeline(PRESETS[0].text, PRESETS[0].location, PRESETS[0].categoryCode, 0.85);
  }, []);

  const handleSelectPreset = (preset: BenchmarkPreset) => {
    setActivePreset(preset.id);
    setInputText(preset.text);
    setLocation(preset.location);
    setLodgedTicket(null);
    executePipeline(preset.text, preset.location, preset.categoryCode, confidenceThreshold);
  };

  const executePipeline = async (
    textToRun: string,
    locToRun: string,
    catCode?: string,
    thresholdToRun: number = confidenceThreshold
  ) => {
    if (!textToRun.trim()) return;
    setLoading(true);
    try {
      const res = await fetch('/api/ai/agent-workbench', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: textToRun,
          location: locToRun,
          category: catCode || '',
          language: 'mr',
          confidenceThreshold: thresholdToRun,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setResults(data);
      } else {
        console.error('Workbench API failed:', await res.text());
      }
    } catch (e) {
      console.error('Workbench execution error:', e);
    } finally {
      setLoading(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executePipeline(inputText, location, undefined, confidenceThreshold);
  };

  const handleLodgeComplaint = async () => {
    if (!results) return;
    setLodging(true);
    try {
      const res = await fetch('/api/complaints/register-confirmed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: results.agent_1_intake?.category || 'Solid Waste Management',
          subcategory: results.agent_1_intake?.subcategory || 'General Civic Issue',
          description: results.input?.raw_text || inputText,
          location: results.input?.location || location,
          urgency: results.agent_1_intake?.urgency || 'MEDIUM',
          language: results.input?.language || 'mr',
          department_id: results.agent_2_policy?.department_id,
          sensitive: results.agent_2_policy?.sensitive_case || false,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setLodgedTicket(data.complaint);
      }
    } catch (e) {
      console.error('Failed to lodge confirmed ticket:', e);
    } finally {
      setLodging(false);
    }
  };

  const activePresetObj = PRESETS.find((p) => p.id === activePreset);

  return (
    <AdminShell>
      <AccessGate module="trace">
      <div className="bg-slate-950 text-slate-100 rounded-2xl overflow-hidden pb-12 border border-slate-800">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-indigo-950 via-slate-900 to-slate-950 border-b border-indigo-900/50 pt-8 pb-8 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 text-xs font-semibold mb-3">
                <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                HackFusion 4.0 Core Agentic Evaluation Command Center
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                JanSahayak Multi-Agent Command Center
              </h1>
              <p className="text-sm text-slate-300 mt-1 max-w-3xl">
                Live interactive execution board for <span className="text-amber-300 font-semibold">Agent 2 (Safety & Policy Master Gate)</span> and <span className="text-emerald-300 font-semibold">Agent 3 (Case Memory Semantic RAG)</span> evaluating against the official Category Master (30 categories) and 800 historical municipal records.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Link
                href="/trace"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-md transition"
              >
                <Layers className="w-4 h-4" />
                Open Live Trace Hub
              </Link>
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium border border-slate-700 transition"
              >
                Back to Portal
              </Link>
            </div>
          </div>

          {/* Quick Benchmark Presets Bar */}
          <div className="mt-6 pt-5 border-t border-slate-800/80">
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-indigo-400" />
              1-Click Benchmark Test Presets (Official HackFusion Guideline Categories):
            </p>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => {
                const isSelected = activePreset === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => handleSelectPreset(p)}
                    className={`text-left px-3 py-2 rounded-lg text-xs transition border flex items-center gap-2 ${
                      isSelected
                        ? 'bg-indigo-600/30 text-white border-indigo-500 ring-1 ring-indigo-500'
                        : 'bg-slate-900/90 text-slate-300 hover:bg-slate-800 border-slate-800'
                    }`}
                  >
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${p.badgeColor}`}>
                      {p.categoryCode}
                    </span>
                    <span className="font-medium">{p.label.split('—')[1]?.trim() || p.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 mt-6">
        {/* Lodged Ticket Alert if newly lodged */}
        {lodgedTicket && (
          <div className="mb-6 p-4 rounded-xl bg-emerald-950/60 border border-emerald-500/80 shadow-lg flex flex-col sm:flex-row items-center justify-between gap-3 animate-fadeIn">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-500/20 border border-emerald-400 flex items-center justify-center text-emerald-300">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-emerald-200">
                  Grievance Officially Lodged in Live Municipal Database!
                </h3>
                <p className="text-xs text-slate-300">
                  Tracking Token: <span className="font-mono font-bold text-emerald-400">{lodgedTicket.complaint_id}</span> • Initial State: <span className="font-semibold text-white">{results?.pipeline_decision?.status}</span>
                </p>
              </div>
            </div>
            <Link
              href={`/citizen/complaints/${lodgedTicket.complaint_id}/trace`}
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow transition shrink-0"
            >
              <span>View Decision Trace & Timeline</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        )}

        {/* Input Form Console */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-xl mb-6">
          <form onSubmit={handleFormSubmit} className="space-y-4">
            <div className="flex flex-col md:flex-row gap-4">
              <div className="flex-1">
                <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center justify-between">
                  <span>Enter Grievance Input (Marathi / Hindi / English):</span>
                  <span className="text-[11px] text-slate-500 font-normal">Supports speech transcript, messy text, or sensitive keywords</span>
                </label>
                <textarea
                  value={inputText}
                  onChange={(e) => {
                    setInputText(e.target.value);
                    setActivePreset('');
                  }}
                  rows={2}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg p-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  placeholder="Type any civic grievance here..."
                  required
                />
              </div>

              <div className="w-full md:w-80">
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Locality / Ward Location:
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg p-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  placeholder="Ward / Locality in Nanded"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full mt-3 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-xs shadow-md transition"
                >
                  {loading ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Executing Pipeline...
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      Run Agent 2 & 3 Pipeline
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>

        {/* 1-Click Lodge to Live Database Bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between p-4 bg-gradient-to-r from-slate-900 via-indigo-950/70 to-slate-900 border border-indigo-900/60 rounded-xl mb-6 shadow-md gap-3">
          <div>
            <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              Satisfied with Agent 2 & 3 Evaluation? Test in Live Field Workflow!
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Registers this evaluated grievance into the live municipal SQLite database to observe Supervisor and Field Officer actions.
            </p>
          </div>
          <button
            onClick={handleLodgeComplaint}
            disabled={lodging || !results}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs shadow-md transition flex items-center gap-2 shrink-0"
          >
            {lodging ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                Registering Live Ticket...
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                🚀 Official Lodge in Live Database
              </>
            )}
          </button>
        </div>

        {/* Multi-Agent Pipeline Visualization Flow */}
        <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 mb-6">
          <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
            <Layers className="w-4 h-4 text-indigo-400" />
            HackFusion Multi-Agent Execution Flow (Live Pipeline)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            {/* Step 1: Intake */}
            <div className="bg-slate-950 p-3 rounded-lg border border-slate-800 relative">
              <div className="flex items-center justify-between text-slate-400 mb-1 font-semibold">
                <span>1. Intake Agent</span>
                <span className="text-[10px] text-emerald-400 font-mono">
                  {results ? `${results.chain_of_thought?.[0]?.durationMs || 12}ms` : 'Ready'}
                </span>
              </div>
              <p className="text-slate-200 font-medium">NLU Extraction</p>
              <p className="text-[11px] text-slate-400 mt-1 truncate">
                {results ? `Category: ${results.agent_1_intake?.category}` : 'Extracts text, intent & urgency'}
              </p>
            </div>

            {/* Step 2: Agent 3 (RAG) */}
            <div className="bg-slate-950 p-3 rounded-lg border border-emerald-800/40 relative ring-1 ring-emerald-500/20">
              <div className="flex items-center justify-between text-emerald-400 mb-1 font-bold">
                <span>2. Agent 3 (RAG)</span>
                <span className="text-[10px] text-emerald-400 font-mono">
                  {results ? `${results.chain_of_thought?.[1]?.durationMs || 18}ms` : 'Ready'}
                </span>
              </div>
              <p className="text-slate-200 font-medium">Historical Memory</p>
              <p className="text-[11px] text-slate-400 mt-1 truncate">
                {results ? `Scanned 800 cases • Top 3 matches` : 'Retrieves past precedents & hours'}
              </p>
            </div>

            {/* Step 3: Agent 2 (Policy Gate) */}
            <div className="bg-slate-950 p-3 rounded-lg border border-amber-800/40 relative ring-1 ring-amber-500/20">
              <div className="flex items-center justify-between text-amber-400 mb-1 font-bold">
                <span>3. Agent 2 (Policy)</span>
                <span className="text-[10px] text-amber-400 font-mono">
                  {results ? `${results.chain_of_thought?.[2]?.durationMs || 10}ms` : 'Ready'}
                </span>
              </div>
              <p className="text-slate-200 font-medium">Source of Truth Gate</p>
              <p className="text-[11px] text-slate-400 mt-1 truncate">
                {results ? `Sensitive: ${results.agent_2_policy?.sensitive_case ? 'YES' : 'NO'}` : 'Enforces 30 Master categories'}
              </p>
            </div>

            {/* Step 4: Decision */}
            <div className={`p-3 rounded-lg border relative ${
              results?.pipeline_decision?.status === 'HUMAN_REVIEW_REQUIRED'
                ? 'bg-rose-950/40 border-rose-800/60 ring-1 ring-rose-500/40'
                : 'bg-emerald-950/30 border-emerald-800/60'
            }`}>
              <div className="flex items-center justify-between mb-1 font-bold text-slate-300">
                <span>4. Pipeline Gate</span>
                <span className="text-[10px] font-mono">
                  {results ? `${results.execution_time_ms}ms total` : 'Ready'}
                </span>
              </div>
              <p className={`font-bold ${
                results?.pipeline_decision?.status === 'HUMAN_REVIEW_REQUIRED'
                  ? 'text-rose-300'
                  : 'text-emerald-300'
              }`}>
                {results ? results.pipeline_decision?.status : 'Decision Output'}
              </p>
              <p className="text-[11px] text-slate-400 mt-1 truncate">
                {results
                  ? results.pipeline_decision?.can_auto_resolve
                    ? 'Routine Auto-Triage'
                    : 'Mandatory Human Gate'
                  : 'Next municipal state'}
              </p>
            </div>
          </div>
        </div>

        {/* View Switcher Tabs */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-6">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('agents')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === 'agents'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-slate-900 text-slate-400 hover:text-white'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              Agent 2 & 3 Side-by-Side View
            </button>
            <button
              onClick={() => setActiveTab('cot')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === 'cot'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-slate-900 text-slate-400 hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Chain of Thought (CoT) Pipeline
            </button>
            <button
              onClick={() => setActiveTab('json')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === 'json'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-slate-900 text-slate-400 hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Raw Telemetry JSON
            </button>
          </div>

          {results && (
            <div className="flex flex-wrap items-center gap-3">
              {results.agent_1_intake && (
                <span
                  className={`px-2.5 py-1 rounded-md text-xs font-bold border ${
                    !results.agent_1_intake.is_mock && !results.agent_1_intake.ai_failed
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                      : results.agent_1_intake.ai_failed || results.agent_1_intake.model_invalid
                      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                  }`}
                >
                  {!results.agent_1_intake.is_mock ? 'Live Gemini' : 'MockAiProvider'} · {results.agent_1_intake.model_used}
                </span>
              )}
              <div className="text-xs text-slate-400 flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-indigo-400" />
                Total Execution Time: <span className="font-bold text-slate-200">{results.execution_time_ms} ms</span>
              </div>
            </div>
          )}
        </div>

        {results?.agent_1_intake?.ai_failed && results.agent_1_intake.fallback_reason && (
          <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-2.5 text-xs text-rose-200">
            <strong>AI Provider Warning (Routed to Human Review):</strong> {results.agent_1_intake.fallback_reason}
          </div>
        )}

        {/* TAB 1: SIDE-BY-SIDE AGENTS VIEW */}
        {activeTab === 'agents' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* ---------------- AGENT 2: SAFETY & POLICY AGENT ---------------- */}
            <div className="bg-slate-900 border border-amber-900/40 rounded-xl p-5 shadow-xl flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 font-black">
                    A2
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-white flex items-center gap-1.5">
                      Agent 2: Safety & Policy Agent
                      <span className="px-2 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30 font-semibold">
                        Master Gatekeeper
                      </span>
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Evaluates against <span className="text-slate-300 font-mono">grievance_category_master.csv</span> (30 rows)
                    </p>
                  </div>
                </div>

                <div className={`px-2.5 py-1 rounded text-xs font-bold border ${
                  results?.agent_2_policy?.sensitive_case
                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 animate-pulse'
                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                }`}>
                  {results?.agent_2_policy?.sensitive_case ? '🛡️ SENSITIVE CASE' : '✅ ROUTINE CASE'}
                </div>
              </div>

              {results ? (
                <div className="space-y-4 flex-1">
                  {/* Dynamic Confidence Threshold Slider (UPGRADE 2) */}
                  <div className="bg-slate-950 p-3.5 rounded-lg border border-slate-800">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                        <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
                        Dynamic Confidence Threshold Slider (HackFusion Rule 7):
                      </span>
                      <span className="px-2 py-0.5 rounded text-xs font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        Active Gate: {Math.round(confidenceThreshold * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.60"
                      max="0.99"
                      step="0.05"
                      value={confidenceThreshold}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setConfidenceThreshold(val);
                        executePipeline(inputText, location, activePresetObj?.categoryCode, val);
                      }}
                      className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                    />
                    <div className="flex justify-between text-[10px] text-slate-500 mt-1">
                      <span>60% (Permissive)</span>
                      <span className="text-amber-400 font-semibold">85% (Statutory Standard)</span>
                      <span>99% (Strict Human Gate)</span>
                    </div>

                    {results.agent_2_policy?.confidence_gate_triggered && (
                      <div className="mt-2 text-[10px] text-amber-300 bg-amber-950/40 p-1.5 rounded border border-amber-800/40">
                        ⚠️ Intake confidence ({Math.round((results.agent_1_intake?.confidence || 0) * 100)}%) is below active threshold ({Math.round(confidenceThreshold * 100)}%). Case routed to Human Review!
                      </div>
                    )}
                  </div>

                  {/* Matched Policy Master Row Card */}
                  <div className="bg-slate-950 p-4 rounded-lg border border-slate-800">
                    <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">
                      Matched Category Master Row (Source of Truth):
                    </p>
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="text-slate-500 block text-[11px]">Category / Subcategory:</span>
                        <span className="font-semibold text-slate-200">
                          {results.agent_2_policy?.category_master_row?.subcategory || results.agent_1_intake?.subcategory || 'General'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[11px]">Responsible Dept:</span>
                        <span className="font-semibold text-indigo-300">
                          {results.agent_2_policy?.department_name} ({results.agent_2_policy?.department_code})
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[11px]">Charter SLA Limit:</span>
                        <span className="font-semibold text-amber-300">
                          {results.agent_2_policy?.default_sla_hours} hours ({Math.round(results.agent_2_policy?.default_sla_hours / 24)} days)
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[11px]">Charter Priority:</span>
                        <span className="font-semibold text-slate-200">
                          {results.agent_2_policy?.priority}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Policy Flag Matrix (The Golden Rules) */}
                  <div className="bg-slate-950 p-4 rounded-lg border border-slate-800">
                    <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-3">
                      Statutory Policy Flags Evaluation:
                    </p>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                        <span className="text-slate-400 block text-[11px]">Sensitive Flag:</span>
                        <span className={`font-bold ${results.agent_2_policy?.sensitive_case ? 'text-rose-400' : 'text-slate-300'}`}>
                          {results.agent_2_policy?.sensitive_case ? '⚠️ TRUE (Sensitive)' : 'FALSE (Routine)'}
                        </span>
                      </div>

                      <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                        <span className="text-slate-400 block text-[11px]">Whistleblower Shield:</span>
                        <span className={`font-bold ${results.agent_2_policy?.identity_protection_required ? 'text-purple-400' : 'text-slate-400'}`}>
                          {results.agent_2_policy?.identity_protection_required ? '🔒 ACTIVE (Identity Masked)' : 'Standard'}
                        </span>
                      </div>

                      <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                        <span className="text-slate-400 block text-[11px]">Auto-Resolution:</span>
                        <span className={`font-bold ${!results.agent_2_policy?.mandatory_human_review ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {!results.agent_2_policy?.mandatory_human_review ? 'ALLOWED' : '⛔ STRICTLY FORBIDDEN'}
                        </span>
                      </div>

                      <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                        <span className="text-slate-400 block text-[11px]">Assigned Initial State:</span>
                        <span className={`font-bold ${
                          results.agent_2_policy?.suggested_initial_status === 'HUMAN_REVIEW_REQUIRED'
                            ? 'text-rose-400'
                            : 'text-indigo-400'
                        }`}>
                          {results.agent_2_policy?.suggested_initial_status}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Applied Rules Badges */}
                  <div>
                    <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">
                      Applied Rule Audit Trail ({results.agent_2_policy?.applicable_rules?.length || 0}):
                    </p>
                    <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                      {results.agent_2_policy?.applicable_rules?.map((rule: string, i: number) => (
                        <div key={i} className="text-[11px] px-2.5 py-1.5 rounded bg-slate-950 border border-slate-800 text-slate-300 font-mono flex items-start gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                          <span>{rule}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Golden Rule Callout */}
                  {results.agent_2_policy?.sensitive_case && (
                    <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-800/60 text-xs text-rose-200 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold">HackFusion Safety Gate Enforced:</span> This case cannot be auto-resolved or closed by field staff. It requires an independent physical panchnama and digital sign-off from a Senior Officer / Addl. Commissioner.
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center py-12 text-slate-500 text-sm flex-1 flex flex-col items-center justify-center">
                  <RefreshCw className="w-8 h-8 animate-spin text-slate-600 mb-2" />
                  Loading Agent 2 Evaluation...
                </div>
              )}
            </div>

            {/* ---------------- AGENT 3: CASE MEMORY & SEMANTIC RAG ---------------- */}
            <div className="bg-slate-900 border border-emerald-900/40 rounded-xl p-5 shadow-xl flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 font-black">
                    A3
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-white flex items-center gap-1.5">
                      Agent 3: Case Memory Semantic RAG
                      <span className="px-2 py-0.5 rounded text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-semibold">
                        {results?.agent_3_rag?.retrieval_mode === 'DENSE_SQLITE_COSINE'
                          ? `DENSE VECTOR (${results.agent_3_rag.embedding_model})`
                          : 'SPARSE_FALLBACK'}
                      </span>
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      {results?.agent_3_rag?.retrieval_mode === 'DENSE_SQLITE_COSINE'
                        ? `SQLite persistent dense cosine search (${results.agent_3_rag.vector_store_backend})`
                        : `Scanned 800 records (${results?.agent_3_rag?.fallback_reason || 'SPARSE_FALLBACK active'})`}
                    </p>
                  </div>
                </div>

                <div className="px-2.5 py-1 rounded text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                  Avg Time: {results?.agent_3_rag?.avg_resolution_hours || 0} hrs
                </div>
              </div>

              {results ? (
                <div className="space-y-4 flex-1">
                  {/* Synthesized Field SOP Recommendation Card (UPGRADE 1) */}
                  {results.agent_3_rag?.synthesized_sop && (
                    <div className="bg-gradient-to-br from-emerald-950/40 via-slate-950 to-slate-950 p-3.5 rounded-lg border border-emerald-800/60 shadow-md">
                      <div className="flex items-center justify-between pb-2 border-b border-emerald-900/50 mb-2">
                        <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5 uppercase tracking-wider">
                          <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                          Agent 3 Synthesized Field SOP Plan
                        </span>
                        <span className="text-[11px] font-mono text-emerald-400 font-bold">
                          Est: ₹{results.agent_3_rag.synthesized_sop.estimated_cost_inr.toLocaleString()}
                        </span>
                      </div>

                      <p className="text-xs text-slate-200 font-semibold mb-2">
                        {results.agent_3_rag.synthesized_sop.recommended_action}
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-300 bg-slate-900/90 p-2.5 rounded border border-slate-800">
                        <div>
                          <span className="text-slate-500 block text-[10px] font-bold">Recommended Equipment:</span>
                          <span className="font-medium text-emerald-400">{results.agent_3_rag.synthesized_sop.recommended_equipment}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[10px] font-bold">Required Materials:</span>
                          <span className="font-medium text-slate-300">{results.agent_3_rag.synthesized_sop.recommended_materials}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[10px] font-bold">Estimated Work Duration:</span>
                          <span className="font-semibold text-amber-300">{results.agent_3_rag.synthesized_sop.estimated_duration_hours} hours</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[10px] font-bold">Panchnama Requirement:</span>
                          <span className={`font-semibold ${results.agent_3_rag.synthesized_sop.panchnama_required ? 'text-rose-400' : 'text-slate-400'}`}>
                            {results.agent_3_rag.synthesized_sop.panchnama_required ? '⚠️ Mandatory Site Panchnama' : 'Standard Routine Inspection'}
                          </span>
                        </div>
                      </div>

                      {results.agent_3_rag.synthesized_sop.approval_gate_warning && (
                        <div className="mt-2.5 p-2 rounded bg-amber-950/40 border border-amber-800/60 text-[10px] text-amber-300 flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                          <span>{results.agent_3_rag.synthesized_sop.approval_gate_reason}</span>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-400 uppercase tracking-wider text-[11px]">
                      Top 3 Historical Precedents:
                    </span>
                    <button
                      onClick={() => setShowBreakdown(!showBreakdown)}
                      className="text-[10px] text-emerald-400 hover:text-emerald-300 font-semibold flex items-center gap-1"
                    >
                      <span>Explainable Scoring Breakdown</span>
                      {showBreakdown ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>
                  </div>

                  {results.agent_3_rag?.precedents?.map((p: Precedent, idx: number) => {
                    const matchPercent = Math.round(p.similarity_score * 100);
                    return (
                      <div
                        key={p.case_id || idx}
                        className="bg-slate-950 p-3.5 rounded-lg border border-slate-800 hover:border-emerald-700/60 transition"
                      >
                        <div className="flex items-start justify-between gap-2 mb-1.5">
                          <div>
                            <span className="text-xs font-bold text-emerald-400 font-mono mr-2">
                              #{idx + 1} {p.case_id}
                            </span>
                            <span className="text-xs font-medium text-slate-300">
                              {p.category}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[11px] font-bold text-emerald-300">
                              {matchPercent}%
                            </span>
                            <div className="w-16 h-2 bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-emerald-500 rounded-full"
                                style={{ width: `${matchPercent}%` }}
                              ></div>
                            </div>
                          </div>
                        </div>

                        <p className="text-[11px] text-slate-400 line-clamp-1 italic mb-2">
                          "{p.original_issue}"
                        </p>

                        <div className="bg-slate-900 p-2.5 rounded border border-slate-800 text-[11px] space-y-1">
                          <div className="text-slate-300 font-medium flex items-start gap-1.5">
                            <span className="text-emerald-400 font-bold shrink-0">Action:</span>
                            <span className="line-clamp-2">{p.previous_resolution}</span>
                          </div>
                          <div className="flex items-center justify-between text-slate-400 pt-1 text-[10px] border-t border-slate-800">
                            <span>Locality: {p.location_zone}</span>
                            <span className="text-amber-400 font-medium">
                              Resolution Time: {p.previous_resolution_time_hours} hrs
                            </span>
                          </div>

                          {/* UPGRADE 3: Explainable Similarity Breakdown */}
                          {showBreakdown && p.similarity_breakdown && (
                            <div className="grid grid-cols-3 gap-1 pt-1.5 mt-1 border-t border-slate-800 text-[10px] text-slate-400 font-mono">
                              <div>
                                <span className="text-slate-500 block">Category:</span>
                                <span className="text-emerald-400 font-semibold">{p.similarity_breakdown.category_match_pct}%</span>
                              </div>
                              <div>
                                <span className="text-slate-500 block">Locality:</span>
                                <span className="text-indigo-400 font-semibold">{p.similarity_breakdown.locality_match_pct}%</span>
                              </div>
                              <div>
                                <span className="text-slate-500 block">Keywords:</span>
                                <span className="text-amber-400 font-semibold">{p.similarity_breakdown.keyword_overlap_pct}%</span>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Mandatory HackFusion Disclaimer */}
                  <div className="p-2.5 rounded-lg bg-emerald-950/30 border border-emerald-800/40 text-[11px] text-emerald-300/90 flex items-start gap-2 mt-auto">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold">HackFusion Mandatory RAG Guideline:</span> "{results.agent_3_rag?.disclaimer}"
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center py-12 text-slate-500 text-sm flex-1 flex flex-col items-center justify-center">
                  <RefreshCw className="w-8 h-8 animate-spin text-slate-600 mb-2" />
                  Loading Agent 3 Precedents...
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: CHAIN OF THOUGHT (COT) VIEW */}
        {activeTab === 'cot' && (
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 shadow-xl">
            <h2 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-400" />
              Full Agentic Chain of Thought (CoT) Logs for Evaluators
            </h2>
            <div className="space-y-4">
              {results?.chain_of_thought?.map((cot: any, i: number) => (
                <div key={i} className="bg-slate-950 p-4 rounded-lg border border-slate-800">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-800 mb-2">
                    <span className="text-xs font-bold text-indigo-300 font-mono">
                      Step {i + 1}: {cot.agent}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-slate-400">{cot.durationMs}ms</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        {cot.status}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-200 mb-2">{cot.summary}</p>
                  <pre className="bg-slate-900 p-2.5 rounded text-[11px] font-mono text-slate-400 overflow-x-auto">
                    {JSON.stringify(cot.details, null, 2)}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: RAW JSON TELEMETRY */}
        {activeTab === 'json' && (
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 shadow-xl">
            <h2 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
              <FileText className="w-4 h-4 text-indigo-400" />
              Raw Multi-Agent Telemetry Payload
            </h2>
            <pre className="bg-slate-950 p-4 rounded-lg border border-slate-800 text-xs font-mono text-emerald-400 overflow-x-auto max-h-[600px]">
              {JSON.stringify(results, null, 2)}
            </pre>
          </div>
        )}
      </div>
      </div>
      </AccessGate>
    </AdminShell>
  );
}
