'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import AdminShell from '@/components/AdminShell';
import ExplainabilityPanel from '@/components/ExplainabilityPanel';
import { AccessGate } from '@/components/pages/admin/shared';
import {
  Layers,
  Search,
  Shield,
  Eye,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ArrowRight,
  Bot,
  RefreshCw,
  ExternalLink,
  Copy,
  Lock,
  Download,
  Filter,
  Activity,
  Sparkles,
} from 'lucide-react';

interface TraceSummary {
  id: string;
  complaint_id: string;
  category: string;
  description: string;
  status: string;
  urgency: string;
  sensitive_flag: boolean;
  confidence_score: number | null;
  created_at: string;
  department: { name: string; code: string };
  events_count: number;
}

export default function GlobalTraceHubPage() {
  const [complaints, setComplaints] = useState<TraceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState<'ALL' | 'SENSITIVE' | 'ROUTINE' | 'CLUSTERED'>('ALL');
  const [selectedCaseId, setSelectedCaseId] = useState<string>('MH-MC-2026-DEMO-01');
  const [activeTracePackage, setActiveTracePackage] = useState<any>(null);
  const [loadingTrace, setLoadingTrace] = useState(false);
  const [viewMode, setViewMode] = useState<'PUBLIC_MASKED' | 'OFFICER' | 'ADMIN'>('PUBLIC_MASKED');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    async function loadComplaints() {
      try {
        const res = await fetch('/api/complaints?limit=25');
        if (res.ok) {
          const data = await res.json();
          setComplaints(data.complaints || []);
        }
      } catch (e) {
        console.error('Failed to load trace list:', e);
      } finally {
        setLoading(false);
      }
    }
    loadComplaints();
  }, []);

  useEffect(() => {
    if (selectedCaseId) {
      loadDetailedTrace(selectedCaseId, viewMode);
    }
  }, [selectedCaseId, viewMode]);

  const loadDetailedTrace = async (id: string, view: string) => {
    setLoadingTrace(true);
    try {
      const res = await fetch(`/api/complaints/${encodeURIComponent(id)}/trace?view=${view}`);
      if (res.ok) {
        const data = await res.json();
        setActiveTracePackage(data.audit);
      } else {
        console.warn('Trace not found for id:', id);
      }
    } catch (e) {
      console.error('Trace fetch error:', e);
    } finally {
      setLoadingTrace(false);
    }
  };

  const handleCopyLink = () => {
    if (typeof window !== 'undefined') {
      navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const filtered = complaints.filter((c) => {
    const matchesSearch =
      c.complaint_id.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.category.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.description.toLowerCase().includes(searchTerm.toLowerCase());

    if (!matchesSearch) return false;

    if (filterType === 'SENSITIVE') return c.sensitive_flag;
    if (filterType === 'ROUTINE') return !c.sensitive_flag && (c.confidence_score || 0) >= 0.85;
    if (filterType === 'CLUSTERED') return c.complaint_id.includes('DEMO-03') || c.complaint_id.includes('INC');

    return true;
  });

  return (
    <AdminShell>
      <AccessGate module="trace">
      <div className="bg-slate-950 text-slate-100 rounded-2xl overflow-hidden pb-12 border border-slate-800">
      {/* Header */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 border-b border-indigo-900/40 py-8 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-xs font-semibold mb-2">
              <Activity className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
              Live Observability & Agentic Trace Log Hub
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              JanSahayak Agentic Observability Platform
            </h1>
            <p className="text-sm text-slate-300 mt-1 max-w-3xl">
              Mandatory HackFusion 4.0 Traceability Pipeline: <span className="text-indigo-300 font-mono text-xs">Intake (NLU) ➔ Vector RAG ➔ Policy Gate ➔ Decision ➔ Webhook / Action</span> with public PII redaction and full Chain of Thought (CoT).
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow transition"
            >
              <Copy className="w-3.5 h-3.5" />
              {copied ? 'Copied Public Link!' : 'Share Live Trace Link'}
            </button>
            <Link
              href="/agents"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium border border-slate-700 transition"
            >
              <Bot className="w-3.5 h-3.5 text-amber-400" />
              Agent 2 & 3 Studio
            </Link>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 mt-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Complaint Stream (4 cols) */}
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-xl">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-indigo-400" />
                  Live Redressal Stream
                </h2>
                <span className="text-[11px] text-slate-400">{filtered.length} active tickets</span>
              </div>

              {/* Search Bar */}
              <div className="relative mb-3">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Filter by token, category..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              {/* Filter Pills */}
              <div className="flex flex-wrap gap-1.5 mb-3">
                {[
                  { key: 'ALL', label: 'All Cases' },
                  { key: 'ROUTINE', label: 'Routine (A1/A3)' },
                  { key: 'SENSITIVE', label: 'Sensitive (A2 Gate)' },
                  { key: 'CLUSTERED', label: 'Clustered' },
                ].map((f) => (
                  <button
                    key={f.key}
                    onClick={() => setFilterType(f.key as any)}
                    className={`px-2 py-1 rounded text-[10px] font-semibold transition ${
                      filterType === f.key
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Complaint List */}
              <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
                {loading ? (
                  <div className="text-center py-8 text-xs text-slate-500">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-slate-600" />
                    Loading Live Stream...
                  </div>
                ) : filtered.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-500">No matching grievances found</div>
                ) : (
                  filtered.map((item) => {
                    const isSelected = selectedCaseId === item.complaint_id;
                    return (
                      <div
                        key={item.id}
                        onClick={() => setSelectedCaseId(item.complaint_id)}
                        className={`p-3 rounded-lg border cursor-pointer transition text-left ${
                          isSelected
                            ? 'bg-indigo-950/60 border-indigo-500/80 ring-1 ring-indigo-500'
                            : 'bg-slate-950 hover:bg-slate-900 border-slate-800/80'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-mono text-[11px] font-bold text-indigo-300">
                            {item.complaint_id}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            item.sensitive_flag
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                              : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          }`}>
                            {item.sensitive_flag ? 'SENSITIVE' : 'ROUTINE'}
                          </span>
                        </div>

                        <p className="text-xs text-slate-300 font-medium line-clamp-1">
                          {item.category}
                        </p>
                        <p className="text-[11px] text-slate-400 line-clamp-1 italic mt-0.5">
                          "{item.description}"
                        </p>

                        <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-slate-800/60 text-[10px] text-slate-400">
                          <span>{item.department?.code}</span>
                          <span className="text-slate-300 font-mono">
                            Conf: {item.confidence_score ? `${Math.round(item.confidence_score * 100)}%` : '92%'}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Detailed Observability Trace (8 cols) */}
          <div className="lg:col-span-8 space-y-4">
            {/* Audience View Bar */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
                  Active Trace Token: <span className="text-indigo-400 font-mono">{selectedCaseId}</span>
                </span>
                <span className="text-[11px] text-slate-400">
                  Select view audience mode to verify compliance and PII masking:
                </span>
              </div>

              <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800">
                {[
                  { key: 'PUBLIC_MASKED', label: 'Public Masked (PII Shield)', icon: Lock },
                  { key: 'OFFICER', label: 'Officer View', icon: Eye },
                  { key: 'ADMIN', label: 'Admin Audit', icon: Shield },
                ].map((mode) => {
                  const Icon = mode.icon;
                  return (
                    <button
                      key={mode.key}
                      onClick={() => setViewMode(mode.key as any)}
                      className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 transition ${
                        viewMode === mode.key
                          ? 'bg-indigo-600 text-white font-bold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {mode.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Trace Steps Card */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 shadow-xl">
              {loadingTrace ? (
                <div className="text-center py-16 text-slate-400 text-sm">
                  <RefreshCw className="w-8 h-8 animate-spin mx-auto mb-2 text-indigo-400" />
                  Generating Real-Time Observability Trace...
                </div>
              ) : activeTracePackage ? (
                <div>
                  {/* Case Summary Header */}
                  <div className="bg-slate-950 p-4 rounded-lg border border-slate-800 mb-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-800 mb-2.5">
                      <div>
                        <span className="text-xs font-mono font-bold text-indigo-400">
                          {activeTracePackage.case_id}
                        </span>
                        <h3 className="text-sm font-bold text-white mt-0.5">
                          {activeTracePackage.department_selected?.name} ({activeTracePackage.department_selected?.code})
                        </h3>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-400">Complainant:</span>
                        <span className="text-xs font-mono font-bold text-amber-300 bg-amber-950/40 px-2 py-0.5 rounded border border-amber-800/40">
                          {activeTracePackage.citizen_profile?.name || 'R**** P****'}
                        </span>
                      </div>
                    </div>

                    <p className="text-xs text-slate-300 italic">
                      "{activeTracePackage.original_complaint}"
                    </p>
                  </div>

                  {/* Flowchart Diagram Badge */}
                  <div className="mb-6 p-3 rounded-lg bg-indigo-950/30 border border-indigo-900/50 flex items-center justify-between text-xs text-indigo-300">
                    <span className="font-semibold flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-indigo-400" />
                      HackFusion Standard Agentic Trace Execution:
                    </span>
                    <span className="font-mono text-[11px] text-slate-300">
                      Intake ➔ RAG Precedents ➔ Policy Gate ➔ Decision ➔ Action
                    </span>
                  </div>

                  {/* T10 Explainability Panel */}
                  <ExplainabilityPanel
                    explainability={activeTracePackage.explainability}
                    viewMode={activeTracePackage.view_mode || viewMode}
                    variant="dark"
                  />

                  {/* Step Timeline */}
                  <div className="space-y-4">
                    <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">
                      Linear Step-by-Step Decision Trace:
                    </h4>

                    {activeTracePackage.decision_trace?.map((step: any, idx: number) => {
                      const isHumanGate = step.step === 'HUMAN_REVIEW' || step.human_review_required;
                      const isPolicy = step.step === 'POLICY_CHECK';
                      const isRag = step.step === 'RAG_MEMORY_RETRIEVAL';

                      return (
                        <div
                          key={idx}
                          className={`p-4 rounded-lg border transition ${
                            isHumanGate
                              ? 'bg-rose-950/20 border-rose-800/50'
                              : isPolicy
                              ? 'bg-amber-950/10 border-amber-800/40'
                              : isRag
                              ? 'bg-emerald-950/10 border-emerald-800/40'
                              : 'bg-slate-950 border-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between pb-2 border-b border-slate-800/60 mb-2">
                            <div className="flex items-center gap-2">
                              <span className="w-5 h-5 rounded-full bg-slate-800 flex items-center justify-center text-[10px] font-bold text-indigo-300">
                                {idx + 1}
                              </span>
                              <span className="text-xs font-bold text-slate-200 font-mono">
                                {step.step}
                              </span>
                              {step.policy_rule && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-amber-300 font-mono">
                                  {step.policy_rule}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 text-[11px]">
                              {typeof step.confidence === 'number' && (
                                <span className="font-mono text-emerald-400">
                                  Confidence: {Math.round(step.confidence * 100)}%
                                </span>
                              )}
                              <span className="text-slate-500 font-mono text-[10px]">
                                {new Date(step.timestamp).toLocaleTimeString()}
                              </span>
                            </div>
                          </div>

                          <p className="text-xs text-slate-300 mb-1.5 font-medium">
                            {step.input_summary}
                          </p>
                          <div className="bg-slate-900/90 p-2.5 rounded border border-slate-800/80 text-xs text-slate-200 flex items-start gap-2">
                            <ArrowRight className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
                            <span>{step.result}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="text-center py-16 text-slate-500 text-xs">
                  Select a grievance from the left to inspect its live decision trace.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      </div>
      </AccessGate>
    </AdminShell>
  );
}

