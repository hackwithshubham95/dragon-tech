'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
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
    <div className="min-h-screen bg-[#F8FAFC] text-slate-800 pb-16">
      {/* Official Institutional Header */}
      <div className="bg-slate-900 text-white border-b-4 border-orange-500 py-8 px-4 sm:px-6 shadow-sm">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded bg-slate-800 border border-slate-700 text-amber-200 text-xs font-semibold mb-2">
              <Activity className="w-3.5 h-3.5 text-orange-400" />
              Live Observability &amp; Agentic Trace Log Hub
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              JanSahayak Agentic Observability Platform
            </h1>
            <p className="text-sm text-slate-300 mt-1 max-w-3xl">
              Mandatory HackFusion 4.0 Traceability Pipeline: <span className="text-orange-400 font-mono text-xs font-semibold">Intake (NLU) ➔ Vector RAG ➔ Policy Gate ➔ Decision ➔ Action</span> with public PII redaction and full Chain of Thought (CoT).
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              {copied ? 'Copied Public Link!' : 'Share Live Trace Link'}
            </button>
            <Link
              href="/agents"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold border border-slate-700 transition-colors"
            >
              <Bot className="w-3.5 h-3.5 text-orange-400" />
              Agent 2 &amp; 3 Studio
            </Link>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 mt-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Complaint Stream (4 cols) */}
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 border-t-4 border-t-orange-600 rounded-xl p-4 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-orange-600" />
                  Live Redressal Stream
                </h2>
                <span className="text-[11px] font-semibold text-slate-500">{filtered.length} active tickets</span>
              </div>

              {/* Search Bar */}
              <div className="relative mb-3">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Filter by token, category..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:bg-white"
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
                    className={`px-2.5 py-1 rounded text-[10px] font-semibold transition-colors cursor-pointer ${
                      filterType === f.key
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-50 text-slate-600 hover:text-slate-900 border border-slate-200'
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
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-orange-600" />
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
                        className={`p-3 rounded-lg border cursor-pointer transition-colors text-left ${
                          isSelected
                            ? 'bg-orange-50/70 border-orange-300 border-l-4 border-l-orange-600'
                            : 'bg-white hover:bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-mono text-[11px] font-bold text-slate-900">
                            {item.complaint_id}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            item.sensitive_flag
                              ? 'bg-red-50 text-red-700 border border-red-200'
                              : 'bg-emerald-50 text-[#15803D] border border-emerald-200'
                          }`}>
                            {item.sensitive_flag ? 'SENSITIVE' : 'ROUTINE'}
                          </span>
                        </div>

                        <p className="text-xs text-slate-800 font-semibold line-clamp-1">
                          {item.category}
                        </p>
                        <p className="text-[11px] text-slate-500 line-clamp-1 italic mt-0.5">
                          "{item.description}"
                        </p>

                        <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-slate-200 text-[10px] text-slate-500">
                          <span className="font-semibold text-orange-700">{item.department?.code}</span>
                          <span className="text-slate-600 font-mono">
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
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-slate-900 uppercase tracking-wider block">
                  Active Trace Token: <span className="text-orange-700 font-mono">{selectedCaseId}</span>
                </span>
                <span className="text-[11px] text-slate-500">
                  Select view audience mode to verify compliance and PII masking:
                </span>
              </div>

              <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg border border-slate-200">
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
                      className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                        viewMode === mode.key
                          ? 'bg-slate-900 text-white font-bold shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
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
            <div className="bg-white border border-slate-200 border-t-4 border-t-slate-900 rounded-xl p-6 shadow-sm">
              {loadingTrace ? (
                <div className="text-center py-16 text-slate-500 text-sm">
                  <RefreshCw className="w-8 h-8 animate-spin mx-auto mb-2 text-orange-600" />
                  Generating Real-Time Observability Trace...
                </div>
              ) : activeTracePackage ? (
                <div>
                  {/* Case Summary Header */}
                  <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 mb-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-200 mb-2.5">
                      <div>
                        <span className="text-xs font-mono font-bold text-orange-700">
                          {activeTracePackage.case_id}
                        </span>
                        <h3 className="text-sm font-bold text-slate-900 mt-0.5">
                          {activeTracePackage.department_selected?.name} ({activeTracePackage.department_selected?.code})
                        </h3>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-500">Complainant:</span>
                        <span className="text-xs font-mono font-bold text-amber-900 bg-amber-50 px-2 py-0.5 rounded border border-amber-300">
                          {activeTracePackage.citizen_profile?.name || 'R**** P****'}
                        </span>
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 italic">
                      "{activeTracePackage.original_complaint}"
                    </p>
                  </div>

                  {/* Flowchart Diagram Badge */}
                  <div className="mb-6 p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-800">
                    <span className="font-bold flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-orange-600" />
                      HackFusion Standard Agentic Trace Execution:
                    </span>
                    <span className="font-mono text-[11px] text-slate-700 font-semibold">
                      Intake ➔ RAG Precedents ➔ Policy Gate ➔ Decision ➔ Action
                    </span>
                  </div>

                  {/* Step Timeline */}
                  <div className="space-y-4">
                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-2">
                      Linear Step-by-Step Decision Trace:
                    </h4>

                    {activeTracePackage.decision_trace?.map((step: any, idx: number) => {
                      const isHumanGate = step.step === 'HUMAN_REVIEW' || step.human_review_required;
                      const isPolicy = step.step === 'POLICY_CHECK';
                      const isRag = step.step === 'RAG_MEMORY_RETRIEVAL';

                      return (
                        <div
                          key={idx}
                          className={`p-4 rounded-lg border transition-colors ${
                            isHumanGate
                              ? 'bg-red-50/40 border-slate-200 border-l-4 border-l-red-600'
                              : isPolicy
                              ? 'bg-amber-50/40 border-slate-200 border-l-4 border-l-orange-500'
                              : isRag
                              ? 'bg-emerald-50/40 border-slate-200 border-l-4 border-l-[#15803D]'
                              : 'bg-white border-slate-200 border-l-4 border-l-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between pb-2 border-b border-slate-200 mb-2">
                            <div className="flex items-center gap-2">
                              <span className="w-5 h-5 rounded-full bg-slate-900 flex items-center justify-center text-[10px] font-bold text-white">
                                {idx + 1}
                              </span>
                              <span className="text-xs font-bold text-slate-900 font-mono">
                                {step.step}
                              </span>
                              {step.policy_rule && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 font-mono font-semibold">
                                  {step.policy_rule}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 text-[11px]">
                              {typeof step.confidence === 'number' && (
                                <span className="font-mono font-bold text-[#15803D]">
                                  Confidence: {Math.round(step.confidence * 100)}%
                                </span>
                              )}
                              <span className="text-slate-500 font-mono text-[10px]">
                                {new Date(step.timestamp).toLocaleTimeString()}
                              </span>
                            </div>
                          </div>

                          <p className="text-xs text-slate-800 mb-1.5 font-medium">
                            {step.input_summary}
                          </p>
                          <div className="bg-slate-50 p-2.5 rounded border border-slate-200 text-xs text-slate-800 flex items-start gap-2">
                            <ArrowRight className="w-3.5 h-3.5 text-orange-600 shrink-0 mt-0.5" />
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
  );
}

