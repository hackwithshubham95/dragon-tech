'use client';

import type { UiGrievance } from './gov-ui-helpers';

export interface GovDashboardPayload {
  grievances: UiGrievance[];
  analytics: {
    total: number;
    open: number;
    resolved: number;
    closed: number;
    inProgress: number;
    pendingSanction: number;
    pendingSanctionAbove25k: number;
    pendingSanctionAbove25kValue: number;
    breached: number;
    atRisk: number;
    slaCompliance: number;
    avgResolutionHours: number;
    satisfaction: number;
    sanctionedBudget: number;
    reopenedCount: number;
    reopenedPct: number;
    activeWorks: number;
    emergency: number;
    deltas: { lodged: number; closed: number };
    byDept: Array<{
      department_id: string;
      code: string;
      name_en: string;
      sla_hours: number;
      total: number;
      resolved: number;
      breached: number;
      open: number;
      rate: number;
    }>;
    byWard: Array<{
      ward_id: string;
      code: string;
      name_en: string;
      total: number;
      resolved: number;
      breached: number;
      rate: number;
    }>;
    byCategory: Record<string, number>;
  };
  departments: Array<{ id: string; code: string; name: string; contact_email: string }>;
  wards: Array<{ id: string; code: string; name: string; department_id: string }>;
  staff: Array<{
    id: string;
    name: string;
    email: string;
    phone: string;
    role: string;
    designation: string;
    department_name: string;
    department_code: string;
    badge_no: string;
    is_available: boolean;
  }>;
  auditLogs: Array<{
    id: string;
    entity: string;
    entity_id: string;
    action: string;
    actor_name: string;
    actor_role: string;
    details: string;
    ip_hint: string;
    prev_hash: string;
    hash: string;
    created_at: string;
  }>;
  inspections: any[];
  approvals: any[];
  rootIncidents: any[];
  humanReviews: any[];
  announcements: Array<{
    id: string;
    category: string;
    title_en: string;
    title_mr: string;
    title_hi: string;
    body_en: string;
    created_at: string;
  }>;
}

export async function fetchGovDashboard(): Promise<GovDashboardPayload> {
  const res = await fetch('/api/gov', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error('Failed to load governance data');
  }
  return res.json();
}
