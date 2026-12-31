// HackFusion 4.0 — Extension 06: Recurring Hotspots & Possible Root Causes
// Separates:
//  - SINGLE_INCIDENT_CLUSTER: multiple reports of the SAME event within <= 14 days
//  - RECURRING_HOTSPOT: separate incidents returning to the same locality/ward >= 21 days apart
//    (or after earlier repair/closure) — cites exact case IDs, dates, locations, states uncertainty,
//    and proposes a preventive inspection for officer review.

import { prisma } from '@/lib/prisma';

export interface HotspotGroup {
  patternType: 'SINGLE_INCIDENT_CLUSTER' | 'RECURRING_HOTSPOT';
  locality: string;
  categories: string[];
  caseCount: number;
  spanDays: number;
  possibleRootCause: string;
  uncertaintyStatement: string;
  recommendedAction: string;
  cases: Array<{
    complaint_id: string;
    date: string;
    location: string;
    category: string;
    status: string;
  }>;
}

function normalizeLocality(loc: string): string {
  const s = (loc || '')
    .toLowerCase()
    .replace(/\b(?:ward|prabhag)\s*(?:no\.?|number)?\s*\d+\b/gi, '')
    .replace(/[^a-z0-9\u0900-\u097F\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Prefer canonical named locality (e.g. "Lane 4, Near Maruti Mandir, Shivaji Nagar" -> "shivaji nagar")
  const namedMatch = s.match(
    /\b([a-z\u0900-\u097F]{3,})\s+(nagar|negar|chowk|chauk|road|marg|colony|market|bazar|bazaar|square|stand|station|naka|garden|park)\b/i
  );
  if (namedMatch) {
    const prefix = namedMatch[1].toLowerCase();
    const suffix = namedMatch[2].toLowerCase() === 'negar' ? 'nagar' : namedMatch[2].toLowerCase();
    if (!['near', 'opp', 'opposite', 'behind', 'beside', 'lane', 'galli', 'gali', 'main', 'old', 'new'].includes(prefix)) {
      return `${prefix} ${suffix}`;
    }
  }

  const stop = new Set(['near', 'opp', 'opposite', 'behind', 'beside', 'lane', 'galli', 'gali', 'ward', 'prabhag', 'plot', 'open', 'the', 'and', 'for']);
  const tokens = s.split(' ').filter((w) => w.length >= 3 && !stop.has(w));
  return tokens.slice(0, 2).join(' ') || 'nanded area';
}

function isInfraFamily(cat: string): string {
  const l = (cat || '').toLowerCase();
  if (/water|pipe|leak|road|pothole|drain|sinkhole|gutter/.test(l)) return 'WATER_ROAD_SUBSURFACE';
  if (/light|electric|wire|pole/.test(l)) return 'ELECTRICAL_FEEDER';
  if (/garbage|waste|litter|dump/.test(l)) return 'WASTE_COLLECTION';
  return l.slice(0, 20) || 'GENERAL';
}

export async function analyzeHotspots(): Promise<{
  singleIncidents: HotspotGroup[];
  recurringHotspots: HotspotGroup[];
}> {
  const [liveComplaints, histRows] = await Promise.all([
    prisma.complaint.findMany({
      where: { status: { not: 'DRAFT' } },
      orderBy: { created_at: 'asc' },
      select: {
        complaint_id: true,
        category: true,
        location: true,
        status: true,
        created_at: true,
      },
      take: 250,
    }),
    prisma.mockGrievanceHistory.findMany({
      where: { submission_date: { not: null } },
      orderBy: { submission_date: 'asc' },
      select: {
        grievance_id: true,
        category: true,
        broad_location_locality: true,
        broad_location_taluka: true,
        status: true,
        submission_date: true,
      },
      take: 150,
    }),
  ]);

  const combined = [
    ...liveComplaints.map((c) => ({
      id: c.complaint_id,
      date: c.created_at,
      location: c.location,
      category: c.category,
      status: c.status,
    })),
    ...histRows
      .filter((h) => h.submission_date)
      .map((h) => ({
        id: h.grievance_id,
        date: h.submission_date as Date,
        location: `${h.broad_location_locality || ''} ${h.broad_location_taluka || ''}`.trim(),
        category: h.category,
        status: h.status,
      })),
  ].sort((a, b) => a.date.getTime() - b.date.getTime());

  const buckets = new Map<string, typeof combined>();
  for (const row of combined) {
    const locKey = normalizeLocality(row.location);
    const fam = isInfraFamily(row.category);
    const key = `${locKey}::${fam}`;
    const list = buckets.get(key) || [];
    list.push(row);
    buckets.set(key, list);
  }

  const singleIncidents: HotspotGroup[] = [];
  const recurringHotspots: HotspotGroup[] = [];

  buckets.forEach((items, key) => {
    if (items.length < 2) return;
    const [locality, fam] = key.split('::');
    const firstMs = items[0].date.getTime();
    const lastMs = items[items.length - 1].date.getTime();
    const spanDays = Math.round((lastMs - firstMs) / 86400_000);
    const categories = Array.from(new Set(items.map((x) => x.category)));

    const casesPayload = items.slice(0, 6).map((x) => ({
      complaint_id: x.id,
      date: x.date.toISOString().slice(0, 10),
      location: x.location,
      category: x.category,
      status: x.status,
    }));

    if (spanDays >= 21) {
      recurringHotspots.push({
        patternType: 'RECURRING_HOTSPOT',
        locality,
        categories,
        caseCount: items.length,
        spanDays,
        possibleRootCause:
          fam === 'WATER_ROAD_SUBSURFACE'
            ? 'Possible aging/damaged underground water main or recurring sub-base subsidence beneath the road surface.'
            : fam === 'ELECTRICAL_FEEDER'
              ? 'Possible recurring feeder fault, overloaded junction, or aging streetlight wiring.'
              : 'Possible systemic collection-schedule gap or recurring dumping spot.',
        uncertaintyStatement:
          'Hypothesis based on recurring spatial-temporal pattern only — NOT proven until confirmed by a physical engineering inspection.',
        recommendedAction: 'Propose preventive inspection for officer review before scheduling another temporary patch.',
        cases: casesPayload,
      });
    } else if (spanDays <= 14) {
      singleIncidents.push({
        patternType: 'SINGLE_INCIDENT_CLUSTER',
        locality,
        categories,
        caseCount: items.length,
        spanDays,
        possibleRootCause: 'Multiple citizen reports likely describing the same active event.',
        uncertaintyStatement: 'Grouping is suggestive; each citizen ticket stays individually tracked and identifiable.',
        recommendedAction: 'Link under a single RootIncident to avoid duplicate field dispatches (do NOT treat as recurring infrastructure failure).',
        cases: casesPayload,
      });
    }
  });

  // Sort most notable & freshest patterns first (show up to 20 so newly submitted clusters aren't hidden)
  const latestMs = (g: HotspotGroup) => {
    const dates = g.cases.map((c) => new Date(c.date).getTime()).filter((n) => !Number.isNaN(n));
    return dates.length > 0 ? Math.max(...dates) : 0;
  };
  recurringHotspots.sort((a, b) => b.caseCount - a.caseCount || b.spanDays - a.spanDays || latestMs(b) - latestMs(a));
  singleIncidents.sort((a, b) => b.caseCount - a.caseCount || latestMs(b) - latestMs(a));

  return {
    singleIncidents: singleIncidents.slice(0, 20),
    recurringHotspots: recurringHotspots.slice(0, 20),
  };
}

/** Proposes a preventive inspection task for officer review (never auto-executes work orders). */
export async function proposePreventiveInspection(params: {
  complaintId: string;
  locality: string;
  possibleRootCause: string;
  citedCaseIds: string[];
}) {
  const complaint = await prisma.complaint.findFirst({
    where: { OR: [{ id: params.complaintId }, { complaint_id: params.complaintId }] },
  });
  if (!complaint) throw new Error('Complaint not found.');

  const review = await prisma.humanReview.create({
    data: {
      complaint_id: complaint.id,
      review_reason: `[PREVENTIVE_INSPECTION_PROPOSAL] Recurring hotspot in '${params.locality}' citing ${params.citedCaseIds.join(', ')}. ${params.possibleRootCause} (Uncertainty: requires physical verification.)`.slice(0, 450),
      recommendation: 'APPROVE_PREVENTIVE_INSPECTION',
      status: 'PENDING',
    },
  });

  await prisma.complaintEvent.create({
    data: {
      complaint_id: complaint.id,
      event_type: 'PREVENTIVE_INSPECTION_PROPOSED',
      actor_role: 'AI_SYSTEM',
      description: `Proposed preventive inspection for recurring hotspot '${params.locality}' (cited: ${params.citedCaseIds.join(', ')}). Awaiting officer review.`,
    },
  });

  return review;
}
