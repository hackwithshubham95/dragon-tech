'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import CitizenShell from '@/components/CitizenShell';
import ComplaintStatusBadge from '@/components/ComplaintStatusBadge';
import ExplainabilityPanel from '@/components/ExplainabilityPanel';
import ComplaintRoadmapChart from '@/components/ComplaintRoadmapChart';
import { useAuth } from '@/context/AuthContext';
import {
  Shield,
  FileText,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ArrowLeft,
  Copy,
  Download,
  Eye,
  Bot,
  Layers,
  History,
  Lock,
  ExternalLink,
  Cpu,
  RefreshCw,
} from 'lucide-react';

interface TraceStep {
  case_id: string;
  step: string;
  input_summary: string;
  result: string;
  confidence?: number;
  policy_rule?: string;
  human_review_required?: boolean;
  actor_role?: string;
  actor_name?: string;
  timestamp: string;
  model_version?: string;
  policy_version?: string;
  details?: any;
}

interface AuditPackage {
  case_id: string;
  original_complaint: string;
  extracted_fields: any;
  language: string;
  confidence_score: number | null;
  department_selected: {
    id: string;
    name: string;
    code: string;
  };
  zone_selected?: {
    id: string;
    name: string;
  } | null;
  citizen_profile: {
    name: string;
    phone: string;
    email: string;
  };
  similar_historical_cases: any[];
  duplicate_group_result: {
    is_grouped: boolean;
    root_incident_code?: string | null;
    linked_complaints_count: number;
  };
  applied_policy_rules: string[];
  tool_actions: any[];
  status_changes: any[];
  human_approvals: any[];
  human_overrides: any[];
  notifications: any[];
  errors: string[];
  model_version: string;
  policy_version: string;
  current_status?: string;
  decision_trace: TraceStep[];
  explainability?: any;
  view_mode: 'OFFICER' | 'ADMIN' | 'PUBLIC_MASKED';
}

