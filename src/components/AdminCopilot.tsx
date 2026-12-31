'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  Loader2,
  Mic,
  MicOff,
  Send,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/lib/i18n';
import { emitGrievanceLiveUpdate } from '@/lib/ui-api';

interface AdminCaseCard {
  id: string;
  token: string;
  title: string;
  deptCode: string;
  deptName: string;
  priority: string;
  status: string;
  officer: string | null;
  slaDeadline: string;
  overdue: boolean;
  sensitive: boolean;
  redacted: boolean;
  evidenceVerdict?: string | null;
}

interface AdminActionChip {
  id: string;
  label: string;
  action: 'ESCALATE_CASE' | 'SET_PRIORITY' | 'TRANSFER_DEPARTMENT_BULK' | 'TRANSFER_DEPARTMENT_SINGLE';
  complaintId: string;
  complaintToken: string;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  fromDeptCode?: string;
  toDeptCode?: string;
  tone: 'amber' | 'rose' | 'teal' | 'slate';
}

interface AdminKpis {
  total: number;
  open: number;
  resolvedAwaiting: number;
  closed: number;
  overdue: number;
  escalated: number;
  unassigned: number;
  criticalHighOpen: number;
  pendingHumanReviews: number;
}

interface DeptStat {
  code: string;
  name: string;
  total: number;
  open: number;
  overdue: number;
  unassigned: number;
}

interface AdminMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  kpis?: AdminKpis;
  departments?: DeptStat[];
  cases?: AdminCaseCard[];
  actions?: AdminActionChip[];
  links?: Array<{ label: string; href: string }>;
}

const ADMIN_QUICK_PROMPTS = [
  { label: '📊 Live KPIs', query: 'Give me live dashboard KPIs and department load summary' },
  { label: '🚨 Overdue SLA', query: 'Show overdue SLA and escalated complaints' },
  { label: '👮 Unassigned', query: 'List unassigned complaints and officer workload' },
  { label: '🛡 Human Review', query: 'Show pending human reviews' },
  { label: '📷 Photo Flags', query: 'Show flagged or suspicious photo evidence cases' },
  { label: '🧭 Next Priority', query: 'Based on live data, what should I prioritize first right now?' },
];

function formatSimpleMarkdown(text: string): React.ReactNode {
  const lines = String(text || '').split('\n');
  return lines.map((line, i) => {
    const isHeading = line.startsWith('### ');
    const clean = isHeading ? line.slice(4) : line;
    const parts = clean.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((seg, j) => {
      if (seg.startsWith('**') && seg.endsWith('**')) {
        return (
          <strong key={j} className="font-bold text-slate-900">
            {seg.slice(2, -2)}
          </strong>
        );
      }
      if (seg.startsWith('`') && seg.endsWith('`')) {
        return (
          <code key={j} className="font-mono text-[11px] px-1 py-0.5 rounded bg-slate-100 text-[#1D4E89]">
            {seg.slice(1, -1)}
          </code>
        );
      }
      return <React.Fragment key={j}>{seg}</React.Fragment>;
    });
    if (isHeading) {
      return (
        <p key={i} className="font-bold text-[12.5px] text-slate-900 mt-1 mb-0.5">
          {parts}
        </p>
      );
    }
    return (
      <p key={i} className={clean.startsWith('- ') ? 'pl-2 leading-snug' : 'leading-snug'}>
        {parts}
      </p>
    );
  });
}

