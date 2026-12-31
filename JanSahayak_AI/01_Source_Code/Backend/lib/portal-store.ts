// JanSahayak AI - Dual-Mode Shared Portal Governance & Interaction Store
// Uses PostgreSQL tables (Prisma) when DATABASE_URL points to Postgres/Neon so all
// laptops share the same state without local JSON drift.
// Falls back to local data/gov-store.json on SQLite so existing dev/test databases
// and SQLite test suites remain untouched and green without schema changes on dev.db.

import { prisma, isPostgresProvider } from '@/lib/prisma';
import { readGovStore, writeGovStore, type GovStoreData } from '@/lib/gov-store';

export type EscalationTierRecord = GovStoreData['tiers'][number];
export type HolidayRecord = GovStoreData['holidays'][number];
export type AiGovernanceSettingRecord = GovStoreData['ai_settings'];
export type RagDocumentRecord = GovStoreData['rag_documents'][number];
export type PolicyKeywordRecord = GovStoreData['keywords'][number];
export type StaffBeatRecord = GovStoreData['beats'][number];
export type StaffHandoverRecord = GovStoreData['handovers'][number];
export type VendorQuoteRecord = GovStoreData['quotes'][number];
export type ExpenditureRecordItem = GovStoreData['expenditures'][number];
export type CitizenFeedbackRecord = GovStoreData['feedbacks'][number];
export type PortalAnnouncementRecord = GovStoreData['announcements'][number];

function pg(): any {
  return prisma as any;
}

function toIso(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string' && val) return val;
  return new Date().toISOString();
}

function toIsoOrNull(val: unknown): string | null {
  if (!val) return null;
  return toIso(val);
}

function mapAiSetting(row: any): AiGovernanceSettingRecord {
  return {
    id: Number(row.id ?? 1),
    confidence_threshold: Number(row.confidence_threshold ?? 0.85),
    auto_close_enabled: Boolean(row.auto_close_enabled),
    auto_triage_enabled: row.auto_triage_enabled !== false,
    rag_citations_required: row.rag_citations_required !== false,
    fallback_role: String(row.fallback_role || 'desk_operator'),
    updated_by: String(row.updated_by || 'System'),
    updated_at: toIso(row.updated_at),
  };
}

function mapRagDoc(row: any): RagDocumentRecord {
  return {
    id: Number(row.id),
    title: String(row.title),
    doc_type: String(row.doc_type),
    version: String(row.version),
    pages: Number(row.pages ?? 1),
    chunks: Number(row.chunks ?? 0),
    status: String(row.status || 'uploaded'),
    file_url: row.file_url ?? null,
    uploaded_by: String(row.uploaded_by || 'Administrator'),
    created_at: toIso(row.created_at),
    indexed_at: toIsoOrNull(row.indexed_at),
  };
}

function mapFeedback(row: any): CitizenFeedbackRecord {
  return {
    id: Number(row.id),
    grievance_id: String(row.grievance_id),
    citizen_user_id: row.citizen_user_id ?? null,
    citizen_name: String(row.citizen_name || 'Citizen'),
    rating: Number(row.rating ?? 5),
    comment: String(row.comment || ''),
    reopened: Boolean(row.reopened),
    created_at: toIso(row.created_at),
  };
}

function mapAnnouncement(row: any): PortalAnnouncementRecord {
  return {
    id: Number(row.id),
    title_en: String(row.title_en),
    title_mr: String(row.title_mr),
    title_hi: String(row.title_hi),
    body_en: String(row.body_en),
    body_mr: String(row.body_mr),
    body_hi: String(row.body_hi),
    category: String(row.category),
    ward_id: row.ward_id ?? null,
    created_at: toIso(row.created_at),
  };
}

function mapHandover(row: any): StaffHandoverRecord {
  return {
    id: Number(row.id),
    staff_id: String(row.staff_id),
    staff_name: String(row.staff_name || 'Officer'),
    delegate_id: String(row.delegate_id),
    delegate_name: String(row.delegate_name || 'Relieving Officer'),
    from_date: String(row.from_date || ''),
    to_date: String(row.to_date || ''),
    reason: String(row.reason || ''),
    pending_count: Number(row.pending_count ?? 0),
    active: Boolean(row.active),
    created_at: toIso(row.created_at),
  };
}

