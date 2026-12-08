'use client';

import React, { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export interface AiPolicy {
  confidence_threshold: number;
  auto_triage: boolean;
  allow_auto_close: boolean;
  require_rag_citation: boolean;
  mandatory_vigilance_review: boolean;
  block_sensitive_auto_close: boolean;
  anti_corruption_watchlist: boolean;
  fallback_route: string;
  updated_by: string;
  updated_at: string;
}

export interface KbDoc {
  id: string;
  title: string;
  doc_type: string;
  version: string;
  pages: number;
  status: string;
  uploaded_by: string;
  created_at: string;
}

export interface WatchKeyword {
  id: string;
  keyword: string;
  category: string;
  blocks_auto_close: boolean;
}

export interface SlaCharterRow {
  id: string;
  category: string;
  label_en: string;
  hours: number;
  owner_role: string;
  emergency: boolean;
  pause_on_holiday: boolean;
}

export interface EscalationTier {
  id: number;
  tier: number;
  title: string;
  threshold_pct: number;
  notify_role: string;
  channel: string;
  active: boolean;
}

export interface HolidayRow {
  id: string;
  name_en: string;
  holiday_date: string;
  kind_label: string;
}

interface GovContextValue {
  maskPII: boolean;
  setMaskPII: (v: boolean) => void;
  ai: AiPolicy;
  updateAi: (patch: Partial<AiPolicy>) => void;
  docs: KbDoc[];
  addDoc: (doc: Omit<KbDoc, 'id' | 'created_at' | 'status'>) => void;
  keywords: WatchKeyword[];
  addKeyword: (keyword: string, category: string) => void;
  removeKeyword: (id: string) => void;
  slaRules: SlaCharterRow[];
  updateSlaRule: (id: string, patch: Partial<SlaCharterRow>) => void;
  tiers: EscalationTier[];
  updateTier: (id: number, patch: Partial<EscalationTier>) => void;
  holidays: HolidayRow[];
  addHoliday: (name_en: string, holiday_date: string, kind_label: string) => void;
  removeHoliday: (id: string) => void;
  loading: boolean;
  reloadGovernance: () => Promise<void>;
}

const DEFAULT_AI: AiPolicy = {
  confidence_threshold: 0.85,
  auto_triage: true,
  allow_auto_close: false,
  require_rag_citation: true,
  mandatory_vigilance_review: true,
  block_sensitive_auto_close: true,
  anti_corruption_watchlist: true,
  fallback_route: 'Fallback to Desk Operator',
  updated_by: 'Sachin Thorat (Admin)',
  updated_at: new Date().toISOString(),
};

const DEFAULT_DOCS: KbDoc[] = [
  { id: 'doc-1', title: 'District Schedule of Rates (DSR 2026)', doc_type: 'bylaw', version: 'v2.4', pages: 816, status: 'indexed', uploaded_by: 'Sachin Thorat', created_at: new Date().toISOString() },
  { id: 'doc-2', title: 'Solid Waste Management Rules 2016', doc_type: 'gr', version: 'v1.2', pages: 184, status: 'indexed', uploaded_by: 'Er. Anand Gaikwad', created_at: new Date().toISOString() },
  { id: 'doc-3', title: 'Maharashtra Nagarpalika Citizen Charter', doc_type: 'charter', version: 'v3.0', pages: 112, status: 'indexed', uploaded_by: 'Dr. Pravin Salunkhe', created_at: new Date().toISOString() },
  { id: 'doc-4', title: 'Maharashtra Municipal Councils SOP', doc_type: 'sop', version: 'v2.1', pages: 448, status: 'indexed', uploaded_by: 'Sachin Thorat', created_at: new Date().toISOString() },
];

const DEFAULT_KEYWORDS: WatchKeyword[] = [
  { id: 'kw-1', keyword: 'bribe', category: 'vigilance', blocks_auto_close: true },
  { id: 'kw-2', keyword: 'harassment', category: 'safety', blocks_auto_close: true },
  { id: 'kw-3', keyword: 'live wire', category: 'emergency', blocks_auto_close: true },
  { id: 'kw-4', keyword: 'corruption', category: 'vigilance', blocks_auto_close: true },
];

const DEFAULT_TIERS: EscalationTier[] = [
  { id: 1, tier: 1, title: 'Warning alert to ward officer', threshold_pct: 75, notify_role: 'Field JE', channel: 'SMS + console', active: true },
  { id: 2, tier: 2, title: 'Breach escalation to supervisor', threshold_pct: 100, notify_role: 'Supervisor', channel: 'SMS + email', active: true },
  { id: 3, tier: 3, title: 'Commissioner notice after breach', threshold_pct: 24, notify_role: 'Admin', channel: 'email + register entry', active: true },
];

const DEFAULT_HOLIDAYS: HolidayRow[] = [
  { id: 'hol-1', name_en: 'Maharashtra Day (Public Holiday)', holiday_date: '2026-05-01', kind_label: 'public' },
  { id: 'hol-2', name_en: 'Municipal Council Poll Day', holiday_date: '2026-11-30', kind_label: 'election' },
];

const GovContext = createContext<GovContextValue>({} as GovContextValue);

export function GovProvider({ children }: { children: ReactNode }) {
  const [maskPII, setMaskPII] = useState(false);
  const [ai, setAi] = useState<AiPolicy>(DEFAULT_AI);
  const [docs, setDocs] = useState<KbDoc[]>(DEFAULT_DOCS);
  const [keywords, setKeywords] = useState<WatchKeyword[]>(DEFAULT_KEYWORDS);
  const [slaRules, setSlaRules] = useState<SlaCharterRow[]>([]);
  const [tiers, setTiers] = useState<EscalationTier[]>(DEFAULT_TIERS);
  const [holidays, setHolidays] = useState<HolidayRow[]>(DEFAULT_HOLIDAYS);
  const [loading, setLoading] = useState(false);

  const reloadGovernance = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/gov?section=charter');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.slaRules)) setSlaRules(data.slaRules);
      }
    } catch {
      // keep existing state
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reloadGovernance();
  }, [reloadGovernance]);

  const updateAi = (patch: Partial<AiPolicy>) => {
    setAi((prev) => ({ ...prev, ...patch, updated_at: new Date().toISOString() }));
  };

  const addDoc = (doc: Omit<KbDoc, 'id' | 'created_at' | 'status'>) => {
    setDocs((prev) => [
      { ...doc, id: `doc-${Date.now()}`, status: 'indexed', created_at: new Date().toISOString() },
      ...prev,
    ]);
  };

  const addKeyword = (keyword: string, category: string) => {
    if (!keyword.trim()) return;
    setKeywords((prev) => [
      ...prev,
      { id: `kw-${Date.now()}`, keyword: keyword.trim().toLowerCase(), category, blocks_auto_close: true },
    ]);
  };

  const removeKeyword = (id: string) => {
    setKeywords((prev) => prev.filter((k) => k.id !== id));
  };

  const updateSlaRule = (id: string, patch: Partial<SlaCharterRow>) => {
    setSlaRules((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const updateTier = (id: number, patch: Partial<EscalationTier>) => {
    setTiers((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const addHoliday = (name_en: string, holiday_date: string, kind_label: string) => {
    setHolidays((prev) => [...prev, { id: `hol-${Date.now()}`, name_en, holiday_date, kind_label }]);
  };

  const removeHoliday = (id: string) => {
    setHolidays((prev) => prev.filter((h) => h.id !== id));
  };

  return (
    <GovContext.Provider
      value={{
        maskPII,
        setMaskPII,
        ai,
        updateAi,
        docs,
        addDoc,
        keywords,
        addKeyword,
        removeKeyword,
        slaRules,
        updateSlaRule,
        tiers,
        updateTier,
        holidays,
        addHoliday,
        removeHoliday,
        loading,
        reloadGovernance,
      }}
    >
      {children}
    </GovContext.Provider>
  );
}

export const useGov = () => useContext(GovContext);