function nowLabel() {
  return new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

function makeWelcomeMessage(name?: string | null, role?: string | null): AdminMessage {
  return {
    id: 'admin-welcome',
    role: 'assistant',
    timestamp: nowLabel(),
    content: [
      `### Admin Operations Copilot ready`,
      `Signed in as **${name || 'Officer'}** (${role || 'STAFF'}).`,
      `Unlike the citizen intake bot, I connect directly to live municipal queues — ask me for **KPIs**, **overdue SLAs**, **unassigned cases**, **human reviews**, **photo checks**, or paste any token (\`MH-MC-...\`).`,
    ].join('\n'),
    links: [
      { label: 'Master Grid', href: '/admin/grid' },
      { label: 'Agents Hub', href: '/admin/agents-hub' },
    ],
  };
}

export default function AdminCopilot({
  onClose,
  onHeaderPointerDown,
  onHeaderDoubleClick,
}: {
  onClose?: () => void;
  onHeaderPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onHeaderDoubleClick?: () => void;
}) {
  const { user } = useAuth();
  const { lang } = useI18n();
  const storageKey = `jansahayak_admin_copilot_${(user?.email || user?.id || 'staff').toLowerCase()}`;

  const [messages, setMessages] = useState<AdminMessage[]>([makeWelcomeMessage(user?.name, user?.role)]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [micLang, setMicLang] = useState<'auto' | 'mr' | 'hi' | 'en'>('auto');
  const [voiceErr, setVoiceErr] = useState('');

  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<any>(null);
  const cloudVoiceAvailableRef = useRef<boolean | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const volPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const peakRmsRef = useRef<number>(0);

  // Load isolated Admin Copilot history per staff account
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed);
          return;
        }
      }
    } catch {}
    setMessages([makeWelcomeMessage(user?.name, user?.role)]);
  }, [storageKey, user?.name, user?.role]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (messages.length > 1) {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(messages.slice(-30)));
      } catch {}
    }
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, storageKey]);

  useEffect(() => {
    const el = textareaRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
    }
  }, [inputText]);

  const releaseMic = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (volPollRef.current) {
      clearInterval(volPollRef.current);
      volPollRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        void audioCtxRef.current.close();
      } catch {}
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      mediaStreamRef.current = null;
    }
    setRecordingSeconds(0);
  };

  useEffect(() => () => releaseMic(), []);

  const sendQuery = async (overrideText?: string) => {
    const text = (overrideText ?? inputText).trim();
    if (!text || isSending) return;
    if (!overrideText) setInputText('');

    const userMsg: AdminMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: nowLabel(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setIsSending(true);

    try {
      const res = await fetch('/api/ai/admin-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          language: lang,
          history: nextHistory.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            content: data?.error || 'Could not reach Admin Copilot.',
            timestamp: nowLabel(),
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: String(data.reply || 'Done.'),
          timestamp: nowLabel(),
          kpis: data.kpis,
          departments: data.departments,
          cases: data.cases,
          actions: data.actions,
          links: data.links,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content: 'Network error while querying Admin Copilot.',
          timestamp: nowLabel(),
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const runActionChip = async (chip: AdminActionChip) => {
    setActionBusyId(chip.id);
    try {
      const res = await fetch('/api/ai/admin-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          executeAction: {
            action: chip.action,
            complaintId: chip.complaintId,
            priority: chip.priority,
            fromDeptCode: chip.fromDeptCode,
            toDeptCode: chip.toDeptCode,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        emitGrievanceLiveUpdate({ path: '/api/grievances' });
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `act-${Date.now()}`,
          role: 'assistant',
          content: res.ok ? String(data.reply || 'Action completed.') : data?.error || 'Action failed.',
          timestamp: nowLabel(),
          departments: data?.departments,
          cases: data?.cases,
          actions: data?.actions,
          links: data?.links,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `act-err-${Date.now()}`,
          role: 'assistant',
          content: 'Failed to execute action due to network error.',
          timestamp: nowLabel(),
        },
      ]);
    } finally {
      setActionBusyId(null);
    }
  };

  const startBrowserSpeechAdmin = () => {
    const SpeechRec =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;
    if (!SpeechRec) {
      setVoiceErr('Browser voice recognition is not supported here. Use Chrome or Edge.');
      return;
    }
    const baseText = inputText.trimEnd();
    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = micLang === 'mr' ? 'mr-IN' : micLang === 'hi' ? 'hi-IN' : 'en-IN';
      rec.onstart = () => {
        setVoiceErr('');
        setIsRecording(true);
      };
      rec.onresult = (event: any) => {
        let finals = '';
        let interim = '';
        for (let i = 0; i < event.results.length; i++) {
          const r = event.results[i];
          const txt = String(r?.[0]?.transcript || '').trim();
          if (!txt) continue;
          if (r.isFinal) finals = finals ? `${finals} ${txt}` : txt;
          else interim = interim ? `${interim} ${txt}` : txt;
        }
        const spoken = [finals, interim].filter(Boolean).join(' ').trim();
        setInputText(baseText ? `${baseText} ${spoken}` : spoken);
      };
      rec.onerror = () => {
        recognitionRef.current = null;
        setIsRecording(false);
        setVoiceErr('Microphone error or permission denied.');
      };
      rec.onend = () => {
        recognitionRef.current = null;
        setIsRecording(false);
      };
      recognitionRef.current = rec;
      rec.start();
    } catch {
      recognitionRef.current = null;
      setIsRecording(false);
      setVoiceErr('Could not start browser voice recognition.');
    }
  };

  const toggleRecording = async () => {
    setVoiceErr('');
    if (isTranscribing) return;
    if (isRecording && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
      setIsRecording(false);
      return;
    }
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      return;
    }
    if (cloudVoiceAvailableRef.current === null) {
      try {
        const probe = await fetch('/api/ai/transcribe', { cache: 'no-store' });
        const info = await probe.json().catch(() => ({}));
        cloudVoiceAvailableRef.current = Boolean(info?.cloudAvailable);
      } catch {
        cloudVoiceAvailableRef.current = false;
      }
    }
    if (cloudVoiceAvailableRef.current === false) {
      startBrowserSpeechAdmin();
      return;
    }
    if (typeof MediaRecorder === 'undefined' || !navigator?.mediaDevices?.getUserMedia) {
      startBrowserSpeechAdmin();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      peakRmsRef.current = 0;
      const baseText = inputText.trimEnd();

      try {
        const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx() as AudioContext;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          src.connect(analyser);
          const arr = new Uint8Array(analyser.frequencyBinCount);
          audioCtxRef.current = ctx;
          volPollRef.current = setInterval(() => {
            analyser.getByteTimeDomainData(arr);
            let sq = 0;
            for (let i = 0; i < arr.length; i++) {
              const n = (arr[i] - 128) / 128;
              sq += n * n;
            }
            const rms = Math.sqrt(sq / arr.length);
            if (rms > peakRmsRef.current) peakRmsRef.current = rms;
          }, 100);
        }
      } catch {
        peakRmsRef.current = 1;
      }

      const rec = new MediaRecorder(stream);
      rec.ondataavailable = (ev: BlobEvent) => {
        if (ev.data?.size > 0) audioChunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        const mime = rec.mimeType || 'audio/webm';
        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        mediaRecorderRef.current = null;
        setIsRecording(false);
        releaseMic();
        if (chunks.length === 0) return;
        if (peakRmsRef.current < 0.008) {
          setVoiceErr('No clear speech detected — speak closer to the mic.');
          return;
        }
        setIsTranscribing(true);
        try {
          const form = new FormData();
          form.append('audio', new Blob(chunks, { type: mime }), 'admin-cmd.webm');
          form.append('language', micLang);
          const res = await fetch('/api/ai/transcribe', { method: 'POST', body: form });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data?.ok && data?.transcript) {
            const cleaned = String(data.transcript).trim();
            setInputText(baseText ? `${baseText} ${cleaned}` : cleaned);
          } else if (data?.fallback) {
            cloudVoiceAvailableRef.current = false;
            setVoiceErr('Switched to live browser mic — tap Mic again and speak.');
          } else {
            setVoiceErr(data?.error || 'Could not transcribe voice.');
          }
        } catch {
          setVoiceErr('Network error while transcribing voice.');
        } finally {
          setIsTranscribing(false);
        }
      };
      mediaRecorderRef.current = rec;
      rec.start(250);
      setIsRecording(true);
      timerRef.current = setInterval(() => {
        setRecordingSeconds((s) => {
          if (s + 1 >= 45) rec.stop();
          return s + 1;
        });
      }, 1000);
    } catch {
      releaseMic();
      setVoiceErr('Microphone permission denied or unavailable.');
    }
  };

  const handleClear = () => {
    try {
      window.localStorage.removeItem(storageKey);
    } catch {}
    setMessages([makeWelcomeMessage(user?.name, user?.role)]);
  };

  const maxDeptOpen = (deps: DeptStat[]) => Math.max(1, ...deps.map((d) => d.open));

  return (
    <div className="flex flex-col h-full w-full bg-[#F5F7FA] border border-slate-300 shadow-2xl rounded-2xl overflow-hidden">
      {/* Dark Governance Header (Visually Distinct from Citizen Mitra) */}
      <div
        onPointerDown={onHeaderPointerDown}
        onDoubleClick={onHeaderDoubleClick}
        className="flex items-center justify-between gap-2 px-4 py-3 bg-[#122429] text-white border-b-2 border-[#E5A93B] shrink-0 cursor-move select-none"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-white/10 border border-[#E5A93B]/60 grid place-items-center shrink-0">
            <Shield className="w-5 h-5 text-[#E5A93B]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-display text-sm font-bold truncate">Admin Copilot</span>
              <span className="text-[9.5px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#E5A93B]/20 text-[#FCD34D] border border-[#E5A93B]/40">
                Ops
              </span>
            </div>
            <p className="text-[10.5px] text-white/65 truncate flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" />
              {user?.role || 'STAFF'} · Live DB Command Assistant
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleClear}
            title="Clear Admin Copilot history"
            className="p-1.5 rounded-lg hover:bg-white/10 text-white/75 hover:text-white transition cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Admin Copilot"
              className="p-1.5 rounded-lg hover:bg-white/10 text-white/80 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {messages.map((m) => (
          <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
            <div
              className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[12px] shadow-xs space-y-2 ${
                m.role === 'user'
                  ? 'bg-[#122429] text-white rounded-tr-sm'
                  : 'bg-white text-slate-800 border border-slate-200 rounded-tl-sm'
              }`}
            >
              <div className="flex items-center justify-between gap-3 text-[10px] opacity-65">
                <span className="font-bold flex items-center gap-1">
                  {m.role === 'assistant' ? (
                    <>
                      <ShieldCheck className="w-3 h-3 text-[#0D5C56]" /> Admin Copilot
                    </>
                  ) : (
                    user?.name?.split(' ')[0] || 'Officer'
                  )}
                </span>
                <span>{m.timestamp}</span>
              </div>

              <div className="space-y-1 break-words">
                {m.role === 'assistant' ? formatSimpleMarkdown(m.content) : m.content}
              </div>

              {/* KPI Grid */}
              {m.kpis && (
                <div className="grid grid-cols-3 gap-1.5 pt-1">
                  {[
                    { label: 'Total', val: m.kpis.total, cls: 'bg-slate-50 border-slate-200 text-slate-900' },
                    { label: 'Open', val: m.kpis.open, cls: 'bg-blue-50 border-blue-200 text-[#1D4E89]' },
                    { label: 'Overdue', val: m.kpis.overdue, cls: 'bg-rose-50 border-rose-200 text-rose-800' },
                    { label: 'Escalated', val: m.kpis.escalated, cls: 'bg-purple-50 border-purple-200 text-purple-800' },
                    { label: 'Unassigned', val: m.kpis.unassigned, cls: 'bg-amber-50 border-amber-200 text-amber-900' },
                    { label: 'Reviews', val: m.kpis.pendingHumanReviews, cls: 'bg-teal-50 border-teal-200 text-[#0D5C56]' },
                  ].map((k) => (
                    <div key={k.label} className={`rounded-lg border px-2 py-1.5 text-center ${k.cls}`}>
                      <p className="text-sm font-extrabold leading-tight">{k.val}</p>
                      <p className="text-[9.5px] font-bold uppercase tracking-wide opacity-80">{k.label}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* Department Workload Bars */}
              {m.departments && m.departments.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Department Open Load</p>
                  {m.departments.map((d) => {
                    const pct = Math.round((d.open / maxDeptOpen(m.departments!)) * 100);
                    return (
                      <div key={d.code} className="space-y-0.5 text-[11px]">
                        <div className="flex justify-between font-semibold text-slate-700">
                          <span>{d.code} · {d.name}</span>
                          <span>
                            {d.open} open{d.overdue ? ` · ${d.overdue} late` : ''}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            style={{ width: `${Math.max(4, pct)}%` }}
                            className={`h-full rounded-full ${d.overdue > 0 ? 'bg-amber-500' : 'bg-[#0D5C56]'}`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Live Case Cards */}
              {m.cases && m.cases.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {m.cases.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#1D4E89]">{c.token}</span>
                        <div className="flex items-center gap-1">
                          <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-white border border-slate-200">
                            {c.deptCode}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                              c.priority === 'CRITICAL' || c.priority === 'HIGH'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {c.priority}
                          </span>
                        </div>
                      </div>
                      <p className="text-slate-700 truncate">{c.title}</p>
                      <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                        <span className="truncate">
                          {c.status} · {c.officer || 'Unassigned'}
                          {c.overdue && <span className="ml-1 font-bold text-rose-700">· SLA LATE</span>}
                          {c.evidenceVerdict === 'SUSPICIOUS' && (
                            <span className="ml-1 font-bold text-rose-700 inline-flex items-center gap-0.5">
                              <AlertTriangle className="w-3 h-3" /> Photo Flag
                            </span>
                          )}
                        </span>
                        <Link
                          href={`/admin/case/${encodeURIComponent(c.id)}`}
                          className="font-bold text-[#0D5C56] hover:underline shrink-0 inline-flex items-center gap-0.5"
                        >
                          Open <ArrowUpRight className="w-3 h-3" />
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Confirmed Action Chips */}
              {m.actions && m.actions.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {m.actions.map((act) => (
                    <button
                      key={act.id}
                      type="button"
                      disabled={Boolean(actionBusyId)}
                      onClick={() => void runActionChip(act)}
                      className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border transition cursor-pointer disabled:opacity-50 ${
                        act.tone === 'rose'
                          ? 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                          : act.tone === 'amber'
                            ? 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                      }`}
                    >
                      {actionBusyId === act.id ? 'Updating...' : act.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Deep-link Pills */}
              {m.links && m.links.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {m.links.map((lk) => (
                    <Link
                      key={lk.href + lk.label}
                      href={lk.href}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-bold bg-[#122429]/5 hover:bg-[#122429]/10 text-[#122429] border border-slate-200 transition"
                    >
                      {lk.label} <ArrowUpRight className="w-3 h-3" />
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}

        {isSending && (
          <div className="flex items-center gap-2 text-xs text-slate-500 px-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0D5C56]" />
            <span>Querying live database...</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Quick Admin Command Chips */}
      <div className="px-3 py-1.5 bg-white border-t border-slate-200 flex items-center gap-1.5 overflow-x-auto shrink-0">
        {ADMIN_QUICK_PROMPTS.map((q) => (
          <button
            key={q.label}
            type="button"
            disabled={isSending}
            onClick={() => void sendQuery(q.query)}
            className="whitespace-nowrap px-2.5 py-1 rounded-full bg-slate-100 hover:bg-[#122429] hover:text-white text-[10.5px] font-bold text-slate-700 border border-slate-200 transition cursor-pointer shrink-0 disabled:opacity-50"
          >
            {q.label}
          </button>
        ))}
      </div>

      {/* Input Area + AI Voice */}
      <div className="p-2.5 bg-white border-t border-slate-200 shrink-0 space-y-1.5">
        {voiceErr && (
          <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between">
            <span>{voiceErr}</span>
            <button type="button" onClick={() => setVoiceErr('')} className="font-bold underline cursor-pointer">
              ×
            </button>
          </div>
        )}
        {isRecording && (
          <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between">
            <span className="font-semibold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse" />
              Listening ({recordingSeconds}s) · {micLang.toUpperCase()}
            </span>
            <button type="button" onClick={() => void toggleRecording()} className="font-bold underline cursor-pointer">
              Stop & Transcribe
            </button>
          </div>
        )}
        {isTranscribing && (
          <div className="text-[11px] text-[#0D5C56] bg-teal-50 border border-teal-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5 font-semibold">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Transcribing command...
          </div>
        )}

        <div className="flex items-center justify-between px-0.5">
          <div className="flex items-center gap-1">
            <span className="text-[9.5px] font-bold uppercase text-slate-400">Mic:</span>
            {(['auto', 'mr', 'hi', 'en'] as const).map((code) => (
              <button
                key={code}
                type="button"
                disabled={isRecording || isTranscribing}
                onClick={() => setMicLang(code)}
                className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border cursor-pointer ${
                  micLang === code
                    ? 'bg-[#122429] text-white border-[#122429]'
                    : 'bg-slate-50 text-slate-500 border-slate-200'
                }`}
              >
                {code === 'mr' ? 'मराठी' : code === 'hi' ? 'हिंदी' : code.toUpperCase()}
              </button>
            ))}
          </div>
          <span className="text-[9.5px] text-slate-400 font-semibold flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-[#E5A93B]" /> Ops AI
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendQuery();
          }}
          className="flex items-end gap-1.5"
        >
          <button
            type="button"
            disabled={isTranscribing || isSending}
            onClick={() => void toggleRecording()}
            className={`p-2.5 rounded-xl border transition shrink-0 cursor-pointer disabled:opacity-50 ${
              isRecording
                ? 'bg-rose-600 text-white border-rose-600'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-200'
            }`}
            title="Voice command (Marathi / Hindi / English)"
          >
            {isTranscribing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isRecording ? (
              <MicOff className="w-4 h-4" />
            ) : (
              <Mic className="w-4 h-4" />
            )}
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (inputText.trim() && !isSending) void sendQuery();
              }
            }}
            placeholder="Ask KPIs, overdue SLAs, token MH-MC-..., officer load..."
            disabled={isSending || isTranscribing}
            className="flex-1 min-h-[38px] max-h-[120px] resize-none overflow-y-auto text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#122429]/30 focus:border-[#122429]"
          />

          <button
            type="submit"
            disabled={!inputText.trim() || isSending || isTranscribing}
            className="p-2.5 rounded-xl bg-[#122429] hover:bg-[#1D353C] text-white shrink-0 disabled:opacity-40 cursor-pointer"
            title="Send command"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