function mapBeat(row: any): StaffBeatRecord {
  return {
    id: Number(row.id),
    staff_id: String(row.staff_id),
    staff_name: String(row.staff_name || 'Officer'),
    ward_id: String(row.ward_id),
    beat_note: String(row.beat_note || 'Primary beat'),
    created_at: toIso(row.created_at),
  };
}

function mapExpenditure(row: any): ExpenditureRecordItem {
  return {
    id: Number(row.id),
    grievance_id: String(row.grievance_id),
    approved_amount: Number(row.approved_amount ?? 0),
    actual_amount: Number(row.actual_amount ?? 0),
    bill_no: String(row.bill_no || ''),
    vendor: String(row.vendor || ''),
    paid_on: toIso(row.paid_on),
  };
}

function parseNumericId(raw: unknown): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// ----------------------------------------------------------------------------
// SLA Tiers & Holidays
// ----------------------------------------------------------------------------

export async function getSlaConfigStore(): Promise<{
  tiers: EscalationTierRecord[];
  holidays: HolidayRecord[];
}> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    return { tiers: store.tiers, holidays: store.holidays };
  }
  const [tiers, holidays] = await Promise.all([
    pg().slaEscalationTier.findMany({ orderBy: { tier: 'asc' } }),
    pg().holiday.findMany({ orderBy: [{ holiday_date: 'asc' }, { id: 'asc' }] }),
  ]);
  return {
    tiers: tiers.map((t: any) => ({
      id: Number(t.id),
      tier: Number(t.tier),
      threshold_pct: Number(t.threshold_pct),
      action_label: String(t.action_label),
      notify_role: String(t.notify_role),
      channel: String(t.channel),
      active: Boolean(t.active),
    })),
    holidays: holidays.map((h: any) => ({
      id: Number(h.id),
      name_en: String(h.name_en),
      name_mr: String(h.name_mr),
      holiday_date: String(h.holiday_date),
      pauses_sla: Boolean(h.pauses_sla),
      kind: String(h.kind || 'public'),
    })),
  };
}

export async function updateEscalationTier(
  id: unknown,
  patch: Partial<EscalationTierRecord>
): Promise<EscalationTierRecord | null> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    const idx = store.tiers.findIndex((t) => String(t.id) === String(id));
    if (idx < 0) return null;
    store.tiers[idx] = { ...store.tiers[idx], ...patch };
    writeGovStore(store);
    return store.tiers[idx];
  }
  const numId = parseNumericId(id);
  if (!numId) return null;
  const existing = await pg().slaEscalationTier.findUnique({ where: { id: numId } });
  if (!existing) return null;
  const updated = await pg().slaEscalationTier.update({
    where: { id: numId },
    data: {
      ...(patch.tier !== undefined ? { tier: Number(patch.tier) } : {}),
      ...(patch.threshold_pct !== undefined ? { threshold_pct: Number(patch.threshold_pct) } : {}),
      ...(patch.action_label !== undefined ? { action_label: String(patch.action_label) } : {}),
      ...(patch.notify_role !== undefined ? { notify_role: String(patch.notify_role) } : {}),
      ...(patch.channel !== undefined ? { channel: String(patch.channel) } : {}),
      ...(patch.active !== undefined ? { active: Boolean(patch.active) } : {}),
    },
  });
  return {
    id: Number(updated.id),
    tier: Number(updated.tier),
    threshold_pct: Number(updated.threshold_pct),
    action_label: String(updated.action_label),
    notify_role: String(updated.notify_role),
    channel: String(updated.channel),
    active: Boolean(updated.active),
  };
}

export async function createHoliday(input: {
  name_en: string;
  name_mr?: string;
  holiday_date: string;
  pauses_sla?: boolean;
  kind_label?: string;
  kind?: string;
}): Promise<HolidayRecord> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    const entry: HolidayRecord = {
      id: Date.now(),
      name_en: input.name_en,
      name_mr: input.name_mr || input.name_en,
      holiday_date: input.holiday_date,
      pauses_sla: input.pauses_sla !== false,
      kind: input.kind_label || input.kind || 'public',
    };
    store.holidays.push(entry);
    writeGovStore(store);
    return entry;
  }
  const nameEn = String(input.name_en || '').trim();
  const holidayDate = String(input.holiday_date || '').trim();
  const saved = await pg().holiday.upsert({
    where: { holiday_date_name_en: { holiday_date: holidayDate, name_en: nameEn } },
    create: {
      name_en: nameEn,
      name_mr: String(input.name_mr || nameEn),
      holiday_date: holidayDate,
      pauses_sla: input.pauses_sla !== false,
      kind: String(input.kind_label || input.kind || 'public'),
    },
    update: {
      name_mr: String(input.name_mr || nameEn),
      pauses_sla: input.pauses_sla !== false,
      kind: String(input.kind_label || input.kind || 'public'),
    },
  });
  return {
    id: Number(saved.id),
    name_en: String(saved.name_en),
    name_mr: String(saved.name_mr),
    holiday_date: String(saved.holiday_date),
    pauses_sla: Boolean(saved.pauses_sla),
    kind: String(saved.kind || 'public'),
  };
}

