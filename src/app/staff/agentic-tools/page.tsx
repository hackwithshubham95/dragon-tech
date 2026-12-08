'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import ComplaintStatusBadge from '@/components/ComplaintStatusBadge';
import {
  Wrench,
  Bot,
  Zap,
  CheckCircle2,
  AlertTriangle,
  Play,
  RotateCcw,
  Globe,
  Database,
  UserCheck,
  Send,
  MessageSquare,
  Clock,
  ExternalLink,
  ChevronRight,
  Terminal,
  Activity,
  Shield,
  Smartphone,
  Mail,
  Copy,
  Check,
  GitMerge,
  TrendingUp,
  Filter,
  Flame,
  BellRing,
  Search,
} from 'lucide-react';

interface ToolLog {
  id: string;
  toolName: string;
  status: 'SUCCESS' | 'FAILED' | 'SIMULATED' | 'PENDING';
  inputPayload: any;
  outputPayload: any;
  timestamp: string;
  executionTimeMs: number;
  description: string;
  complaintToken?: string;
  rootIncidentId?: string | null;
  channel?: string;
  isSimulated?: boolean;
  errorMessage?: string | null;
}

export default function AgenticToolsPage() {
  const { user, switchRole } = useAuth();

  // Active Section View
  const [activeSection, setActiveSection] = useState<'ALL' | 'SEC04' | 'SEC05' | 'SEC06'>('ALL');

  // Global Filters
  const [departments, setDepartments] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [riskFilter, setRiskFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState<'ALL' | 'TODAY' | '7D' | '30D'>('ALL');
  const [execStatusFilter, setExecStatusFilter] = useState<'ALL' | 'SUCCESS' | 'SIMULATED' | 'FAILED'>('ALL');

  // Section 04 State (Duplicate Intelligence)
  const [dupData, setDupData] = useState<any>(null);
  const [dupLoading, setDupLoading] = useState(true);
  const [dupError, setDupError] = useState('');
  const [dupBusy, setDupBusy] = useState(false);

  // Section 05 State (Predictive Intelligence)
  const [slaData, setSlaData] = useState<any>(null);
  const [slaLoading, setSlaLoading] = useState(true);
  const [slaError, setSlaError] = useState('');
  const [monitoringBusy, setMonitoringBusy] = useState(false);

  // Section 06 State (Autonomous Execution — preserves original Card 06 state & UI)
  const [logs, setLogs] = useState<ToolLog[]>([]);
  const [metrics, setMetrics] = useState<any>({
    totalWebhooksDispatched: 0,
    totalNotificationsDelivered: 0,
    totalAutonomousAssignments: 0,
    totalPersistedToolLogs: 0,
    failedToolExecutions: 0,
    agentExecutionStatus: 'ONLINE / ACTIVE',
  });
  const [complaintsList, setComplaintsList] = useState<any[]>([]);
  const [targetComplaintId, setTargetComplaintId] = useState('');
  const [executingTool, setExecutingTool] = useState<string | null>(null);
  const [toolFeedback, setToolFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [selectedLog, setSelectedLog] = useState<ToolLog | null>(null);
  const [activePreview, setActivePreview] = useState<'WHATSAPP' | 'WEBHOOK'>('WHATSAPP');
  const [copied, setCopied] = useState(false);

  const isStaffAuthorized = user && user.role !== 'CITIZEN';

  const loadDepartmentsAndComplaints = useCallback(async () => {
    try {
      const [dRes, cRes] = await Promise.all([
        fetch('/api/departments'),
        fetch('/api/complaints?limit=40'),
      ]);
      if (dRes.ok) {
        const d = await dRes.json();
        setDepartments(d.departments || []);
      }
      if (cRes.ok) {
        const c = await cRes.json();
        const list = c.complaints || [];
        setComplaintsList(list);
        if (!targetComplaintId && list.length > 0) {
          const preferred =
            list.find((x: any) => ['REGISTERED', 'TRIAGED', 'ASSIGNED'].includes(x.status) && !x.sensitive_flag) ||
            list[0];
          setTargetComplaintId(preferred.complaint_id);
        }
      }
    } catch {}
  }, [targetComplaintId]);

  const fetchDuplicates = useCallback(async () => {
    setDupLoading(true);
    setDupError('');
    try {
      const q = deptFilter !== 'ALL' ? `?department_id=${encodeURIComponent(deptFilter)}` : '';
      const res = await fetch(`/api/duplicates${q}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load duplicate intelligence');
      setDupData(data);
    } catch (e: any) {
      setDupError(e.message || 'Failed to load duplicate intelligence');
    } finally {
      setDupLoading(false);
    }
  }, [deptFilter]);

  const fetchSlaRisks = useCallback(async () => {
    setSlaLoading(true);
    setSlaError('');
    try {
      const q = deptFilter !== 'ALL' ? `?department_id=${encodeURIComponent(deptFilter)}` : '';
      const res = await fetch(`/api/sla-risks${q}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load SLA risk intelligence');
      setSlaData(data);
    } catch (e: any) {
      setSlaError(e.message || 'Failed to load SLA risk intelligence');
    } finally {
      setSlaLoading(false);
    }
  }, [deptFilter]);

  const fetchLogs = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (execStatusFilter !== 'ALL') params.set('status', execStatusFilter);
      const res = await fetch(`/api/agent/tools/logs?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setLogs(data.logs || []);
        if (data.metrics) setMetrics(data.metrics);
        if (!selectedLog && data.logs?.length > 0) {
          setSelectedLog(data.logs[0]);
        }
      }
    } catch {}
  }, [execStatusFilter, selectedLog]);

  const refreshAll = useCallback(async () => {
    await Promise.all([fetchDuplicates(), fetchSlaRisks(), fetchLogs()]);
  }, [fetchDuplicates, fetchSlaRisks, fetchLogs]);

  useEffect(() => {
    loadDepartmentsAndComplaints();
  }, [loadDepartmentsAndComplaints]);

  useEffect(() => {
    refreshAll();
    const interval = setInterval(fetchLogs, 6000);
    return () => clearInterval(interval);
  }, [refreshAll, fetchLogs]);

  const matchesDateFilter = (isoOrDate: string | Date | undefined) => {
    if (dateFilter === 'ALL' || !isoOrDate) return true;
    const t = new Date(isoOrDate).getTime();
    const ageHours = (Date.now() - t) / (1000 * 3600);
    if (dateFilter === 'TODAY') return ageHours <= 24;
    if (dateFilter === '7D') return ageHours <= 24 * 7;
    if (dateFilter === '30D') return ageHours <= 24 * 30;
    return true;
  };

  // Agent 04 Actions
  const handleScanDuplicates = async () => {
    setDupBusy(true);
    setDupError('');
    try {
      const res = await fetch('/api/duplicates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SCAN_ACTIVE' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Scan failed');
      await fetchDuplicates();
    } catch (e: any) {
      setDupError(e.message);
    } finally {
      setDupBusy(false);
    }
  };

  const handleDuplicateReview = async (reviewId: string, decision: 'CONFIRMED_DUPLICATE' | 'MARKED_SEPARATE') => {
    setDupBusy(true);
    setDupError('');
    try {
      const res = await fetch('/api/duplicates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'REVIEW', reviewId, decision }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Review action failed');
      await fetchDuplicates();
    } catch (e: any) {
      setDupError(e.message);
    } finally {
      setDupBusy(false);
    }
  };

  // Agent 05 Actions
  const handleRunMonitoring = async () => {
    setMonitoringBusy(true);
    setSlaError('');
    try {
      const res = await fetch('/api/sla-risks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'RUN_MONITORING',
          department_id: deptFilter !== 'ALL' ? deptFilter : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Monitoring run failed');
      await Promise.all([fetchSlaRisks(), fetchLogs()]);
    } catch (e: any) {
      setSlaError(e.message);
    } finally {
      setMonitoringBusy(false);
    }
  };

  const handleAcknowledgeAlert = async (alertId: string) => {
    try {
      const res = await fetch('/api/sla-risks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ACKNOWLEDGE_ALERT', alertId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to acknowledge alert');
      await fetchSlaRisks();
    } catch (e: any) {
      setSlaError(e.message);
    }
  };

  // Agent 06 Actions
  const handleExecuteTool = async (action: string, customParams: any = {}) => {
    setExecutingTool(action);
    setToolFeedback(null);
    try {
      const res = await fetch('/api/agent/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          complaintId: targetComplaintId || undefined,
          params: customParams,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.success === false) {
        setToolFeedback({ type: 'err', text: data.error || 'Tool execution rejected.' });
      } else {
        setToolFeedback({
          type: 'ok',
          text: `${action} executed against #${data.complaintId}. Persisted to SQLite tool log.`,
        });
        if (data.recentLogs?.length > 0) {
          setSelectedLog(data.recentLogs[0]);
        }
      }
      await Promise.all([fetchLogs(), fetchSlaRisks()]);
    } catch (e: any) {
      setToolFeedback({ type: 'err', text: e.message || 'Execution failed' });
    } finally {
      setExecutingTool(null);
    }
  };

  const copyPayload = (payload: any) => {
    navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const filteredIncidents = (dupData?.incidents || []).filter((inc: any) => {
    const matchesCat =
      !categoryFilter.trim() ||
      inc.title?.toLowerCase().includes(categoryFilter.toLowerCase()) ||
      inc.complaints?.some((c: any) => c.category?.toLowerCase().includes(categoryFilter.toLowerCase()));
    return matchesCat && matchesDateFilter(inc.first_reported_at);
  });

  const filteredEvaluations = (slaData?.all_evaluations || []).filter((item: any) => {
    const matchesCat =
      !categoryFilter.trim() || item.category?.toLowerCase().includes(categoryFilter.toLowerCase());
    const matchesRisk =
      riskFilter === 'ALL'
        ? true
        : riskFilter === 'PREDICTED_BREACH'
        ? Boolean(item.predicted_breach)
        : item.risk_level === riskFilter;
    return matchesCat && matchesRisk;
  });

  const filteredLogs = logs.filter((l) => matchesDateFilter(l.timestamp));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Official Institutional Console Header */}
      <div className="bg-slate-900 text-white rounded-xl p-6 sm:p-8 border-b-4 border-orange-500 shadow-sm space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-white shadow-sm">
              <Zap className="w-6 h-6 text-orange-400" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-mono font-bold tracking-wider text-amber-200 uppercase bg-slate-800 px-2.5 py-0.5 rounded border border-slate-700">
                  AGENTIC TOOLS • AGENTS 04, 05 &amp; 06
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                  Agent 04: Clustering
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-purple-100 text-purple-900 border border-purple-300">
                  Agent 05: SLA Risk
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300">
                  Agent 06: Execution ({metrics.agentExecutionStatus})
                </span>
              </div>
              <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight mt-1.5">
                Real-world Action (Tool Use) &amp; Agentic AI Console
              </h1>
              <p className="text-xs text-slate-300 mt-0.5">
                Duplicate Intelligence (04) • Predictive SLA Intelligence (05) • Autonomous Backend Execution (06)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={refreshAll}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold border border-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Refresh Stream</span>
            </button>
            <Link
              href="/staff/admin"
              className="px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition-colors shadow-sm"
            >
              Admin Dashboard
            </Link>
          </div>
        </div>

        {/* 4 Core Behavior Institutional Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 rounded-lg bg-white text-slate-800 border border-slate-200 border-t-4 border-t-slate-800 space-y-1 shadow-sm">
            <div className="text-slate-900 font-bold flex items-center gap-1.5 text-[11px]">
              <Database className="w-3.5 h-3.5 text-orange-600" />
              <span>1. Direct DB State Changes</span>
            </div>
            <p className="text-slate-600 text-[11px] leading-relaxed">
              Directly executes validated state transitions in SQLite (REGISTERED &rarr; TRIAGED &rarr; CLOSED).
            </p>
          </div>

          <div className="p-3.5 rounded-lg bg-white text-slate-800 border border-slate-200 border-t-4 border-t-orange-500 space-y-1 shadow-sm">
            <div className="text-slate-900 font-bold flex items-center gap-1.5 text-[11px]">
              <UserCheck className="w-3.5 h-3.5 text-orange-600" />
              <span>2. Autonomous Assignment</span>
            </div>
            <p className="text-slate-600 text-[11px] leading-relaxed">
              Allocates tickets to designated department officers balancing current active caseload.
            </p>
          </div>

          <div className="p-3.5 rounded-lg bg-white text-slate-800 border border-slate-200 border-t-4 border-t-purple-600 space-y-1 shadow-sm">
            <div className="text-slate-900 font-bold flex items-center gap-1.5 text-[11px]">
              <Globe className="w-3.5 h-3.5 text-purple-700" />
              <span>3. External Webhook Triggers</span>
            </div>
            <p className="text-slate-600 text-[11px] leading-relaxed">
              Dispatches JSON payloads to mock departmental webhooks, n8n, or Zapier endpoints.
            </p>
          </div>

          <div className="p-3.5 rounded-lg bg-white text-slate-800 border border-slate-200 border-t-4 border-t-[#15803D] space-y-1 shadow-sm">
            <div className="text-slate-900 font-bold flex items-center gap-1.5 text-[11px]">
              <Smartphone className="w-3.5 h-3.5 text-[#15803D]" />
              <span>4. Real-time Status Alerts</span>
            </div>
            <p className="text-slate-600 text-[11px] leading-relaxed">
              Delivers instant simulated updates via WhatsApp, Email &amp; SMS with live tracking links.
            </p>
          </div>
        </div>

        {/* Section Navigation Pills */}
        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
          {[
            { key: 'ALL', label: 'All Sections (04 + 05 + 06)' },
            { key: 'SEC06', label: '06 • Autonomous Execution' },
            { key: 'SEC04', label: '04 • Duplicate Intelligence' },
            { key: 'SEC05', label: '05 • Predictive SLA Intelligence' },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveSection(t.key as any)}
              className={`px-3.5 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
                activeSection === t.key
                  ? 'bg-orange-500 text-white shadow-sm'
                  : 'bg-slate-800 text-slate-200 hover:bg-slate-700 border border-slate-700'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Role Guard Banner */}
      {!isStaffAuthorized && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-amber-700 shrink-0" />
            <span>
              <strong>Active Role is CITIZEN:</strong> Server-side RBAC blocks Citizens from running staff scans, SLA monitoring, or Agent 06 backend tools. Switch to a Municipal Staff/Admin role to invoke actions.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => switchRole('DEPARTMENT_SUPERVISOR')}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
            >
              Switch to Supervisor
            </button>
            <button
              type="button"
              onClick={() => switchRole('ADMIN')}
              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold"
            >
              Switch to Admin
            </button>
          </div>
        </div>
      )}

      {/* Global Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        <div>
          <label className="font-bold text-slate-600 block mb-1 flex items-center gap-1">
            <Filter className="w-3 h-3" /> Department
          </label>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white text-slate-900"
          >
            <option value="ALL">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.code})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="font-bold text-slate-600 block mb-1 flex items-center gap-1">
            <Search className="w-3 h-3" /> Complaint Category
          </label>
          <input
            type="text"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            placeholder="Filter category (e.g. Garbage, Water)..."
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
          />
        </div>

        <div>
          <label className="font-bold text-slate-600 block mb-1">SLA Risk Level</label>
          <select
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white text-slate-900"
          >
            <option value="ALL">All Risk Levels</option>
            <option value="PREDICTED_BREACH">Predicted Breach Candidates</option>
            <option value="BREACHED">BREACHED</option>
            <option value="HIGH">HIGH (≥75%)</option>
            <option value="MEDIUM">MEDIUM (50–74%)</option>
            <option value="LOW">LOW (&lt;50%)</option>
          </select>
        </div>

        <div>
          <label className="font-bold text-slate-600 block mb-1">Date Window</label>
          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value as any)}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white text-slate-900"
          >
            <option value="ALL">All Dates</option>
            <option value="TODAY">Last 24 Hours</option>
            <option value="7D">Last 7 Days</option>
            <option value="30D">Last 30 Days</option>
          </select>
        </div>

        <div>
          <label className="font-bold text-slate-600 block mb-1">Tool Execution Status</label>
          <select
            value={execStatusFilter}
            onChange={(e) => setExecStatusFilter(e.target.value as any)}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white text-slate-900"
          >
            <option value="ALL">All Execution Statuses</option>
            <option value="SUCCESS">SUCCESS (Real DB / External)</option>
            <option value="SIMULATED">SIMULATED (Mock Delivery)</option>
            <option value="FAILED">FAILED</option>
          </select>
        </div>
      </div>

      {/* =================================================================== */}
      {/* SECTION 06 — AUTONOMOUS EXECUTION (PRESERVING ORIGINAL CARD 06 UI)  */}
      {/* =================================================================== */}
      {(activeSection === 'ALL' || activeSection === 'SEC06') && (
        <section className="space-y-6">
          {/* Interactive 1-Click Agentic Action Panel (Agent 06) */}
          <div className="bg-white rounded-xl border border-slate-200 border-l-4 border-l-[#15803D] p-5 sm:p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-50 text-[#15803D] border border-emerald-200 inline-block mb-1">
                  SECTION 06 • AGENT 06 (AUTONOMOUS EXECUTION)
                </span>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                  <Play className="w-4 h-4 text-orange-600 fill-orange-600" />
                  <span>Interactive Agentic Tool Invocation (1-Click Test Actions)</span>
                </h2>
                <p className="text-xs text-slate-500">
                  Select a municipal complaint and trigger autonomous backend actions (persisted in SQLite):
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={targetComplaintId}
                  onChange={(e) => setTargetComplaintId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 bg-slate-50 font-mono text-xs text-slate-800"
                  aria-label="Target complaint token"
                >
                  {complaintsList.map((c) => (
                    <option key={c.id} value={c.complaint_id}>
                      #{c.complaint_id} ({c.status} • {c.department?.code})
                    </option>
                  ))}
                </select>
                <span className="text-[10px] font-bold px-2.5 py-1 rounded bg-slate-100 text-slate-800 border border-slate-200">
                  Autonomous Execution Engine
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {/* Master Pipeline */}
              <button
                type="button"
                onClick={() => handleExecuteTool('RUN_PIPELINE')}
                disabled={Boolean(executingTool) || !isStaffAuthorized}
                className="p-3 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-sm transition-colors disabled:opacity-50 text-left flex flex-col justify-between space-y-2 cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] bg-white/20 text-white px-1.5 py-0.5 rounded font-bold font-mono">
                    ALL 4 TOOLS
                  </span>
                  <Zap className="w-4 h-4 text-amber-200" />
                </div>
                <div>
                  <div className="font-extrabold text-xs">⚡ Run Autonomous Pipeline</div>
                  <div className="text-[10px] text-orange-100 font-normal">
                    DB Update + Assign + Webhook + WhatsApp
                  </div>
                </div>
              </button>

              {/* Tool 1 */}
              <button
                type="button"
                onClick={() => handleExecuteTool('UPDATE_DB', { toStatus: 'TRIAGED' })}
                disabled={Boolean(executingTool) || !isStaffAuthorized}
                className="p-3 rounded-xl bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-800 transition disabled:opacity-50 text-left flex flex-col justify-between space-y-2 cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] bg-blue-100 text-blue-800 px-1.5 py-0.5 rounded font-bold font-mono">
                    TOOL 1
                  </span>
                  <Database className="w-4 h-4 text-blue-600" />
                </div>
                <div>
                  <div className="font-bold text-xs text-slate-900">Update Database State</div>
                  <div className="text-[10px] text-slate-500">
                    Mutates status in SQLite directly
                  </div>
                </div>
              </button>

              {/* Tool 2 */}
              <button
                type="button"
                onClick={() => handleExecuteTool('ASSIGN')}
                disabled={Boolean(executingTool) || !isStaffAuthorized}
                className="p-3 rounded-xl bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-slate-800 transition disabled:opacity-50 text-left flex flex-col justify-between space-y-2 cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] bg-indigo-100 text-indigo-800 px-1.5 py-0.5 rounded font-bold font-mono">
                    TOOL 2
                  </span>
                  <UserCheck className="w-4 h-4 text-indigo-600" />
                </div>
                <div>
                  <div className="font-bold text-xs text-slate-900">Autonomous Assignment</div>
                  <div className="text-[10px] text-slate-500">
                    Balances load &amp; assigns officer
                  </div>
                </div>
              </button>

              {/* Tool 3 */}
              <button
                type="button"
                onClick={() => handleExecuteTool('WEBHOOK', { webhookTarget: 'n8n' })}
                disabled={Boolean(executingTool) || !isStaffAuthorized}
                className="p-3 rounded-xl bg-slate-50 hover:bg-purple-50 border border-slate-200 hover:border-purple-300 text-slate-800 transition disabled:opacity-50 text-left flex flex-col justify-between space-y-2 cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded font-bold font-mono">
                    TOOL 3
                  </span>
                  <Globe className="w-4 h-4 text-purple-600" />
                </div>
                <div>
                  <div className="font-bold text-xs text-slate-900">Dispatch Webhook</div>
                  <div className="text-[10px] text-slate-500">
                    Triggers external n8n/Zapier flow
                  </div>
                </div>
              </button>

              {/* Tool 4 */}
              <button
                type="button"
                onClick={() => handleExecuteTool('NOTIFICATION', { channels: ['WHATSAPP', 'EMAIL', 'SMS'] })}
                disabled={Boolean(executingTool) || !isStaffAuthorized}
                className="p-3 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-slate-800 transition disabled:opacity-50 text-left flex flex-col justify-between space-y-2 cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-bold font-mono">
                    TOOL 4
                  </span>
                  <Smartphone className="w-4 h-4 text-emerald-600" />
                </div>
                <div>
                  <div className="font-bold text-xs text-slate-900">Send Multichannel Alert</div>
                  <div className="text-[10px] text-slate-500">
                    Delivers WhatsApp, Email &amp; SMS
                  </div>
                </div>
              </button>
            </div>

            {executingTool && (
              <div className="p-3 rounded-xl bg-orange-50 border border-orange-200 text-orange-900 text-xs flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-orange-600 animate-ping" />
                <span className="font-semibold">Executing Agentic Tool: {executingTool}...</span>
              </div>
            )}

            {toolFeedback && (
              <div
                className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                  toolFeedback.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                {toolFeedback.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{toolFeedback.text}</span>
              </div>
            )}
          </div>

          {/* Original Two-Column View: Live Streaming Console (Left) + WhatsApp/Webhook Live Preview (Right) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 bg-slate-950 text-slate-200 rounded-2xl p-5 border border-slate-800 shadow-md space-y-3 font-mono">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2 text-xs">
                  <Terminal className="w-4 h-4 text-emerald-400" />
                  <span className="font-bold text-white">Live Agentic Tool Stream</span>
                  <span className="text-[10px] text-slate-500">
                    ({filteredLogs.length} persistent invocations • {metrics.totalAutonomousAssignments} assignments • {metrics.totalWebhooksDispatched} webhooks)
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>Real-time</span>
                </div>
              </div>

              <div className="h-[460px] overflow-y-auto space-y-2 text-[11px] pr-1">
                {filteredLogs.length === 0 ? (
                  <div className="text-center py-16 text-slate-500">
                    No tool executions recorded yet for this filter. Click one of the 1-Click buttons above to trigger an action!
                  </div>
                ) : (
                  filteredLogs.map((log) => {
                    const isSelected = selectedLog?.id === log.id;
                    return (
                      <div
                        key={log.id}
                        onClick={() => setSelectedLog(log)}
                        className={`p-3 rounded-xl border transition cursor-pointer ${
                          isSelected
                            ? 'bg-slate-900 border-blue-500/80 shadow-md'
                            : 'bg-slate-900/40 border-slate-800/80 hover:bg-slate-900/80 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                          <span className="text-blue-400 font-bold flex items-center gap-1">
                            <Wrench className="w-3 h-3" />
                            <span>{log.toolName}</span>
                          </span>
                          <span>
                            {new Date(log.timestamp).toLocaleTimeString()} ({log.executionTimeMs}ms)
                          </span>
                        </div>

                        <div className="font-sans text-xs text-slate-200 font-semibold mb-1">
                          {log.description}
                        </div>

                        <div className="flex items-center gap-2 text-[10px]">
                          {log.complaintToken && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-orange-300 font-bold">
                              #{log.complaintToken}
                            </span>
                          )}
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold ${
                              log.status === 'SUCCESS'
                                ? 'bg-emerald-950 text-emerald-400'
                                : log.status === 'SIMULATED'
                                ? 'bg-purple-950 text-purple-300'
                                : 'bg-red-950 text-red-400'
                            }`}
                          >
                            {log.status}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Column: Original Smartphone WhatsApp Simulator & Webhook JSON Visualizer */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-1.5 bg-slate-100 p-0.5 rounded-lg text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setActivePreview('WHATSAPP')}
                      className={`px-3 py-1 rounded-md transition ${
                        activePreview === 'WHATSAPP' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      WhatsApp Simulator
                    </button>
                    <button
                      type="button"
                      onClick={() => setActivePreview('WEBHOOK')}
                      className={`px-3 py-1 rounded-md transition ${
                        activePreview === 'WEBHOOK' ? 'bg-white text-purple-700 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      Webhook JSON (n8n)
                    </button>
                  </div>

                  {selectedLog && (
                    <button
                      type="button"
                      onClick={() => copyPayload(selectedLog.outputPayload)}
                      className="text-[11px] text-slate-500 hover:text-slate-900 flex items-center gap-1 font-semibold"
                    >
                      {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                      <span>{copied ? 'Copied' : 'Copy'}</span>
                    </button>
                  )}
                </div>

                {activePreview === 'WHATSAPP' && (
                  <div className="bg-[#0b141a] rounded-2xl p-4 text-white shadow-inner border border-slate-800 space-y-3 font-sans">
                    <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-full bg-emerald-600 flex items-center justify-center font-bold text-xs">
                          🏛️
                        </div>
                        <div>
                          <div className="font-bold text-xs">JanSahayak AI Verified</div>
                          <div className="text-[10px] text-emerald-400">Official Municipal Redressal Bot</div>
                        </div>
                      </div>
                      <span className="text-[10px] text-slate-400">WhatsApp (Simulated)</span>
                    </div>

                    <div className="bg-[#1f2c34] rounded-2xl rounded-tl-xs p-3.5 space-y-2 text-xs border border-white/5 shadow-xs">
                      <div className="font-bold text-emerald-400 flex items-center gap-1">
                        <span>🏛️ महाराष्ट्र शासन • JanSahayak AI</span>
                      </div>
                      <p className="text-slate-200 text-xs leading-relaxed">
                        नमस्ते! आपली नागरी तक्रार क्रमांक{' '}
                        <strong className="text-amber-300">
                          #{selectedLog?.complaintToken || targetComplaintId || 'MH-MC-2026-DEMO-01'}
                        </strong>{' '}
                        सिस्टीममध्ये यशस्वीरित्या अद्ययावत झाली आहे.
                      </p>
                      <div className="p-2 rounded-lg bg-black/30 border border-white/10 text-[11px] space-y-0.5 text-slate-300">
                        <div>
                          • कृती: {selectedLog?.outputPayload?.channels?.WHATSAPP?.contentPreview || selectedLog?.description || 'TRIAGED / अधिकारी नियुक्त'}
                        </div>
                        <div>• स्थिती: {selectedLog?.status || 'SIMULATED'}</div>
                        <div>• चॅनेल: WhatsApp, Email &amp; SMS</div>
                      </div>
                      <div className="pt-1 text-[11px] text-blue-400 underline font-mono">
                        http://localhost:3000/citizen/complaints/{selectedLog?.complaintToken || targetComplaintId || 'MH-MC-2026-DEMO-01'}
                      </div>
                      <div className="text-right text-[10px] text-slate-500">
                        {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ✓✓
                      </div>
                    </div>

                    <div className="text-center text-[10px] text-slate-500">
                      Simulated End-to-End Municipal Broadcast (Persisted in SQLite)
                    </div>
                  </div>
                )}

                {activePreview === 'WEBHOOK' && (
                  <div className="bg-slate-900 rounded-xl p-4 text-emerald-400 font-mono text-[11px] h-[320px] overflow-y-auto space-y-1">
                    <div className="text-slate-400 text-[10px] border-b border-slate-800 pb-1 mb-2">
                      // n8n &amp; Zapier Workflow Integration Payload
                    </div>
                    <pre className="whitespace-pre-wrap">
                      {JSON.stringify(
                        selectedLog
                          ? {
                              toolName: selectedLog.toolName,
                              status: selectedLog.status,
                              isSimulated: selectedLog.isSimulated,
                              input: selectedLog.inputPayload,
                              output: selectedLog.outputPayload,
                            }
                          : { message: 'Select an execution item from the stream to inspect its payload.' },
                        null,
                        2
                      )}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* =================================================================== */}
      {/* SECTION 04 — DUPLICATE INTELLIGENCE (YELLOW STATUS INDICATOR)       */}
      {/* =================================================================== */}
      {(activeSection === 'ALL' || activeSection === 'SEC04') && (
        <section className="bg-white rounded-xl border border-slate-200 border-l-4 border-l-amber-500 p-5 sm:p-6 shadow-sm space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <span className="text-[10px] font-mono font-bold px-2.5 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-300">
                SECTION 04 • AGENT 04 (YELLOW STATUS INDICATOR)
              </span>
              <h2 className="text-lg font-extrabold text-slate-900 mt-1.5 flex items-center gap-2">
                <GitMerge className="w-5 h-5 text-amber-600" />
                <span>Duplicate Intelligence &amp; Root Incident Clustering</span>
              </h2>
              <p className="text-xs text-slate-600">
                Multi-factor similarity (semantic, geo-proximity, temporal, category, dept). Individual citizen tokens are never deleted or merged.
              </p>
            </div>

            <button
              type="button"
              onClick={handleScanDuplicates}
              disabled={dupBusy || !isStaffAuthorized}
              className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 text-amber-400" />
              <span>{dupBusy ? 'Scanning...' : 'Scan Active Complaints'}</span>
            </button>
          </div>

          {dupError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">{dupError}</div>
          )}

          {dupLoading ? (
            <div className="py-8 text-center text-xs text-slate-500">Loading duplicate intelligence...</div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200">
                  <div className="text-indigo-700 font-bold">Active Root Incidents</div>
                  <div className="text-2xl font-black text-indigo-950">{dupData?.summary?.total_root_incidents ?? 0}</div>
                </div>
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-emerald-700 font-bold">Preserved Citizen Tokens</div>
                  <div className="text-2xl font-black text-emerald-950">{dupData?.summary?.total_clustered_complaints ?? 0}</div>
                </div>
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
                  <div className="text-amber-700 font-bold">Uncertain Matches Pending Review</div>
                  <div className="text-2xl font-black text-amber-950">{dupData?.summary?.pending_reviews ?? 0}</div>
                </div>
              </div>

              {filteredIncidents.length === 0 ? (
                <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
                  No root incidents match your current filter.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredIncidents.map((inc: any) => (
                    <div key={inc.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-indigo-600 text-white">
                              {inc.incident_code}
                            </span>
                            <span className="text-sm font-bold text-slate-900">{inc.title}</span>
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                              {inc.department?.name}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 mt-1">
                            {inc.related_count} linked reports • First reported:{' '}
                            {new Date(inc.first_reported_at).toLocaleDateString('en-IN')} • Latest:{' '}
                            {new Date(inc.most_recent_report_at).toLocaleDateString('en-IN')}
                          </p>
                        </div>

                        <Link
                          href={`/staff/incidents/${inc.incident_code}`}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1 self-start"
                        >
                          <span>Inspect Cluster</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </Link>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {inc.complaints?.map((c: any) => (
                          <Link
                            key={c.id}
                            href={`/citizen/complaints/${c.complaint_id}`}
                            className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:border-indigo-400 text-xs"
                          >
                            <span className="font-mono font-bold text-indigo-700">#{c.complaint_id}</span>
                            <ComplaintStatusBadge status={c.status} size="sm" showMarathi={false} />
                          </Link>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {(dupData?.candidate_reviews || []).length > 0 && (
                <div className="space-y-2 pt-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Duplicate Candidate Reviews ({dupData.candidate_reviews.length})
                  </h3>
                  <div className="space-y-2">
                    {dupData.candidate_reviews.map((rev: any) => {
                      let breakdown: any = null;
                      try {
                        if (rev.factor_breakdown_json) breakdown = JSON.parse(rev.factor_breakdown_json);
                      } catch {}
                      return (
                        <div key={rev.id} className="p-3.5 rounded-xl border border-slate-200 bg-white flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-slate-900">
                                #{rev.source_complaint?.complaint_id} ↔ #{rev.candidate_complaint?.complaint_id}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                                {Math.round(rev.similarity_score * 100)}% • {rev.confidence_band}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold">
                                {rev.status}
                              </span>
                            </div>
                            <p className="text-slate-600">{rev.explanation}</p>
                            {breakdown && (
                              <div className="text-[11px] text-slate-500">
                                Method: {breakdown.similarity_method} • Geo: {breakdown.geographic_proximity} • Temporal: {breakdown.hours_apart}h apart • Semantic: {breakdown.semantic_similarity}
                              </div>
                            )}
                          </div>

                          {rev.status === 'PENDING_REVIEW' && (
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={dupBusy || !isStaffAuthorized}
                                onClick={() => handleDuplicateReview(rev.id, 'CONFIRMED_DUPLICATE')}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold"
                              >
                                Confirm &amp; Group
                              </button>
                              <button
                                type="button"
                                disabled={dupBusy || !isStaffAuthorized}
                                onClick={() => handleDuplicateReview(rev.id, 'MARKED_SEPARATE')}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-100 disabled:opacity-50 text-slate-700 font-bold"
                              >
                                Keep Separate
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* =================================================================== */}
      {/* SECTION 05 — PREDICTIVE INTELLIGENCE (PURPLE STATUS INDICATOR)      */}
      {/* =================================================================== */}
      {(activeSection === 'ALL' || activeSection === 'SEC05') && (
        <section className="bg-white rounded-xl border border-slate-200 border-l-4 border-l-purple-600 p-5 sm:p-6 shadow-sm space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <span className="text-[10px] font-mono font-bold px-2.5 py-0.5 rounded bg-purple-50 text-purple-900 border border-purple-300">
                SECTION 05 • AGENT 05 (PURPLE STATUS INDICATOR)
              </span>
              <h2 className="text-lg font-extrabold text-slate-900 mt-1.5 flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-purple-700" />
                <span>Predictive Intelligence &amp; Proactive SLA Escalation</span>
              </h2>
              <p className="text-xs text-slate-600">
                Combines rule-based SLA progress (&lt;50%, 50–74%, ≥75%, Breached) with historical resolution forecasts, bottlenecks, and recurring patterns.
              </p>
            </div>

            <button
              type="button"
              onClick={handleRunMonitoring}
              disabled={monitoringBusy || !isStaffAuthorized}
              className="px-4 py-2 rounded-lg bg-purple-700 hover:bg-purple-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>{monitoringBusy ? 'Monitoring...' : 'Run Proactive SLA Monitor'}</span>
            </button>
          </div>

          {slaError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">{slaError}</div>
          )}

          {slaLoading ? (
            <div className="py-8 text-center text-xs text-slate-500">Analyzing SLA risks and historical trends...</div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500 font-bold text-[10px] uppercase">Active</div>
                  <div className="text-xl font-black text-slate-900">{slaData?.total_active_monitored ?? 0}</div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-emerald-700 font-bold text-[10px] uppercase">Low Risk</div>
                  <div className="text-xl font-black text-emerald-900">{slaData?.counts?.low ?? 0}</div>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                  <div className="text-amber-700 font-bold text-[10px] uppercase">Medium</div>
                  <div className="text-xl font-black text-amber-900">{slaData?.counts?.medium ?? 0}</div>
                </div>
                <div className="p-3 rounded-xl bg-orange-50 border border-orange-200">
                  <div className="text-orange-700 font-bold text-[10px] uppercase">High (≥75%)</div>
                  <div className="text-xl font-black text-orange-900">{slaData?.counts?.high ?? 0}</div>
                </div>
                <div className="p-3 rounded-xl bg-red-50 border border-red-200">
                  <div className="text-red-700 font-bold text-[10px] uppercase">Breached</div>
                  <div className="text-xl font-black text-red-900">{slaData?.counts?.breached ?? 0}</div>
                </div>
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                  <div className="text-rose-700 font-bold text-[10px] uppercase">Predicted Breach</div>
                  <div className="text-xl font-black text-rose-900">{slaData?.counts?.predicted_breach ?? 0}</div>
                </div>
                <div className="p-3 rounded-xl bg-purple-50 border border-purple-200">
                  <div className="text-purple-700 font-bold text-[10px] uppercase">Pending Approvals</div>
                  <div className="text-xl font-black text-purple-900">{slaData?.pending_approvals ?? 0}</div>
                </div>
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                  <div className="text-blue-700 font-bold text-[10px] uppercase">Hist. Avg Days</div>
                  <div className="text-xl font-black text-blue-900">
                    {slaData?.historical_sla?.avg_resolution_days ?? 0}d
                  </div>
                </div>
              </div>

              {(slaData?.open_alerts || []).length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-rose-800 flex items-center gap-1.5">
                    <BellRing className="w-3.5 h-3.5" />
                    <span>Proactive Escalation Alerts ({slaData.open_alerts.length})</span>
                  </h3>
                  <div className="space-y-2">
                    {slaData.open_alerts.map((al: any) => (
                      <div key={al.id} className="p-3 rounded-xl bg-rose-50/70 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-rose-900">#{al.complaint_token}</span>
                            <span className="px-2 py-0.5 rounded bg-rose-600 text-white font-bold text-[10px]">
                              {al.risk_level} • Score {al.risk_score}/100
                            </span>
                          </div>
                          <p className="text-rose-950 mt-0.5">{al.reason}</p>
                          <p className="text-rose-700 font-semibold mt-0.5">Recommended: {al.recommended_action}</p>
                        </div>
                        <button
                          type="button"
                          disabled={!isStaffAuthorized}
                          onClick={() => handleAcknowledgeAlert(al.id)}
                          className="px-3 py-1.5 rounded-lg bg-white border border-rose-300 hover:bg-rose-100 disabled:opacity-50 text-rose-900 font-bold shrink-0"
                        >
                          Acknowledge
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Active SLA &amp; Predictive Breach Evaluations ({filteredEvaluations.length})
                </h3>
                {filteredEvaluations.length === 0 ? (
                  <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
                    No active complaints match the selected risk or category filters.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="p-3">Complaint</th>
                          <th className="p-3">SLA Progress</th>
                          <th className="p-3">Risk &amp; Forecast</th>
                          <th className="p-3">Historical Avg</th>
                          <th className="p-3">Recommended Intervention</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {filteredEvaluations.slice(0, 15).map((e: any) => (
                          <tr key={e.complaint_id} className="hover:bg-slate-50">
                            <td className="p-3">
                              <Link href={`/citizen/complaints/${e.complaint_id}`} className="font-mono font-bold text-indigo-700 hover:underline">
                                #{e.complaint_id}
                              </Link>
                              <div className="text-[11px] text-slate-600">{e.category}</div>
                              <div className="text-[10px] text-slate-400">{e.department_name}</div>
                            </td>
                            <td className="p-3">
                              <div className="font-bold text-slate-900">{e.percentage_elapsed}% elapsed</div>
                              <div className="text-[11px] text-slate-500">
                                {e.time_elapsed_hours}h / {e.sla_duration_hours}h ({e.remaining_hours}h left)
                              </div>
                            </td>
                            <td className="p-3">
                              <div className="flex flex-wrap gap-1">
                                <span
                                  className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                                    e.risk_level === 'BREACHED'
                                      ? 'bg-red-100 text-red-800'
                                      : e.risk_level === 'HIGH'
                                      ? 'bg-orange-100 text-orange-800'
                                      : e.risk_level === 'MEDIUM'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-emerald-100 text-emerald-800'
                                  }`}
                                >
                                  {e.risk_level}
                                </span>
                                {e.predicted_breach && (
                                  <span className="px-2 py-0.5 rounded bg-rose-600 text-white font-bold text-[10px]">
                                    PREDICTED BREACH ({e.predictive_risk_score})
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-600 mt-1">{e.prediction_note}</div>
                            </td>
                            <td className="p-3">
                              {e.historical_evidence_status === 'SUFFICIENT_DATA' ? (
                                <div>
                                  <span className="font-bold text-slate-900">{e.historical_expected_hours}h</span>
                                  <div className="text-[10px] text-slate-500">({e.historical_sample_count} cases)</div>
                                </div>
                              ) : (
                                <span className="text-[11px] text-slate-500 italic">Insufficient historical data</span>
                              )}
                            </td>
                            <td className="p-3 text-slate-700 font-medium">{e.recommended_intervention}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <Flame className="w-4 h-4 text-orange-600" />
                    <span>Recurring Complaint Patterns ({(slaData?.recurring_patterns || []).length})</span>
                  </h3>
                  {(slaData?.recurring_patterns || []).length === 0 ? (
                    <p className="text-xs text-slate-500">No recurring hotspots detected.</p>
                  ) : (
                    <div className="space-y-2 max-h-60 overflow-y-auto">
                      {slaData.recurring_patterns.map((p: any, idx: number) => (
                        <div key={idx} className="p-2.5 rounded-lg bg-white border border-slate-200 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-900">{p.category} • {p.locality}</span>
                            <span className="px-2 py-0.5 rounded bg-orange-100 text-orange-900 font-bold text-[10px]">
                              {p.pattern_type}
                            </span>
                          </div>
                          <p className="text-slate-600 mt-0.5">{p.explanation}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <UserCheck className="w-4 h-4 text-indigo-600" />
                    <span>Officer Workload &amp; Monitoring Runs</span>
                  </h3>
                  <div className="space-y-1.5">
                    {(slaData?.officer_workload || []).map((o: any) => (
                      <div key={o.officer_id} className="p-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-bold text-slate-900">{o.name}</span>
                          <span className="text-slate-500 ml-1.5">({o.department_code})</span>
                        </div>
                        <span className="font-mono font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-800">
                          {o.active_caseload} active
                        </span>
                      </div>
                    ))}
                  </div>

                  {(slaData?.recent_monitoring_runs || []).length > 0 && (
                    <div className="pt-2 border-t border-slate-200 text-[11px] text-slate-600">
                      Latest Run: <strong>{slaData.recent_monitoring_runs[0].trigger_type}</strong> ({slaData.recent_monitoring_runs[0].status}) — Scanned {slaData.recent_monitoring_runs[0].scanned_count}, Alerts Created {slaData.recent_monitoring_runs[0].alerts_created}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
