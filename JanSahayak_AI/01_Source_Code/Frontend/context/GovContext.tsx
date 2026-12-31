'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiGet } from '@/lib/ui-api';
import { useAuth } from '@/context/AuthContext';

export interface SlaRule {
  id: string;
  category: string;
  label_en: string;
  label_mr: string;
  label_hi: string;
  hours: number;
  is_emergency: boolean;
  pause_on_holiday: boolean;
  owner_role: string;
  updated_at: string;
}

export interface EscalationTier {
  id: number;
  tier: number;
  threshold_pct: number;
  action_label: string;
  notify_role: string;
  channel: string;
  active: boolean;
}

export interface Holiday {
  id: number;
  name_en: string;
  name_mr: string;
  holiday_date: string;
  pauses_sla: boolean;
  kind: string;
}

export interface AiSettings {
  id: number;
  confidence_threshold: number;
  auto_close_enabled: boolean;
  auto_triage_enabled: boolean;
  rag_citations_required: boolean;
  fallback_role: string;
  updated_by: string;
  updated_at: string;
}

export interface RagDoc {
  id: number;
  title: string;
  doc_type: string;
  version: string;
  pages: number;
  chunks: number;
  status: string;
  file_url: string | null;
  uploaded_by: string;
  created_at: string;
  indexed_at: string | null;
}

export interface Keyword {
  id: number;
  keyword: string;
  category: string;
  blocks_auto_close: boolean;
}

interface Ctx {
  maskPII: boolean;
  setMaskPII: (v: boolean) => void;
  slaRules: SlaRule[];
  tiers: EscalationTier[];
  holidays: Holiday[];
  ai: AiSettings | null;
  docs: RagDoc[];
  keywords: Keyword[];
  loading: boolean;
  reloadCharter: () => Promise<void>;
  reloadGovernance: () => Promise<void>;
}

const GovContext = createContext<Ctx>({} as Ctx);

export function GovProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [maskPII, setMaskState] = useState<boolean>(false);
  const [slaRules, setSlaRules] = useState<SlaRule[]>([]);
  const [tiers, setTiers] = useState<EscalationTier[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [docs, setDocs] = useState<RagDoc[]>([]);
  const [keywords, setKeywords] = useState<Keyword[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setMaskState(localStorage.getItem('js_mask_pii') === '1');
  }, []);

  const setMaskPII = useCallback((v: boolean) => {
    setMaskState(v);
    if (typeof window !== 'undefined') {
      localStorage.setItem('js_mask_pii', v ? '1' : '0');
    }
  }, []);

  const reloadCharter = useCallback(async () => {
    const d = await apiGet<{ rules: SlaRule[]; tiers: EscalationTier[]; holidays: Holiday[] }>('sla-rules');
    setSlaRules(d.rules);
    setTiers(d.tiers);
    setHolidays(d.holidays);
  }, []);

  const reloadGovernance = useCallback(async () => {
    const d = await apiGet<{ settings: AiSettings | null; documents: RagDoc[]; keywords: Keyword[] }>('governance');
    setAi(d.settings);
    setDocs(d.documents);
    setKeywords(d.keywords);
  }, []);

  useEffect(() => {
    if (!user || user.role === 'CITIZEN') {
      setLoading(false);
      return;
    }
    let active = true;
    Promise.all([reloadCharter(), reloadGovernance()])
      .catch(() => undefined)
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [user, reloadCharter, reloadGovernance]);

  const value = useMemo<Ctx>(
    () => ({ maskPII, setMaskPII, slaRules, tiers, holidays, ai, docs, keywords, loading, reloadCharter, reloadGovernance }),
    [maskPII, setMaskPII, slaRules, tiers, holidays, ai, docs, keywords, loading, reloadCharter, reloadGovernance]
  );

  return <GovContext.Provider value={value}>{children}</GovContext.Provider>;
}

export const useGov = () => useContext(GovContext);
