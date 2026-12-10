'use client';

import React from 'react';
import {
  CheckCircle2,
  Cpu,
  Database,
  FileSearch,
  Lock,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';

export interface ExplainabilityPanelProps {
  explainability?: {
    confidence: number | null;
    confidence_threshold: number;
    confidence_threshold_source?: string;
    policy_rule_id: string;
    policy_reasons: string[];
    flags: {
      sensitive: boolean;
      identity_hiding: boolean;
      public_safety: boolean;
      legal_or_enforcement: boolean;
      human_review_required: boolean;
      auto_resolve_approved: boolean;
    };
    provider_mode: string;
    model_used: string;
    retrieved_cases: Array<{
      case_id: string;
      similarity_score: number | null;
      retrieval_mode: string;
      match_rationale?: string;
    }>;
    auto_resolve_verdict: {
      ruleId: string;
      approved: boolean;
      targetStatus: string | null;
      resolutionSource?: string;
      resolutionText?: string;
      conditions: Array<{
        key: string;
        label: string;
        passed: boolean;
        detail: string;
      }>;
    } | null;
    ai_audit_records: Array<{
      id: string;
      action: string;
      agent_name: string;
      model_name: string;
      confidence: number | null;
      reasoning: string;
      created_at: string;
    }>;
    unverified_label?: string;
  } | null;
  viewMode?: string;
  variant?: 'light' | 'dark';
}

export default function ExplainabilityPanel({
  explainability,
  viewMode = 'PUBLIC_MASKED',
  variant = 'light',
}: ExplainabilityPanelProps) {
  const { t } = useI18n();
  if (!explainability) return null;

  const isDark = variant === 'dark';
  const cardCls = isDark
    ? 'bg-slate-950/90 border border-slate-800 text-slate-200 rounded-xl p-4 space-y-4 mb-6'
    : 'bg-white border border-slate-200 text-slate-800 rounded-2xl p-5 shadow-xs space-y-4';
  const subCls = isDark
    ? 'bg-slate-900/90 border border-slate-800 rounded-lg p-3'
    : 'bg-slate-50 border border-slate-200 rounded-xl p-3.5';
  const mutedCls = isDark ? 'text-slate-400' : 'text-slate-500';
  const headingCls = isDark ? 'text-white' : 'text-slate-900';

  const confPct =
    typeof explainability.confidence === 'number'
      ? `${Math.round(explainability.confidence * 100)}%`
      : '—';
  const threshPct = `${Math.round((explainability.confidence_threshold ?? 0.75) * 100)}%`;

  const flagEntries = [
    { key: 'sensitive', label: 'Sensitive', active: explainability.flags.sensitive },
    { key: 'identity_hiding', label: 'Identity Hiding', active: explainability.flags.identity_hiding },
    { key: 'public_safety', label: 'Public Safety', active: explainability.flags.public_safety },
    { key: 'legal_or_enforcement', label: 'Legal/Enforcement', active: explainability.flags.legal_or_enforcement },
    { key: 'human_review_required', label: 'Human Review', active: explainability.flags.human_review_required },
    { key: 'auto_resolve_approved', label: 'Auto-Resolve', active: explainability.flags.auto_resolve_approved },
  ];

  const verdict = explainability.auto_resolve_verdict;

  return (
    <div className={cardCls} data-testid="t10-explainability-panel">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-700/20">
        <div>
          <h3 className={`text-sm font-bold flex items-center gap-2 ${headingCls}`}>
            <FileSearch className="w-4 h-4 text-indigo-500" />
            {t('explainabilityTitle')}
          </h3>
          {viewMode === 'PUBLIC_MASKED' && (
            <p className={`text-[11px] flex items-center gap-1 mt-0.5 ${mutedCls}`}>
              <Lock className="w-3 h-3 text-amber-500" />
              {t('publicMaskedNotice')}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-semibold">
            {t('aiUnverifiedLabel')}
          </span>
          <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 font-mono">
            {t('providerModeLabel')}: {explainability.provider_mode} ({explainability.model_used})
          </span>
        </div>
      </div>

      {/* Row 1: Confidence vs Threshold + Policy Rule & Reasons */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className={subCls}>
          <span className={`text-[10px] font-bold uppercase tracking-wider block mb-1 ${mutedCls}`}>
            {t('confidenceVsThreshold')}
          </span>
          <div className="flex items-baseline gap-2">
            <span className={`text-lg font-extrabold font-mono ${headingCls}`}>{confPct}</span>
            <span className={`text-[11px] font-mono ${mutedCls}`}>vs &ge; {threshPct}</span>
          </div>
          <span className={`text-[10px] block mt-1 ${mutedCls}`}>
            Source: {explainability.confidence_threshold_source || 'ADMIN_AI_SETTINGS'}
          </span>
        </div>

        <div className={`${subCls} md:col-span-2`}>
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className={`text-[10px] font-bold uppercase tracking-wider ${mutedCls}`}>
              {t('policyRuleLabel')}
            </span>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30 font-bold">
              {explainability.policy_rule_id}
            </span>
          </div>
          <ul className="space-y-1 mt-1.5">
            {explainability.policy_reasons.map((reason, idx) => (
              <li key={idx} className="text-[12px] leading-snug">
                • {reason}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Row 2: Flags + Retrieved Precedents */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <div className={subCls}>
          <span className={`text-[10px] font-bold uppercase tracking-wider block mb-2 ${mutedCls}`}>
            {t('flagsLabel')}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {flagEntries.map((f) => (
              <span
                key={f.key}
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  f.active
                    ? f.key === 'auto_resolve_approved'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                    : isDark
                    ? 'bg-slate-800 text-slate-400 border-slate-700'
                    : 'bg-white text-slate-500 border-slate-200'
                }`}
              >
                {f.label}: {f.active ? 'TRUE' : 'false'}
              </span>
            ))}
          </div>
        </div>

        <div className={subCls}>
          <span className={`text-[10px] font-bold uppercase tracking-wider block mb-2 flex items-center gap-1.5 ${mutedCls}`}>
            <Database className="w-3.5 h-3.5 text-emerald-500" />
            {t('retrievedPrecedentsLabel')}
          </span>
          {explainability.retrieved_cases.length === 0 ? (
            <p className={`text-[11px] italic ${mutedCls}`}>None linked</p>
          ) : (
            <div className="space-y-1.5">
              {explainability.retrieved_cases.map((rc, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono font-bold">{rc.case_id}</span>
                  <span className={mutedCls}>{rc.retrieval_mode}</span>
                  <span className="font-mono font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                    {rc.similarity_score !== null ? `Score ${(rc.similarity_score * 100).toFixed(0)}%` : 'Precedent'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Row 3: Auto-Resolve Condition Verdict (T7) */}
      {verdict && (
        <div className={subCls}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <span className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${headingCls}`}>
              {verdict.approved ? (
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-amber-500" />
              )}
              {t('autoResolveVerdictLabel')} ({verdict.ruleId})
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                verdict.approved
                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40'
                  : 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/40'
              }`}
            >
              {verdict.approved ? `${t('conditionPassedLabel')} -> ${verdict.targetStatus}` : `${t('conditionBlockedLabel')} (Human Workflow)`}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
            {verdict.conditions.map((c) => (
              <div
                key={c.key}
                className={`p-2 rounded border flex items-start gap-2 ${
                  c.passed
                    ? 'border-emerald-500/25 bg-emerald-500/5'
                    : 'border-rose-500/30 bg-rose-500/10'
                }`}
              >
                {c.passed ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                )}
                <div>
                  <span className="font-semibold block">{c.label}</span>
                  <span className={`text-[10px] block ${mutedCls}`}>{c.detail}</span>
                </div>
              </div>
            ))}
          </div>

          {verdict.resolutionText && (
            <p className={`mt-2.5 text-[11px] p-2 rounded border border-amber-500/30 bg-amber-500/10`}>
              {verdict.resolutionText}
            </p>
          )}
        </div>
      )}

      {/* Row 4: T3 AI_SYSTEM Audit Records */}
      {explainability.ai_audit_records.length > 0 && (
        <div className={subCls}>
          <span className={`text-[10px] font-bold uppercase tracking-wider block mb-2 flex items-center gap-1.5 ${mutedCls}`}>
            <Cpu className="w-3.5 h-3.5 text-indigo-500" />
            {t('aiAuditRecordsLabel')} ({explainability.ai_audit_records.length})
          </span>
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1 text-[11px]">
            {explainability.ai_audit_records.map((rec) => (
              <div key={rec.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-slate-500/15 pb-1 last:border-b-0">
                <div className="flex-1">
                  <span className="font-mono font-bold text-indigo-500 mr-1.5">{rec.agent_name}</span>
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-500/10 mr-1.5">{rec.model_name}</span>
                  <span>{rec.reasoning}</span>
                </div>
                {typeof rec.confidence === 'number' && (
                  <span className="font-mono text-[10px] shrink-0">{Math.round(rec.confidence * 100)}%</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
