'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import AdminShell from '@/components/AdminShell';
import { AccessGate } from '@/components/pages/admin/shared';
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
} from 'lucide-react';

interface ToolLog {
  id: string;
  toolName: string;
  status: 'SUCCESS' | 'FAILED' | 'PENDING';
  inputPayload: any;
  outputPayload: any;
  timestamp: string;
  executionTimeMs: number;
  description: string;
  complaintToken?: string;
  channel?: string;
}

export default function AgenticToolsPage() {
  const [logs, setLogs] = useState<ToolLog[]>([]);
  const [metrics, setMetrics] = useState<any>({
    totalWebhooksDispatched: 0,
    totalNotificationsDelivered: 0,
    totalAutonomousAssignments: 0,
    agentExecutionStatus: 'ONLINE / ACTIVE',
  });
  const [loading, setLoading] = useState(true);
  const [executingTool, setExecutingTool] = useState<string | null>(null);
  const [selectedLog, setSelectedLog] = useState<ToolLog | null>(null);
  const [activePreview, setActivePreview] = useState<'WHATSAPP' | 'WEBHOOK'>('WHATSAPP');
  const [copied, setCopied] = useState(false);

  const fetchLogs = async () => {
    try {
      const res = await fetch('/api/agent/tools/logs');
      if (res.ok) {
        const data = await res.json();
        setLogs(data.logs || []);
        if (data.metrics) setMetrics(data.metrics);
        if (!selectedLog && data.logs?.length > 0) {
          setSelectedLog(data.logs[0]);
        }
      }
    } catch (e) {
      console.error('Failed to fetch tool logs', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs();
    const interval = setInterval(fetchLogs, 4000);
    return () => clearInterval(interval);
  }, []);

  const handleExecuteTool = async (action: string, customParams: any = {}) => {
    setExecutingTool(action);
    try {
      const res = await fetch('/api/agent/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, params: customParams }),
      });
      const data = await res.json();
      if (data.success) {
        await fetchLogs();
      } else {
        alert(`Tool error: ${data.error}`);
      }
    } catch (e: any) {
      alert(`Execution failed: ${e.message}`);
    } finally {
      setExecutingTool(null);
    }
  };

  const copyPayload = (payload: any) => {
    navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <AdminShell>
      <AccessGate module="agentic">
      <div className="space-y-6">
      {/* Header with Hackathon Spec Card 06 */}
      <div className="bg-slate-950 text-white rounded-3xl p-6 sm:p-8 border border-slate-800 shadow-xl space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-blue-500/20 border border-blue-400/40 flex items-center justify-center text-blue-400 shadow-inner">
              <Zap className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono font-bold tracking-widest text-blue-400 uppercase bg-blue-950 px-2 py-0.5 rounded border border-blue-800">
                  AGENTIC TOOLS • CARD 06
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                  {metrics.agentExecutionStatus}
                </span>
              </div>
              <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight mt-1 font-mono">
                Real-world Action (Tool Use)
              </h1>
              <p className="text-xs text-slate-400 font-sans">
                Autonomous Backend Execution • State Mutations, Auto-Assignment, Webhooks & Multichannel Alerts
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={fetchLogs}
              className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 text-xs font-semibold border border-slate-700 flex items-center gap-1.5 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Refresh Stream</span>
            </button>
            <Link
              href="/staff/admin"
              className="px-3 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition shadow-xs"
            >
              Admin Dashboard
            </Link>
          </div>
        </div>

        {/* Core Behavior Checklist from Card 06 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
            <div className="text-blue-400 font-bold flex items-center gap-1.5 text-[11px]">
              <Database className="w-3.5 h-3.5" />
              <span>1. Direct DB State Changes</span>
            </div>
            <p className="text-slate-400 text-[11px] leading-relaxed">
              Directly executes validated state transitions in SQLite (REGISTERED &rarr; TRIAGED &rarr; CLOSED).
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
            <div className="text-indigo-400 font-bold flex items-center gap-1.5 text-[11px]">
              <UserCheck className="w-3.5 h-3.5" />
              <span>2. Autonomous Assignment</span>
            </div>
            <p className="text-slate-400 text-[11px] leading-relaxed">
              Allocates tickets to designated department officers balancing current active caseload.
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
            <div className="text-purple-400 font-bold flex items-center gap-1.5 text-[11px]">
              <Globe className="w-3.5 h-3.5" />
              <span>3. External Webhook Triggers</span>
            </div>
            <p className="text-slate-400 text-[11px] leading-relaxed">
              Dispatches JSON payloads to mock departmental webhooks, n8n, or Zapier endpoints.
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
            <div className="text-emerald-400 font-bold flex items-center gap-1.5 text-[11px]">
              <Smartphone className="w-3.5 h-3.5" />
              <span>4. Real-time Status Alerts</span>
            </div>
            <p className="text-slate-400 text-[11px] leading-relaxed">
              Delivers instant simulated updates via WhatsApp and Email with live tracking links.
            </p>
          </div>
        </div>
      </div>

      {/* Interactive 1-Click Agentic Action Panel for Evaluators */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
              <Play className="w-4 h-4 text-orange-600 fill-orange-600" />
              <span>Interactive Agentic Tool Invocation (1-Click Test Actions)</span>
            </h2>
            <p className="text-xs text-slate-500">
              Click any tool below to trigger autonomous backend actions on the latest municipal complaint:
            </p>
          </div>
          <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-200 self-start">
            Autonomous Execution Engine
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Master Pipeline */}
          <button
            type="button"
            onClick={() => handleExecuteTool('RUN_PIPELINE')}
            disabled={Boolean(executingTool)}
            className="p-3 rounded-xl bg-gradient-to-br from-orange-600 to-amber-600 hover:from-orange-700 hover:to-amber-700 text-white font-bold text-xs shadow-md transition disabled:opacity-50 text-left flex flex-col justify-between space-y-2 group cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] bg-white/20 px-1.5 py-0.5 rounded text-white font-mono">
                ALL 4 TOOLS
              </span>
              <Zap className="w-4 h-4 group-hover:scale-110 transition" />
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
            disabled={Boolean(executingTool)}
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
            disabled={Boolean(executingTool)}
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
                Balances load & assigns officer
              </div>
            </div>
          </button>

          {/* Tool 3 */}
          <button
            type="button"
            onClick={() => handleExecuteTool('WEBHOOK', { webhookTarget: 'n8n' })}
            disabled={Boolean(executingTool)}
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
            onClick={() => handleExecuteTool('NOTIFICATION', { channels: ['WHATSAPP', 'EMAIL'] })}
            disabled={Boolean(executingTool)}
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
                Delivers WhatsApp & Email alert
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
      </div>

      {/* Main Two-Column View: Live Streaming Console (Left) + WhatsApp/Webhook Live Preview (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Live Tool Execution Console */}
        <div className="lg:col-span-7 bg-slate-950 text-slate-200 rounded-2xl p-5 border border-slate-800 shadow-md space-y-3 font-mono">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2 text-xs">
              <Terminal className="w-4 h-4 text-emerald-400" />
              <span className="font-bold text-white">Live Agentic Tool Stream</span>
              <span className="text-[10px] text-slate-500">({logs.length} invocations recorded)</span>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>Real-time</span>
            </div>
          </div>

          <div className="h-[460px] overflow-y-auto space-y-2 text-[11px] pr-1">
            {logs.length === 0 ? (
              <div className="text-center py-16 text-slate-500">
                No tool executions recorded yet. Click one of the 1-Click buttons above to trigger an action!
              </div>
            ) : (
              logs.map((log) => {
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
                      <span>{new Date(log.timestamp).toLocaleTimeString()} ({log.executionTimeMs}ms)</span>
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
                          log.status === 'SUCCESS' ? 'bg-emerald-950 text-emerald-400' : 'bg-red-950 text-red-400'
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

        {/* Right Column: Interactive WhatsApp & Webhook Payload Visualizer */}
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

            {/* Simulated Smartphone WhatsApp Screen */}
            {activePreview === 'WHATSAPP' && (
              <div className="bg-[#0b141a] rounded-2xl p-4 text-white shadow-inner border border-slate-800 space-y-3 font-sans">
                {/* Simulated WhatsApp Header */}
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
                  <span className="text-[10px] text-slate-400">WhatsApp</span>
                </div>

                {/* WhatsApp Chat Bubble */}
                <div className="bg-[#1f2c34] rounded-2xl rounded-tl-xs p-3.5 space-y-2 text-xs border border-white/5 shadow-xs">
                  <div className="font-bold text-emerald-400 flex items-center gap-1">
                    <span>🏛️ महाराष्ट्र शासन • JanSahayak AI</span>
                  </div>
                  <p className="text-slate-200 text-xs leading-relaxed">
                    नमस्ते! आपली नागरी तक्रार क्रमांक{' '}
                    <strong className="text-amber-300">
                      #{selectedLog?.complaintToken || 'MH-MC-2026-0042'}
                    </strong>{' '}
                    सिस्टीममध्ये यशस्वीरित्या दाखल झाली आहे.
                  </p>
                  <div className="p-2 rounded-lg bg-black/30 border border-white/10 text-[11px] space-y-0.5 text-slate-300">
                    <div>• विभाग: घनकचरा व्यवस्थापन (SWM)</div>
                    <div>• स्थिती: TRIAGED / नियुक्त अधिकारी नेमला</div>
                    <div>• अपेक्षित निवारण: २४ तास (Citizen Charter)</div>
                  </div>
                  <div className="pt-1 text-[11px] text-blue-400 underline font-mono">
                    http://localhost:3000/citizen/complaints/{selectedLog?.complaintToken || 'MH-MC-2026-0042'}
                  </div>
                  <div className="text-right text-[10px] text-slate-500">
                    {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ✓✓
                  </div>
                </div>

                <div className="text-center text-[10px] text-slate-500">
                  Simulated End-to-End Encrypted Municipal Broadcast
                </div>
              </div>
            )}

            {/* Webhook JSON Payload Screen */}
            {activePreview === 'WEBHOOK' && (
              <div className="bg-slate-900 rounded-xl p-4 text-emerald-400 font-mono text-[11px] h-[320px] overflow-y-auto space-y-1">
                <div className="text-slate-400 text-[10px] border-b border-slate-800 pb-1 mb-2">
                  // n8n & Zapier Workflow Integration Payload
                </div>
                <pre className="whitespace-pre-wrap">
                  {JSON.stringify(
                    selectedLog?.outputPayload || {
                      event: 'GRIEVANCE_TRIAGED_AND_ASSIGNED',
                      token: 'MH-MC-2026-0042',
                      target: 'https://n8n.cloud/webhook/municipal-swm-dispatch',
                      status: 'MOCK_ACK_200',
                    },
                    null,
                    2
                  )}
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
      </div>
      </AccessGate>
    </AdminShell>
  );
}