export async function deleteHoliday(id: unknown): Promise<void> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    store.holidays = store.holidays.filter((h) => String(h.id) !== String(id));
    writeGovStore(store);
    return;
  }
  const numId = parseNumericId(id);
  if (!numId) return;
  await pg().holiday.deleteMany({ where: { id: numId } });
}

// ----------------------------------------------------------------------------
// AI Governance Settings, RAG Documents & Blocking Keywords
// ----------------------------------------------------------------------------

const FALLBACK_AI_SETTINGS: AiGovernanceSettingRecord = {
  id: 1,
  confidence_threshold: 0.85,
  auto_close_enabled: false,
  auto_triage_enabled: true,
  rag_citations_required: true,
  fallback_role: 'desk_operator',
  updated_by: 'System',
  updated_at: new Date().toISOString(),
};

export async function getGovernanceStore(): Promise<{
  settings: AiGovernanceSettingRecord;
  documents: RagDocumentRecord[];
  keywords: PolicyKeywordRecord[];
}> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    return {
      settings: store.ai_settings,
      documents: store.rag_documents,
      keywords: store.keywords,
    };
  }
  const [settingsRow, docs, keywords] = await Promise.all([
    pg().aiGovernanceSetting.findUnique({ where: { id: 1 } }),
    pg().ragDocument.findMany({ orderBy: { created_at: 'desc' } }),
    pg().policyKeyword.findMany({ orderBy: { id: 'asc' } }),
  ]);
  return {
    settings: settingsRow ? mapAiSetting(settingsRow) : { ...FALLBACK_AI_SETTINGS, updated_at: new Date().toISOString() },
    documents: docs.map(mapRagDoc),
    keywords: keywords.map((k: any) => ({
      id: Number(k.id),
      keyword: String(k.keyword),
      category: String(k.category),
      blocks_auto_close: Boolean(k.blocks_auto_close),
    })),
  };
}

export async function updateAiGovernanceSettings(
  patch: Partial<AiGovernanceSettingRecord>
): Promise<AiGovernanceSettingRecord> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    store.ai_settings = {
      ...store.ai_settings,
      ...(patch.confidence_threshold !== undefined
        ? { confidence_threshold: Number(patch.confidence_threshold) }
        : {}),
      ...(patch.auto_close_enabled !== undefined ? { auto_close_enabled: !!patch.auto_close_enabled } : {}),
      ...(patch.auto_triage_enabled !== undefined ? { auto_triage_enabled: !!patch.auto_triage_enabled } : {}),
      ...(patch.rag_citations_required !== undefined
        ? { rag_citations_required: !!patch.rag_citations_required }
        : {}),
      ...(patch.fallback_role !== undefined ? { fallback_role: patch.fallback_role } : {}),
      ...(patch.updated_by !== undefined ? { updated_by: patch.updated_by } : {}),
      updated_at: new Date().toISOString(),
    };
    writeGovStore(store);
    return store.ai_settings;
  }
  const updateData = {
    ...(patch.confidence_threshold !== undefined
      ? { confidence_threshold: Number(patch.confidence_threshold) }
      : {}),
    ...(patch.auto_close_enabled !== undefined ? { auto_close_enabled: !!patch.auto_close_enabled } : {}),
    ...(patch.auto_triage_enabled !== undefined ? { auto_triage_enabled: !!patch.auto_triage_enabled } : {}),
    ...(patch.rag_citations_required !== undefined
      ? { rag_citations_required: !!patch.rag_citations_required }
      : {}),
    ...(patch.fallback_role !== undefined ? { fallback_role: String(patch.fallback_role) } : {}),
    ...(patch.updated_by !== undefined ? { updated_by: String(patch.updated_by) } : {}),
  };
  const saved = await pg().aiGovernanceSetting.upsert({
    where: { id: 1 },
    create: {
      id: 1,
      confidence_threshold:
        patch.confidence_threshold !== undefined ? Number(patch.confidence_threshold) : 0.85,
      auto_close_enabled: Boolean(patch.auto_close_enabled),
      auto_triage_enabled: patch.auto_triage_enabled !== false,
      rag_citations_required: patch.rag_citations_required !== false,
      fallback_role: String(patch.fallback_role || 'desk_operator'),
      updated_by: String(patch.updated_by || 'Administrator'),
    },
    update: updateData,
  });
  return mapAiSetting(saved);
}