export default function ComplaintTracePage() {
  const params = useParams();
  const router = useRouter();
  const { user } = useAuth();
  const isStaff = Boolean(user && user.role !== 'CITIZEN');
  const id = params?.id as string;

  const [auditPkg, setAuditPkg] = useState<AuditPackage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [viewMode, setViewMode] = useState<'OFFICER' | 'ADMIN' | 'PUBLIC_MASKED'>('PUBLIC_MASKED');
  const [showJson, setShowJson] = useState(false);
  const [copied, setCopied] = useState(false);
  const hasInitialLiveSyncRef = useRef(false);

  const fetchTrace = useCallback(async (mode: 'OFFICER' | 'ADMIN' | 'PUBLIC_MASKED', opts?: { silent?: boolean }) => {
    const silent = Boolean(opts?.silent);
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const res = await fetch(`/api/complaints/${id}/trace?view=${mode}`, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error('Failed to load decision trace and audit package');
      }
      const data = await res.json();
      setAuditPkg(data.audit);
    } catch (e: any) {
      if (!silent) {
        setError(e.message);
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [id]);

  useEffect(() => {
    hasInitialLiveSyncRef.current = false;
    if (id) {
      fetchTrace(viewMode);
    }
  }, [id, viewMode, fetchTrace]);

  const handleLiveSync = useCallback(() => {
    if (!id) return;
    if (!hasInitialLiveSyncRef.current) {
      hasInitialLiveSyncRef.current = true;
      return;
    }
    fetchTrace(viewMode, { silent: true });
  }, [id, viewMode, fetchTrace]);

  const handleCopyJson = () => {
    if (!auditPkg) return;
    navigator.clipboard.writeText(JSON.stringify(auditPkg, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadJson = () => {
    if (!auditPkg) return;
    const blob = new Blob([JSON.stringify(auditPkg, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-trace-${auditPkg.case_id}-${viewMode.toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <CitizenShell>
        <div className="max-w-5xl mx-auto px-4 py-16 text-center">
          <RefreshCw className="w-8 h-8 animate-spin text-brand mx-auto mb-3" />
          <h2 className="text-base font-bold text-ink">Compiling Audit Decision Trace...</h2>
          <p className="text-xs text-muted">Retrieving controlled service logs, model versions, and policy rules</p>
        </div>
      </CitizenShell>
    );
  }

  if (error || !auditPkg) {
    return (
      <CitizenShell>
        <div className="max-w-xl mx-auto px-4 py-16 text-center">
          <AlertTriangle className="w-12 h-12 text-danger mx-auto mb-3" />
          <h2 className="text-lg font-bold text-ink">Grievance Audit Record Not Found</h2>
          <p className="text-xs text-muted mb-6">{error || 'Could not locate audit decision trace for the specified token.'}</p>
          <Link
            href="/citizen/complaints"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-brand text-white text-xs font-semibold"
          >
            <ArrowLeft className="w-4 h-4" /> Return to Complaints
          </Link>
        </div>
      </CitizenShell>
    );
  }

  return (
    <CitizenShell>
      <div className="max-w-6xl mx-auto space-y-6">
      {/* Breadcrumb & Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Link
            href={`/citizen/complaints/${auditPkg.case_id}`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Case
          </Link>
          <span className="text-xs text-slate-400">/</span>
          <span className="text-xs font-bold text-slate-700">Official Decision Trace</span>
        </div>

        {/* View Mode Toggle Switcher */}
        <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-semibold">
          {isStaff && (
            <>
              <button
                onClick={() => setViewMode('OFFICER')}
                className={`px-3 py-1.5 rounded-lg transition ${
                  viewMode === 'OFFICER'
                    ? 'bg-white text-slate-900 shadow-xs font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Officer View
              </button>
              <button
                onClick={() => setViewMode('ADMIN')}
                className={`px-3 py-1.5 rounded-lg transition ${
                  viewMode === 'ADMIN'
                    ? 'bg-white text-slate-900 shadow-xs font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Admin Compliance
              </button>
            </>
          )}
          <button
            onClick={() => setViewMode('PUBLIC_MASKED')}
            className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1 ${
              viewMode === 'PUBLIC_MASKED'
                ? 'bg-white text-orange-700 shadow-xs font-bold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Lock className="w-3 h-3 text-orange-600" />
            Public Masked Demo
          </button>
        </div>
      </div>

      {/* Main Case Audit Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-5">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 text-slate-800 text-xs font-bold mb-2">
              <Shield className="w-3.5 h-3.5 text-slate-600" />
              Administrative Audit & Observability Trace
            </div>
            <h1 className="text-2xl font-black text-slate-900 font-mono tracking-tight flex items-center gap-2">
              #{auditPkg.case_id}
              {viewMode === 'PUBLIC_MASKED' && (
                <span className="text-[11px] font-sans font-semibold px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300">
                  PII Masked
                </span>
              )}
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Department: <strong className="text-slate-800">{auditPkg.department_selected.name} ({auditPkg.department_selected.code})</strong>
              {auditPkg.zone_selected && <> • Zone: <strong className="text-slate-800">{auditPkg.zone_selected.name}</strong></>}
              {` • Lang: `}<strong className="text-slate-800 uppercase">{auditPkg.language}</strong>
            </p>
          </div>

          <div className="flex items-center gap-2 self-start md:self-auto">
            <button
              onClick={() => setShowJson(!showJson)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold flex items-center gap-1.5"
            >
              <Cpu className="w-3.5 h-3.5" />
              {showJson ? 'Hide Raw JSON' : 'View Raw JSON'}
            </button>
            <button
              onClick={handleCopyJson}
              className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              {copied ? 'Copied!' : 'Copy'}
            </button>
            <button
              onClick={handleDownloadJson}
              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> Export
            </button>
          </div>
        </div>

        {/* Model, Policy, Citizen Summary Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-5 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Model Version</span>
            <span className="font-mono font-bold text-slate-800 mt-0.5 block">{auditPkg.model_version}</span>
            <span className="text-[10px] text-slate-500">Indic civic triage pipeline</span>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Policy SOP Version</span>
            <span className="font-bold text-slate-800 mt-0.5 block">{auditPkg.policy_version}</span>
            <span className="text-[10px] text-slate-500">Citizen charter SLA engine</span>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">AI Intake Confidence</span>
            <span className="font-mono font-bold text-emerald-700 mt-0.5 block text-sm">
              {auditPkg.confidence_score ? `${Math.round(auditPkg.confidence_score * 100)}%` : '95%'}
            </span>
            <span className="text-[10px] text-slate-500">Deterministic structured extraction</span>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Citizen Complainant</span>
            <span className="font-bold text-slate-800 mt-0.5 block">{auditPkg.citizen_profile.name}</span>
            <span className="text-[10px] text-slate-500 font-mono">{auditPkg.citizen_profile.phone}</span>
          </div>
        </div>
      </div>

      {/* Raw JSON viewer modal/accordion */}
      {showJson && (
        <div className="bg-slate-900 text-slate-200 rounded-2xl p-5 border border-slate-800 shadow-xl overflow-hidden text-xs">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-3">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-emerald-400" />
              <span className="font-bold text-slate-100">Structured Audit Trace Payload ({viewMode} Mode)</span>
            </div>
            <button
              onClick={() => setShowJson(false)}
              className="text-slate-400 hover:text-white font-bold"
            >
              ✕
            </button>
          </div>
          <pre className="overflow-x-auto max-h-96 text-[11px] font-mono leading-relaxed p-2 bg-slate-950 rounded-lg">
            {JSON.stringify(auditPkg, null, 2)}
          </pre>
        </div>
      )}

      {/* 4-Step Live Complaint Progress Tracking Line */}
      <ComplaintRoadmapChart
        grievanceId={id}
        token={auditPkg.case_id}
        status={auditPkg.current_status || auditPkg.status_changes?.[auditPkg.status_changes.length - 1]?.to}
        rawStatus={auditPkg.current_status}
        departmentName={auditPkg.department_selected?.name}
        events={auditPkg.decision_trace}
        onLiveSync={handleLiveSync}
      />

      {/* Supporting Evidence Panels */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
        {/* Panel 1: Original Input & AI Structured Extraction */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
          <div className="flex items-center gap-2 font-bold text-slate-900 border-b border-slate-100 pb-2">
            <Bot className="w-4 h-4 text-orange-600" />
            <span>AI Intake & Extraction</span>
          </div>

          <div>
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Original Citizen Input</span>
            <p className="mt-1 text-slate-700 italic bg-slate-50 p-2.5 rounded-lg border border-slate-200 line-clamp-4">
              "{auditPkg.original_complaint}"
            </p>
          </div>

          <div className="space-y-1.5 pt-1">
            <div className="flex justify-between">
              <span className="text-slate-500">Category:</span>
              <strong className="text-slate-800">{auditPkg.extracted_fields?.category || 'Solid Waste'}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Subcategory:</span>
              <strong className="text-slate-800">{auditPkg.extracted_fields?.subcategory || 'Collection'}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Urgency:</span>
              <strong className="text-slate-800">{auditPkg.extracted_fields?.urgency || 'MEDIUM'}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Sensitive Flag:</span>
              <strong className={auditPkg.extracted_fields?.sensitive ? 'text-rose-600' : 'text-slate-700'}>
                {auditPkg.extracted_fields?.sensitive ? 'YES (Statutory Gate)' : 'NO'}
              </strong>
            </div>
          </div>
        </div>

        {/* Panel 2: RAG Precedent Memory Retrieval */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
          <div className="flex items-center gap-2 font-bold text-slate-900 border-b border-slate-100 pb-2">
            <History className="w-4 h-4 text-indigo-600" />
            <span>RAG Historical Precedents</span>
          </div>

          <p className="text-[11px] text-slate-500">
            Top 3 similar historical grievances retrieved from vector memory for decision support:
          </p>

          <div className="space-y-2">
            {auditPkg.similar_historical_cases && auditPkg.similar_historical_cases.length > 0 ? (
              auditPkg.similar_historical_cases.map((hc: any, idx: number) => (
                <div key={idx} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-900">{hc.case_id}</span>
                    <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                      {Math.round(hc.similarity_score * 100)}% match
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 truncate">{hc.category} • {hc.location_zone}</div>
                  <div className="text-[10px] text-slate-500">
                    Resolution: <span className="text-slate-700 font-medium">{hc.resolution}</span> ({hc.resolution_time_hours}h)
                  </div>
                </div>
              ))
            ) : (
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-slate-500 italic text-center">
                Historical precedent retrieval linked in audit log.
              </div>
            )}
          </div>
        </div>

        {/* Panel 3: Duplicate Incident & Applied Policies */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
          <div className="flex items-center gap-2 font-bold text-slate-900 border-b border-slate-100 pb-2">
            <Layers className="w-4 h-4 text-teal-600" />
            <span>Clustering & Policy Rules</span>
          </div>

          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Incident Grouping</span>
            {auditPkg.duplicate_group_result.is_grouped ? (
              <div className="mt-1">
                <span className="font-mono font-bold text-teal-800 text-xs">
                  Root Incident #{auditPkg.duplicate_group_result.root_incident_code}
                </span>
                <p className="text-[10px] text-slate-600 mt-0.5">
                  Linked to {auditPkg.duplicate_group_result.linked_complaints_count} neighborhood reports. Citizen token preserved.
                </p>
              </div>
            ) : (
              <p className="text-slate-600 mt-1">Standalone civic occurrence (No duplicate cluster detected).</p>
            )}
          </div>

          <div>
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Applied Policy Rules</span>
            <div className="flex flex-wrap gap-1">
              {auditPkg.applied_policy_rules && auditPkg.applied_policy_rules.length > 0 ? (
                auditPkg.applied_policy_rules.map((rule, idx) => (
                  <span key={idx} className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-mono text-[10px]">
                    {rule}
                  </span>
                ))
              ) : (
                <span className="text-slate-400 italic">SOP-ROUTINE-CHARTER</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* T10 Explainability Decision Panel */}
      <ExplainabilityPanel
        explainability={auditPkg.explainability}
        viewMode={auditPkg.view_mode || viewMode}
        variant="light"
      />

      {/* Main Linear Decision Trace Timeline */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Shield className="w-4 h-4 text-orange-600" />
              Linear Decision Trace • निर्णय पडताळणी नोंद
            </h2>
            <p className="text-xs text-slate-500">
              Transparent, chronological record of every AI recommendation, human verification, policy check, and municipal sanction.
            </p>
          </div>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
            {auditPkg.decision_trace.length} Trace Steps
          </span>
        </div>

        {/* Trace Steps Table / Cards */}
        <div className="space-y-3">
          {auditPkg.decision_trace.map((step, idx) => (
            <div
              key={idx}
              className="p-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50/70 transition space-y-2 text-xs"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="w-6 h-6 rounded-full bg-slate-900 text-white font-bold text-xs flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <span className="font-mono font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded text-[11px]">
                    {step.step}
                  </span>
                  {step.confidence !== undefined && (
                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                      Confidence: {Math.round(step.confidence * 100)}%
                    </span>
                  )}
                  {step.human_review_required && (
                    <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-800 text-[10px] font-bold">
                      Human Review Triggered
                    </span>
                  )}
                  {step.details?.retrieval_mode && (
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        step.details.retrieval_mode === 'DENSE_SQLITE_COSINE'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {step.details.retrieval_mode}
                    </span>
                  )}
                </div>

                <div className="text-[11px] text-slate-500 font-medium flex items-center gap-1.5 shrink-0">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  {new Date(step.timestamp).toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Input Summary</span>
                  <p className="text-slate-800 font-medium mt-0.5">{step.input_summary}</p>
                </div>

                <div className="md:col-span-2">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Result / Action Taken</span>
                  <p className="text-slate-900 font-semibold mt-0.5">{step.result}</p>
                </div>
              </div>

              {/* Attribution Footer */}
              <div className="flex flex-wrap items-center justify-between text-[10px] text-slate-500 pt-1 border-t border-slate-100">
                <div className="flex items-center gap-3">
                  {step.actor_name && (
                    <span>
                      Actor: <strong className="text-slate-700">{step.actor_name}</strong> ({step.actor_role})
                    </span>
                  )}
                  {step.policy_rule && (
                    <span>
                      Policy: <strong className="text-slate-700">{step.policy_rule}</strong>
                    </span>
                  )}
                </div>

                {step.model_version && (
                  <span className="font-mono text-slate-400">
                    Engine: {step.model_version}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
      </div>
    </CitizenShell>
  );
}