export async function updateRagDocument(
  id: unknown,
  patch: Partial<RagDocumentRecord>
): Promise<RagDocumentRecord | null> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    const idx = store.rag_documents.findIndex((d) => String(d.id) === String(id));
    if (idx < 0) return null;
    store.rag_documents[idx] = {
      ...store.rag_documents[idx],
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.chunks !== undefined ? { chunks: Number(patch.chunks) } : {}),
      ...(patch.version !== undefined ? { version: patch.version } : {}),
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      indexed_at: new Date().toISOString(),
    };
    writeGovStore(store);
    return store.rag_documents[idx];
  }
  const numId = parseNumericId(id);
  if (!numId) return null;
  const existing = await pg().ragDocument.findUnique({ where: { id: numId } });
  if (!existing) return null;
  const updated = await pg().ragDocument.update({
    where: { id: numId },
    data: {
      ...(patch.status !== undefined ? { status: String(patch.status) } : {}),
      ...(patch.chunks !== undefined ? { chunks: Number(patch.chunks) } : {}),
      ...(patch.version !== undefined ? { version: String(patch.version) } : {}),
      ...(patch.title !== undefined ? { title: String(patch.title) } : {}),
      indexed_at: new Date(),
    },
  });
  return mapRagDoc(updated);
}

export async function createRagDocument(input: {
  title?: string;
  doc_type?: string;
  version?: string;
  pages?: number;
  file_url?: string | null;
  uploaded_by?: string;
}): Promise<RagDocumentRecord> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    const doc: RagDocumentRecord = {
      id: Date.now(),
      title: input.title || 'Untitled Document',
      doc_type: input.doc_type || 'bylaw',
      version: input.version || 'v1.0',
      pages: Number(input.pages) || 1,
      chunks: 0,
      status: 'uploaded',
      file_url: input.file_url || null,
      uploaded_by: input.uploaded_by || 'Administrator',
      created_at: new Date().toISOString(),
      indexed_at: null,
    };
    store.rag_documents.unshift(doc);
    writeGovStore(store);
    return doc;
  }
  const title = String(input.title || 'Untitled Document').trim();
  const version = String(input.version || 'v1.0').trim();
  const saved = await pg().ragDocument.upsert({
    where: { title_version: { title, version } },
    create: {
      title,
      doc_type: String(input.doc_type || 'bylaw'),
      version,
      pages: Number(input.pages) || 1,
      chunks: 0,
      status: 'uploaded',
      file_url: input.file_url || null,
      uploaded_by: String(input.uploaded_by || 'Administrator'),
    },
    update: {
      doc_type: String(input.doc_type || 'bylaw'),
      pages: Number(input.pages) || 1,
      file_url: input.file_url || null,
      uploaded_by: String(input.uploaded_by || 'Administrator'),
    },
  });
  return mapRagDoc(saved);
}

export async function deleteRagDocument(id: unknown): Promise<void> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    store.rag_documents = store.rag_documents.filter((d) => String(d.id) !== String(id));
    writeGovStore(store);
    return;
  }
  const numId = parseNumericId(id);
  if (!numId) return;
  await pg().ragDocument.deleteMany({ where: { id: numId } });
}

export async function createPolicyKeyword(input: {
  keyword: string;
  category?: string;
  blocks_auto_close?: boolean;
}): Promise<PolicyKeywordRecord> {
  const normalized = String(input.keyword || '').trim().toLowerCase();
  if (!isPostgresProvider()) {
    const store = readGovStore();
    const entry: PolicyKeywordRecord = {
      id: Date.now(),
      keyword: normalized,
      category: input.category || 'vigilance',
      blocks_auto_close: input.blocks_auto_close !== false,
    };
    store.keywords.push(entry);
    writeGovStore(store);
    return entry;
  }
  const saved = await pg().policyKeyword.upsert({
    where: { keyword: normalized },
    create: {
      keyword: normalized,
      category: String(input.category || 'vigilance'),
      blocks_auto_close: input.blocks_auto_close !== false,
    },
    update: {
      category: String(input.category || 'vigilance'),
      blocks_auto_close: input.blocks_auto_close !== false,
    },
  });
  return {
    id: Number(saved.id),
    keyword: String(saved.keyword),
    category: String(saved.category),
    blocks_auto_close: Boolean(saved.blocks_auto_close),
  };
}

export async function deletePolicyKeyword(id: unknown): Promise<void> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    store.keywords = store.keywords.filter((k) => String(k.id) !== String(id));
    writeGovStore(store);
    return;
  }
  const numId = parseNumericId(id);
  if (!numId) return;
  await pg().policyKeyword.deleteMany({ where: { id: numId } });
}

// ----------------------------------------------------------------------------
// Workforce Beats & Handovers
// ----------------------------------------------------------------------------

export async function getWorkforceStore(): Promise<{
  beats: StaffBeatRecord[];
  handovers: StaffHandoverRecord[];
}> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    return { beats: store.beats, handovers: store.handovers };
  }
  const [beats, handovers] = await Promise.all([
    pg().staffBeat.findMany({ orderBy: { created_at: 'asc' } }),
    pg().staffHandover.findMany({ orderBy: { created_at: 'desc' } }),
  ]);
  return {
    beats: beats.map(mapBeat),
    handovers: handovers.map(mapHandover),
  };
}

export async function createStaffBeat(input: {
  staff_id: string;
  staff_name?: string;
  ward_id: string;
  beat_note?: string;
}): Promise<StaffBeatRecord> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    const beat: StaffBeatRecord = {
      id: Date.now(),
      staff_id: String(input.staff_id),
      staff_name: input.staff_name || 'Officer',
      ward_id: String(input.ward_id),
      beat_note: input.beat_note || 'Primary beat',
      created_at: new Date().toISOString(),
    };
    store.beats.push(beat);
    writeGovStore(store);
    return beat;
  }
  const staffId = String(input.staff_id);
  const wardId = String(input.ward_id);
  const saved = await pg().staffBeat.upsert({
    where: { staff_id_ward_id: { staff_id: staffId, ward_id: wardId } },
    create: {
      staff_id: staffId,
      staff_name: String(input.staff_name || 'Officer'),
      ward_id: wardId,
      beat_note: String(input.beat_note || 'Primary beat'),
    },
    update: {
      staff_name: String(input.staff_name || 'Officer'),
      beat_note: String(input.beat_note || 'Primary beat'),
    },
  });
  return mapBeat(saved);
}

export async function deleteStaffBeat(id: unknown): Promise<void> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    store.beats = store.beats.filter((bt) => String(bt.id) !== String(id));
    writeGovStore(store);
    return;
  }
  const numId = parseNumericId(id);
  if (!numId) return;
  await pg().staffBeat.deleteMany({ where: { id: numId } });
}

export async function createStaffHandover(input: {
  staff_id: string;
  staff_name?: string;
  delegate_id: string;
  delegate_name?: string;
  from_date: string;
  to_date: string;
  reason?: string;
  pending_count?: number;
}): Promise<StaffHandoverRecord> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    store.handovers = store.handovers.map((h) =>
      String(h.staff_id) === String(input.staff_id) ? { ...h, active: false } : h
    );
    const entry: StaffHandoverRecord = {
      id: Date.now(),
      staff_id: String(input.staff_id),
      staff_name: input.staff_name || 'Officer',
      delegate_id: String(input.delegate_id),
      delegate_name: input.delegate_name || 'Relieving Officer',
      from_date: input.from_date,
      to_date: input.to_date,
      reason: input.reason || '',
      pending_count: Number(input.pending_count) || 0,
      active: true,
      created_at: new Date().toISOString(),
    };
    store.handovers.unshift(entry);
    writeGovStore(store);
    return entry;
  }
  const staffId = String(input.staff_id);
  const delegateId = String(input.delegate_id);
  const fromDate = String(input.from_date || '');
  const toDate = String(input.to_date || '');
  const saved = await prisma.$transaction(async (tx) => {
    const txAny = tx as any;
    await txAny.staffHandover.updateMany({
      where: { staff_id: staffId, active: true },
      data: { active: false },
    });
    return txAny.staffHandover.upsert({
      where: {
        staff_id_delegate_id_from_date_to_date: {
          staff_id: staffId,
          delegate_id: delegateId,
          from_date: fromDate,
          to_date: toDate,
        },
      },
      create: {
        staff_id: staffId,
        staff_name: String(input.staff_name || 'Officer'),
        delegate_id: delegateId,
        delegate_name: String(input.delegate_name || 'Relieving Officer'),
        from_date: fromDate,
        to_date: toDate,
        reason: String(input.reason || ''),
        pending_count: Number(input.pending_count) || 0,
        active: true,
      },
      update: {
        staff_name: String(input.staff_name || 'Officer'),
        delegate_name: String(input.delegate_name || 'Relieving Officer'),
        reason: String(input.reason || ''),
        pending_count: Number(input.pending_count) || 0,
        active: true,
      },
    });
  });
  return mapHandover(saved);
}

export async function updateStaffHandoverActive(
  id: unknown,
  active: boolean
): Promise<StaffHandoverRecord | null> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    const idx = store.handovers.findIndex((h) => String(h.id) === String(id));
    if (idx < 0) return null;
    store.handovers[idx].active = !!active;
    writeGovStore(store);
    return store.handovers[idx];
  }
  const numId = parseNumericId(id);
  if (!numId) return null;
  const existing = await pg().staffHandover.findUnique({ where: { id: numId } });
  if (!existing) return null;
  const updated = await pg().staffHandover.update({
    where: { id: numId },
    data: { active: !!active },
  });
  return mapHandover(updated);
}

export async function deleteStaffHandover(id: unknown): Promise<void> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    store.handovers = store.handovers.filter((h) => String(h.id) !== String(id));
    writeGovStore(store);
    return;
  }
  const numId = parseNumericId(id);
  if (!numId) return;
  await pg().staffHandover.deleteMany({ where: { id: numId } });
}

// ----------------------------------------------------------------------------
// Ledger: Vendor Quotes & Expenditures
// ----------------------------------------------------------------------------

export async function getLedgerStore(): Promise<{
  quotes: VendorQuoteRecord[];
  expenditures: ExpenditureRecordItem[];
}> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    return { quotes: store.quotes, expenditures: store.expenditures };
  }
  const [quotes, expenditures] = await Promise.all([
    pg().vendorQuote.findMany({ orderBy: { created_at: 'desc' } }),
    pg().expenditureRecord.findMany({ orderBy: { paid_on: 'desc' } }),
  ]);
  return {
    quotes: quotes.map((q: any) => ({
      id: Number(q.id),
      grievance_id: String(q.grievance_id),
      vendor: String(q.vendor),
      amount: Number(q.amount),
      gst_pct: Number(q.gst_pct ?? 18),
      validity_days: Number(q.validity_days ?? 30),
      remarks: String(q.remarks || ''),
      shortlisted: Boolean(q.shortlisted),
    })),
    expenditures: expenditures.map(mapExpenditure),
  };
}

export async function createExpenditureRecord(input: {
  grievance_id: string;
  approved_amount?: number;
  actual_amount?: number;
  bill_no?: string;
  vendor?: string;
}): Promise<ExpenditureRecordItem> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    const entry: ExpenditureRecordItem = {
      id: Date.now(),
      grievance_id: String(input.grievance_id),
      approved_amount: Number(input.approved_amount) || 0,
      actual_amount: Number(input.actual_amount) || 0,
      bill_no: input.bill_no || '',
      vendor: input.vendor || 'Municipal Contractor',
      paid_on: new Date().toISOString(),
    };
    store.expenditures.unshift(entry);
    writeGovStore(store);
    return entry;
  }
  const saved = await pg().expenditureRecord.create({
    data: {
      grievance_id: String(input.grievance_id),
      approved_amount: Number(input.approved_amount) || 0,
      actual_amount: Number(input.actual_amount) || 0,
      bill_no: String(input.bill_no || ''),
      vendor: String(input.vendor || 'Municipal Contractor'),
      paid_on: new Date(),
    },
  });
  return mapExpenditure(saved);
}

export async function updateExpenditureRecord(
  id: unknown,
  patch: { actual_amount?: number; bill_no?: string }
): Promise<ExpenditureRecordItem | null> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    const idx = store.expenditures.findIndex((e) => String(e.id) === String(id));
    if (idx < 0) return null;
    store.expenditures[idx] = {
      ...store.expenditures[idx],
      actual_amount: Number(patch.actual_amount) || 0,
      bill_no: patch.bill_no ?? store.expenditures[idx].bill_no,
    };
    writeGovStore(store);
    return store.expenditures[idx];
  }
  const numId = parseNumericId(id);
  if (!numId) return null;
  const existing = await pg().expenditureRecord.findUnique({ where: { id: numId } });
  if (!existing) return null;
  const updated = await pg().expenditureRecord.update({
    where: { id: numId },
    data: {
      actual_amount: Number(patch.actual_amount) || 0,
      ...(patch.bill_no !== undefined ? { bill_no: String(patch.bill_no) } : {}),
    },
  });
  return mapExpenditure(updated);
}

// ----------------------------------------------------------------------------
// Citizen Feedbacks & Portal Announcements
// ----------------------------------------------------------------------------

export async function listCitizenFeedbacks(
  grievanceIdOrIds?: string | string[] | null
): Promise<CitizenFeedbackRecord[]> {
  const ids = Array.isArray(grievanceIdOrIds)
    ? grievanceIdOrIds.map((v) => String(v)).filter(Boolean)
    : grievanceIdOrIds
    ? [String(grievanceIdOrIds)]
    : [];

  if (!isPostgresProvider()) {
    const store = readGovStore();
    if (ids.length === 0) return store.feedbacks;
    const set = new Set(ids);
    return store.feedbacks.filter((f) => set.has(String(f.grievance_id)));
  }

  const rows = await pg().citizenFeedback.findMany({
    where:
      ids.length > 0
        ? { OR: [{ grievance_id: { in: ids } }, { complaint_id: { in: ids } }] }
        : undefined,
    orderBy: { created_at: 'desc' },
  });
  return rows.map(mapFeedback);
}

export async function createCitizenFeedback(input: {
  grievance_id: string;
  complaint_id?: string | null;
  citizen_user_id?: string | null;
  citizen_name?: string;
  rating: number;
  comment: string;
  reopened: boolean;
}): Promise<CitizenFeedbackRecord> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    const entry: CitizenFeedbackRecord = {
      id: Date.now(),
      grievance_id: String(input.grievance_id),
      citizen_user_id: input.citizen_user_id ?? null,
      citizen_name: input.citizen_name || 'Citizen',
      rating: Number(input.rating) || 5,
      comment: String(input.comment || ''),
      reopened: Boolean(input.reopened),
      created_at: new Date().toISOString(),
    };
    store.feedbacks.unshift(entry);
    writeGovStore(store);
    return entry;
  }

  let resolvedComplaintId: string | null = input.complaint_id ?? null;
  if (!resolvedComplaintId && input.grievance_id) {
    const match = await prisma.complaint.findFirst({
      where: { OR: [{ id: String(input.grievance_id) }, { complaint_id: String(input.grievance_id) }] },
      select: { id: true },
    });
    resolvedComplaintId = match?.id ?? null;
  }

  const saved = await pg().citizenFeedback.create({
    data: {
      grievance_id: String(input.grievance_id),
      complaint_id: resolvedComplaintId,
      citizen_user_id: input.citizen_user_id ?? null,
      citizen_name: String(input.citizen_name || 'Citizen'),
      rating: Number(input.rating) || 5,
      comment: String(input.comment || ''),
      reopened: Boolean(input.reopened),
    },
  });
  return mapFeedback(saved);
}

export async function listPortalAnnouncements(): Promise<PortalAnnouncementRecord[]> {
  if (!isPostgresProvider()) {
    return readGovStore().announcements;
  }
  const rows = await pg().portalAnnouncement.findMany({ orderBy: { created_at: 'desc' } });
  return rows.map(mapAnnouncement);
}

// ----------------------------------------------------------------------------
// Per-User Upvotes (PostgreSQL ComplaintUpvote + legacy_upvote_offset)
// ----------------------------------------------------------------------------

export async function getUpvotesMap(complaintIds?: string[]): Promise<Record<string, number>> {
  if (!isPostgresProvider()) {
    return { ...readGovStore().upvotes };
  }
  const where = complaintIds && complaintIds.length > 0 ? { id: { in: complaintIds } } : undefined;
  const rows: any[] = await pg().complaint.findMany({
    where,
    select: {
      id: true,
      legacy_upvote_offset: true,
      _count: { select: { upvotes: true } },
    },
  });
  const map: Record<string, number> = {};
  for (const r of rows) {
    map[r.id] = Number(r.legacy_upvote_offset ?? 0) + Number(r._count?.upvotes ?? 0);
  }
  return map;
}

export async function toggleComplaintUpvote(
  complaintId: string,
  userId: string
): Promise<{ upvoted: boolean; upvotes: number }> {
  if (!isPostgresProvider()) {
    const store = readGovStore();
    const next = Math.max(0, Number(store.upvotes[complaintId] || 0) + 1);
    store.upvotes[complaintId] = next;
    writeGovStore(store);
    return { upvoted: true, upvotes: next };
  }

  return prisma.$transaction(async (tx) => {
    const txAny = tx as any;
    const existing = await txAny.complaintUpvote.findUnique({
      where: { complaint_id_user_id: { complaint_id: complaintId, user_id: userId } },
    });
    let upvoted = false;
    if (existing) {
      await txAny.complaintUpvote.delete({ where: { id: existing.id } });
      upvoted = false;
    } else {
      await txAny.complaintUpvote.create({
        data: { complaint_id: complaintId, user_id: userId },
      });
      upvoted = true;
    }
    const [complaint, rowCount] = await Promise.all([
      txAny.complaint.findUnique({
        where: { id: complaintId },
        select: { legacy_upvote_offset: true },
      }),
      txAny.complaintUpvote.count({ where: { complaint_id: complaintId } }),
    ]);
    return {
      upvoted,
      upvotes: Number(complaint?.legacy_upvote_offset ?? 0) + Number(rowCount ?? 0),
    };
  });
}

export async function setComplaintUpvoteCount(
  complaintId: string,
  desiredCount: number
): Promise<number> {
  const safeCount = Math.max(0, Math.floor(Number(desiredCount) || 0));
  if (!isPostgresProvider()) {
    const store = readGovStore();
    store.upvotes[complaintId] = safeCount;
    writeGovStore(store);
    return safeCount;
  }

  return prisma.$transaction(async (tx) => {
    const txAny = tx as any;
    const rowCount = Number(await txAny.complaintUpvote.count({ where: { complaint_id: complaintId } }));
    const nextOffset = Math.max(0, safeCount - rowCount);
    await txAny.complaint.update({
      where: { id: complaintId },
      data: { legacy_upvote_offset: nextOffset },
    });
    return nextOffset + rowCount;
  });
}

// ----------------------------------------------------------------------------
// Runtime Governance Config helper (async, DB-backed on PG)
// ----------------------------------------------------------------------------

export async function readRuntimeGovernanceStoreAsync(): Promise<{
  confidenceThreshold: number;
  confidenceThresholdSource: 'ADMIN_AI_SETTINGS' | 'ENV_FALLBACK';
  blockingKeywords: Array<{ keyword: string; category: string }>;
}> {
  const envThreshold = Number(process.env.AI_CONFIDENCE_THRESHOLD || 0.75);
  try {
    const { settings, keywords } = await getGovernanceStore();
    const storeThresh = Number(settings?.confidence_threshold);
    const validStoreThresh = !Number.isNaN(storeThresh) && storeThresh > 0 && storeThresh <= 1;
    const blockingKeywords = Array.isArray(keywords)
      ? keywords
          .filter((k) => k.blocks_auto_close && k.keyword)
          .map((k) => ({
            keyword: String(k.keyword).trim().toLowerCase(),
            category: String(k.category || 'vigilance'),
          }))
      : [];

    return {
      confidenceThreshold: validStoreThresh ? storeThresh : envThreshold,
      confidenceThresholdSource: validStoreThresh ? 'ADMIN_AI_SETTINGS' : 'ENV_FALLBACK',
      blockingKeywords,
    };
  } catch {
    return {
      confidenceThreshold: envThreshold,
      confidenceThresholdSource: 'ENV_FALLBACK',
      blockingKeywords: [],
    };
  }
}
