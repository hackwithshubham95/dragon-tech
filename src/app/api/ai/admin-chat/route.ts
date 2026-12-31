// JanSahayak AI - Admin Operations Copilot API
// Dedicated staff/admin AI assistant completely separate from the citizen grievance intake chatbot.
// Strictly RBAC-scoped via requireStaff(), redacts sensitive PII for unauthorized viewers,
// grounds every answer in live PostgreSQL metrics/records, and enforces read-only guard on mutations.

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';
import { isReadOnlyStaffRole, requireStaff, type ServerSessionUser } from '@/lib/server-auth';
import { getActivePolicyVersion } from '@/lib/services/live-policy-engine';
import { isSiteInspectionRequired } from '@/lib/services/work-progress-service';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const CLOSED_STATUSES = new Set(['CLOSED', 'CANCELLED_WITH_REASON']);
const RESOLVED_STATUSES = new Set(['RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'CLOSED']);

const DEPT_KEYWORDS: Array<{ code: string; pattern: RegExp }> = [
  { code: 'ELE', pattern: /\b(ele|electric|electrical|street ?lights?|lights?|lamp|pole|wiring)\b/i },
  { code: 'PWD', pattern: /\b(pwd|roads?|potholes?|bridge|footpath|asphalt|pavement|public ?works)\b/i },
  { code: 'SWM', pattern: /\b(swm|garbage|solid ?waste|waste|trash|bin|dump|compost)\b/i },
  { code: 'WTR', pattern: /\b(wtr|water|pipes?|pipeline|tap|supply|leak|leakage)\b/i },
  { code: 'SAN', pattern: /\b(san|sanitary|sanitation|drain|drainage|sewage|sewer|gutter|wastewater|stormwater)\b/i },
];

const TRANSFER_INTENT_RE =
  /\b(transfer|forward|move|shift|reassign|migrate|hand ?over|send all|route)\b|change.*(dept|department)|वर्ग|पाठवा|हस्तांतर|बदला|स्थानांतर|भेज/i;

function extractDepartmentMentions(message: string): Array<{ code: string; index: number; prep: 'from' | 'to' | '' }> {
  const hits: Array<{ code: string; index: number; prep: 'from' | 'to' | '' }> = [];
  for (const d of DEPT_KEYWORDS) {
    const re = new RegExp(d.pattern.source, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(message)) !== null) {
      const before = message.slice(Math.max(0, m.index - 18), m.index).toLowerCase();
      let prep: 'from' | 'to' | '' = '';
      if (/\b(to|into|towards|onto)\s+(?:the\s+)?$/.test(before)) prep = 'to';
      else if (/\bfrom\s+(?:the\s+)?$/.test(before)) prep = 'from';
      hits.push({ code: d.code, index: m.index, prep });
    }
  }
  hits.sort((a, b) => a.index - b.index);
  // Deduplicate adjacent identical codes
  const dedup: typeof hits = [];
  for (const h of hits) {
    if (!dedup.length || dedup[dedup.length - 1].code !== h.code) dedup.push(h);
  }
  return dedup;
}

function parseTransferDepartments(message: string): { fromCode: string | null; toCode: string | null } {
  const mentions = extractDepartmentMentions(message);
  if (mentions.length === 0) return { fromCode: null, toCode: null };
  if (mentions.length === 1) {
    return { fromCode: null, toCode: mentions[0].code };
  }
  const explicitTo = mentions.find((m) => m.prep === 'to');
  const explicitFrom = mentions.find((m) => m.prep === 'from');
  if (explicitFrom && explicitTo && explicitFrom.code !== explicitTo.code) {
    return { fromCode: explicitFrom.code, toCode: explicitTo.code };
  }
  if (explicitTo) {
    const other = mentions.find((m) => m.code !== explicitTo.code);
    if (other) return { fromCode: other.code, toCode: explicitTo.code };
  }
  const first = mentions[0].code;
  const second = mentions.find((m) => m.code !== first)?.code || null;
  return { fromCode: first, toCode: second };
}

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
  hasBeforePhoto?: boolean;
  hasAfterPhoto?: boolean;
  siteInspectionRequired?: boolean;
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

interface AdminLinkChip {
  label: string;
  href: string;
}

function collectGoogleKeys(): string[] {
  const raw = [
    process.env.GEMINI_API_KEY || '',
    process.env.GEMINI_API_KEY_2 || '',
    process.env.GEMINI_API_KEY_3 || '',
    process.env.AI_PROVIDER_KEY || '',
    ...(process.env.GEMINI_API_KEYS || '').split(','),
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const t = item.trim();
    if (!t || t === 'mock' || seen.has(t)) continue;
    if (!t.startsWith('AIza') && !t.startsWith('AQ.')) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

function safeCard(c: any, user: ServerSessionUser, nowMs: number): AdminCaseCard {
  const isSens = SecurityGuard.isSensitiveComplaintRecord(c);
  const allowed = !isSens || SecurityGuard.isAuthorizedSensitiveViewer(user, c);
  const evidenceRows = Array.isArray(c.evidence) ? c.evidence : [];
  const afterEv = evidenceRows.find((e: any) => String(e?.role || '').toUpperCase() === 'AFTER');
  const beforeEv = evidenceRows.find((e: any) => String(e?.role || '').toUpperCase() === 'BEFORE');
  const isClosed = CLOSED_STATUSES.has(c.status);
  const overdue = !isClosed && !RESOLVED_STATUSES.has(c.status) && new Date(c.sla_deadline).getTime() < nowMs;

  return {
    id: c.id,
    token: c.complaint_id,
    title: allowed ? String(c.description || c.category || '').slice(0, 90) : 'Restricted sensitive case',
    deptCode: c.department?.code || 'GEN',
    deptName: c.department?.name || 'General',
    priority: c.priority || 'MEDIUM',
    status: c.status,
    officer: allowed ? c.assigned_officer?.user?.name || null : null,
    slaDeadline: new Date(c.sla_deadline).toISOString(),
    overdue,
    sensitive: isSens,
    redacted: !allowed,
    evidenceVerdict: allowed ? afterEv?.verification_status || null : null,
    hasBeforePhoto: allowed ? Boolean(beforeEv) : false,
    hasAfterPhoto: allowed ? Boolean(afterEv) : false,
    siteInspectionRequired: isSiteInspectionRequired(c.priority, c.urgency),
  };
}

function buildDepartmentScope(user: ServerSessionUser) {
  if (
    (user.role === 'FIELD_OFFICER' || user.role === 'DEPARTMENT_SUPERVISOR') &&
    user.department_id
  ) {
    return { department_id: user.department_id };
  }
  return {};
}

async function buildAdminSnapshot(user: ServerSessionUser) {
  const nowMs = Date.now();
  const whereScope = buildDepartmentScope(user);

  const [complaints, policyVersion, pendingReviewsCount] = await Promise.all([
    prisma.complaint.findMany({
      where: whereScope,
      include: {
        department: { select: { id: true, code: true, name: true } },
        assigned_officer: { include: { user: { select: { name: true } } } },
        evidence: {
          orderBy: { created_at: 'desc' },
          take: 4,
          select: { role: true, verification_status: true },
        },
      },
      orderBy: { created_at: 'desc' },
      take: 500,
    }),
    getActivePolicyVersion().catch(() => 'V1'),
    prisma.humanReview.count({
      where: {
        status: 'PENDING',
        ...(Object.keys(whereScope).length > 0 ? { complaint: whereScope } : {}),
      },
    }),
  ]);

  let openCount = 0;
  let closedCount = 0;
  let resolvedAwaitingCount = 0;
  let overdueCount = 0;
  let escalatedCount = 0;
  let unassignedCount = 0;
  let criticalHighOpen = 0;

  const deptMap: Record<string, { code: string; name: string; total: number; open: number; overdue: number; unassigned: number }> = {};
  const priorityMap: Record<string, number> = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
  const officerLoad: Record<string, { name: string; dept: string; open: number; overdue: number }> = {};

  const overdueList: AdminCaseCard[] = [];
  const unassignedList: AdminCaseCard[] = [];
  const reviewList: AdminCaseCard[] = [];
  const flaggedPhotoList: AdminCaseCard[] = [];

  for (const c of complaints) {
    const code = c.department?.code || 'GEN';
    if (!deptMap[code]) {
      deptMap[code] = { code, name: c.department?.name || 'General', total: 0, open: 0, overdue: 0, unassigned: 0 };
    }
    deptMap[code].total++;

    const pKey = String(c.priority || 'MEDIUM').toUpperCase();
    if (pKey in priorityMap) priorityMap[pKey]++;

    const isClosed = CLOSED_STATUSES.has(c.status);
    const isResolved = RESOLVED_STATUSES.has(c.status);
    const isOverdue = !isResolved && !isClosed && new Date(c.sla_deadline).getTime() < nowMs;
    const isEscalated = c.status === 'ESCALATED' || (c.escalation_level || 0) > 0;
    const isUnassigned = !c.assigned_officer_id && !isClosed && !isResolved;
    const isOpen = !isClosed && !isResolved;

    if (isClosed) closedCount++;
    else if (isResolved) resolvedAwaitingCount++;
    else openCount++;

    if (isOverdue) {
      overdueCount++;
      deptMap[code].overdue++;
    }
    if (isEscalated && !isClosed) escalatedCount++;
    if (isUnassigned) {
      unassignedCount++;
      deptMap[code].unassigned++;
    }
    if (isOpen && (pKey === 'CRITICAL' || pKey === 'HIGH')) criticalHighOpen++;
    if (isOpen) deptMap[code].open++;

    const card = safeCard(c, user, nowMs);
    if (isOpen && c.assigned_officer?.user?.name && !card.redacted) {
      const oName = c.assigned_officer.user.name;
      if (!officerLoad[oName]) {
        officerLoad[oName] = { name: oName, dept: code, open: 0, overdue: 0 };
      }
      officerLoad[oName].open++;
      if (isOverdue) officerLoad[oName].overdue++;
    }

    if ((isOverdue || isEscalated) && !isClosed && overdueList.length < 8) overdueList.push(card);
    if (isUnassigned && unassignedList.length < 8) unassignedList.push(card);
    if (c.status === 'HUMAN_REVIEW_REQUIRED' && reviewList.length < 8) reviewList.push(card);
    if (
      (card.evidenceVerdict === 'SUSPICIOUS' || card.evidenceVerdict === 'UNCERTAIN') &&
      flaggedPhotoList.length < 8
    ) {
      flaggedPhotoList.push(card);
    }
  }

  return {
    scopeLabel:
      Object.keys(whereScope).length > 0
        ? `${Object.values(deptMap)[0]?.name || 'Department'} scope`
        : 'All Municipal Departments',
    policyVersion,
    kpis: {
      total: complaints.length,
      open: openCount,
      resolvedAwaiting: resolvedAwaitingCount,
      closed: closedCount,
      overdue: overdueCount,
      escalated: escalatedCount,
      unassigned: unassignedCount,
      criticalHighOpen,
      pendingHumanReviews: pendingReviewsCount,
    },
    departments: Object.values(deptMap).sort((a, b) => b.open - a.open),
    priorities: priorityMap,
    officers: Object.values(officerLoad).sort((a, b) => b.open - a.open).slice(0, 8),
    overdueList,
    unassignedList,
    reviewList,
    flaggedPhotoList,
    complaintsRaw: complaints,
  };
}

function buildActionChips(card: AdminCaseCard, readOnly: boolean): AdminActionChip[] {
  if (readOnly || card.redacted || CLOSED_STATUSES.has(card.status)) return [];
  const chips: AdminActionChip[] = [];
  if (card.status !== 'ESCALATED') {
    chips.push({
      id: `esc-${card.id}`,
      label: 'Escalate Case',
      action: 'ESCALATE_CASE',
      complaintId: card.id,
      complaintToken: card.token,
      tone: 'rose',
    });
  }
  if (card.priority !== 'HIGH' && card.priority !== 'CRITICAL') {
    chips.push({
      id: `pri-high-${card.id}`,
      label: 'Set HIGH (adds Inspection)',
      action: 'SET_PRIORITY',
      complaintId: card.id,
      complaintToken: card.token,
      priority: 'HIGH',
      tone: 'amber',
    });
  } else {
    chips.push({
      id: `pri-med-${card.id}`,
      label: 'Set MEDIUM (skip Inspection)',
      action: 'SET_PRIORITY',
      complaintId: card.id,
      complaintToken: card.token,
      priority: 'MEDIUM',
      tone: 'teal',
    });
  }
  return chips;
}

async function askGeminiAdminCopilot(params: {
  message: string;
  history: Array<{ role: string; content: string }>;
  snapshot: Awaited<ReturnType<typeof buildAdminSnapshot>>;
  user: ServerSessionUser;
  language: string;
}): Promise<string | null> {
  const keys = collectGoogleKeys();
  if (keys.length === 0) return null;

  const { snapshot, user, language, message, history } = params;
  const compactContext = {
    operator: { name: user.name, role: user.role, scope: snapshot.scopeLabel },
    policy_version: snapshot.policyVersion,
    kpis: snapshot.kpis,
    departments: snapshot.departments,
    priorities: snapshot.priorities,
    top_officers: snapshot.officers,
    top_overdue_or_escalated: snapshot.overdueList.map((c) => ({
      token: c.token,
      dept: c.deptCode,
      priority: c.priority,
      status: c.status,
      overdue: c.overdue,
      officer: c.officer || 'Unassigned',
    })),
    pending_human_reviews: snapshot.reviewList.map((c) => ({
      token: c.token,
      dept: c.deptCode,
      priority: c.priority,
    })),
    unassigned_samples: snapshot.unassignedList.map((c) => ({
      token: c.token,
      dept: c.deptCode,
      priority: c.priority,
    })),
    flagged_evidence_photos: snapshot.flaggedPhotoList.map((c) => ({
      token: c.token,
      verdict: c.evidenceVerdict,
    })),
    workflow_rule:
      'LOW and MEDIUM priority complaints skip Stage 3 Site Inspection (7-stage workflow). HIGH and CRITICAL priority complaints include Stage 3 Site Inspection (8-stage workflow).',
  };

  const langRule =
    language === 'mr'
      ? 'Respond cleanly in Marathi (keep exact tokens like MH-MC-... and numbers in standard digits).'
      : language === 'hi'
        ? 'Respond cleanly in Hindi (keep exact tokens like MH-MC-... and numbers in standard digits).'
        : 'Respond cleanly in concise English.';

  const systemPrompt = [
    'You are **JanSahayak Admin Copilot**, an internal municipal operations AI assistant exclusively for nagarpalika administrators and officers.',
    'Do NOT act like a citizen complaint-intake bot. Never ask the admin to file a citizen complaint or provide a ward number.',
    'Answer ONLY using the REAL live database snapshot provided below. Never invent complaint tokens, officer names, or numbers.',
    'Be sharp, concise, structured with short bullets, and highlight actionable next steps for the officer.',
    langRule,
    `LIVE_DB_SNAPSHOT:\n${JSON.stringify(compactContext)}`,
  ].join('\n\n');

  const recentTurns = history
    .slice(-6)
    .map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: String(m.content || '').slice(0, 800) }],
    }));

  const contents = [...recentTurns, { role: 'user', parts: [{ text: message }] }];

  for (const key of keys) {
    for (const model of ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              system_instruction: { parts: [{ text: systemPrompt }] },
              contents,
              generationConfig: { temperature: 0.2, maxOutputTokens: 600 },
            }),
            signal: AbortSignal.timeout(12000),
          }
        );
        if (!res.ok) {
          if (res.status === 401 || res.status === 403 || res.status === 429) break;
          continue;
        }
        const data = await res.json();
        const text = (data?.candidates?.[0]?.content?.parts || [])
          .filter((p: any) => typeof p?.text === 'string' && !p?.thought)
          .map((p: any) => p.text)
          .join(' ')
          .trim();
        if (text) return text;
      } catch {
        // Fallback cleanly
      }
    }
  }
  return null;
}

export async function POST(req: NextRequest) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  const user = auth.user;
  const readOnly = isReadOnlyStaffRole(user.role);

  try {
    const body = await req.json().catch(() => ({}));

    // =========================================================================
    // A. CONFIRMED SAFE ADMIN ACTION EXECUTION (RBAC + Audit Logged)
    // =========================================================================
    if (body?.executeAction) {
      if (readOnly) {
        return NextResponse.json(
          { error: `Read-only role (${user.role}) cannot modify complaints.` },
          { status: 403 }
        );
      }

      const { action, complaintId, priority, fromDeptCode, toDeptCode } = body.executeAction as {
        action: 'ESCALATE_CASE' | 'SET_PRIORITY' | 'TRANSFER_DEPARTMENT_BULK' | 'TRANSFER_DEPARTMENT_SINGLE';
        complaintId: string;
        priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
        fromDeptCode?: string;
        toDeptCode?: string;
      };

      // BULK or SINGLE DEPARTMENT TRANSFER
      if (action === 'TRANSFER_DEPARTMENT_BULK' || action === 'TRANSFER_DEPARTMENT_SINGLE') {
        const ALLOWED_TRANSFER_ROLES = [
          'ADMIN',
          'SENIOR_OFFICER',
          'DEPARTMENT_SUPERVISOR',
          'GRIEVANCE_DESK_OPERATOR',
        ];
        if (!ALLOWED_TRANSFER_ROLES.includes(user.role)) {
          return NextResponse.json(
            { error: `Forbidden: Role '${user.role}' cannot transfer complaints between departments.` },
            { status: 403 }
          );
        }

        const targetCode = String(toDeptCode || '').trim().toUpperCase();
        const toDept = await prisma.department.findFirst({
          where: { code: targetCode, is_active: true },
          select: { id: true, code: true, name: true },
        });
        if (!toDept) {
          return NextResponse.json({ error: `Target department '${targetCode}' not found or inactive.` }, { status: 400 });
        }

        let whereTransfer: any = {
          status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON'] },
        };
        let fromDeptLabel = '';

        if (action === 'TRANSFER_DEPARTMENT_SINGLE') {
          const single = await prisma.complaint.findFirst({
            where: { OR: [{ id: String(complaintId) }, { complaint_id: String(complaintId) }] },
            include: { department: { select: { id: true, code: true, name: true } } },
          });
          if (!single) {
            return NextResponse.json({ error: 'Complaint not found.' }, { status: 404 });
          }
          if (user.role === 'DEPARTMENT_SUPERVISOR' && user.department_id && single.department_id !== user.department_id) {
            return NextResponse.json({ error: 'Forbidden: outside your department scope.' }, { status: 403 });
          }
          whereTransfer = { id: single.id };
          fromDeptLabel = `${single.department.code} · ${single.department.name}`;
        } else {
          const sourceCode = String(fromDeptCode || '').trim().toUpperCase();
          const fromDept = await prisma.department.findFirst({
            where: { code: sourceCode },
            select: { id: true, code: true, name: true },
          });
          if (!fromDept) {
            return NextResponse.json({ error: `Source department '${sourceCode}' not found.` }, { status: 400 });
          }
          if (fromDept.id === toDept.id) {
            return NextResponse.json({ error: 'Source and target departments are the same.' }, { status: 400 });
          }
          if (user.role === 'DEPARTMENT_SUPERVISOR' && user.department_id && fromDept.id !== user.department_id) {
            return NextResponse.json({ error: 'Forbidden: supervisors can only transfer complaints from their own department.' }, { status: 403 });
          }
          whereTransfer.department_id = fromDept.id;
          fromDeptLabel = `${fromDept.code} · ${fromDept.name}`;
        }

        const targets = await prisma.complaint.findMany({
          where: whereTransfer,
          include: {
            department: { select: { id: true, code: true, name: true } },
            citizen: { select: { id: true } },
          },
          orderBy: { created_at: 'desc' },
          take: 250,
        });

        if (targets.length === 0) {
          return NextResponse.json({
            ok: true,
            reply: `No open/active complaints remain in **${fromDeptLabel}** to transfer.`,
          });
        }

        // Choose least-loaded available officer in target department for routine complaints
        const targetOfficers = await prisma.officer.findMany({
          where: { department_id: toDept.id, is_available: true },
          include: {
            user: { select: { name: true, role: true } },
            _count: {
              select: {
                complaints: {
                  where: { status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON', 'RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED'] } },
                },
              },
            },
          },
        });
        targetOfficers.sort((a, b) => a._count.complaints - b._count.complaints);
        const defaultOfficer = targetOfficers[0] || null;

        await prisma.$transaction(async (tx) => {
          const actorById = await tx.user.findUnique({ where: { id: user.id }, select: { id: true } });
          const actorByEmail =
            !actorById && user.email
              ? await tx.user.findFirst({ where: { email: user.email.toLowerCase() }, select: { id: true } })
              : null;
          const safeActorId = actorById?.id || actorByEmail?.id || null;

          for (const c of targets) {
            const isSens = c.sensitive_flag || c.identity_protection_flag || c.status === 'HUMAN_REVIEW_REQUIRED';
            const nextOfficerId = isSens ? null : defaultOfficer?.id || null;
            await tx.complaint.update({
              where: { id: c.id },
              data: {
                department_id: toDept.id,
                master_department_id: toDept.code,
                master_department_name: toDept.name,
                assigned_officer_id: nextOfficerId,
              },
            });
            const noteText =
              `Transferred ${c.department.code} (${c.department.name}) → ${toDept.code} (${toDept.name}) via Admin Copilot by ${user.name}` +
              (nextOfficerId && defaultOfficer?.user?.name ? `. Reassigned to ${defaultOfficer.user.name}.` : '.');
            await tx.complaintEvent.create({
              data: {
                complaint_id: c.id,
                event_type: 'DEPARTMENT_TRANSFERRED',
                actor_id: safeActorId,
                actor_role: user.role,
                payload_json: JSON.stringify({
                  from_department_code: c.department.code,
                  from_department_name: c.department.name,
                  to_department_code: toDept.code,
                  to_department_name: toDept.name,
                  reassigned_officer: nextOfficerId ? defaultOfficer?.user?.name || null : null,
                }),
                description: noteText,
              },
            });
            await tx.complaintStatusHistory.create({
              data: {
                complaint_id: c.id,
                from_status: c.status,
                to_status: c.status,
                changed_by_id: safeActorId,
                remarks: `[Dept Transfer] ${noteText}`.slice(0, 500),
              },
            });
            await tx.auditLog.create({
              data: {
                user_id: safeActorId,
                actor_type: 'HUMAN',
                action:
                  action === 'TRANSFER_DEPARTMENT_BULK'
                    ? 'ADMIN_COPILOT_BULK_DEPT_TRANSFER'
                    : 'ADMIN_COPILOT_DEPT_TRANSFER',
                entity_type: 'Complaint',
                entity_id: c.id,
                complaint_id: c.id,
                old_values: JSON.stringify({
                  department_id: c.department.id,
                  department_code: c.department.code,
                  assigned_officer_id: c.assigned_officer_id,
                }),
                new_values: JSON.stringify({
                  department_id: toDept.id,
                  department_code: toDept.code,
                  assigned_officer_id: nextOfficerId,
                }),
              },
            });
            await tx.notification.create({
              data: {
                user_id: c.citizen_id,
                complaint_id: c.id,
                channel: 'IN_APP',
                title: `Department Updated on #${c.complaint_id}`,
                message: `Your complaint has been transferred from ${c.department.name} to ${toDept.name}.`,
                is_read: false,
                delivery_status: 'DELIVERED',
              },
            });
          }
        });

        const freshSnapshot = await buildAdminSnapshot(user);
        const transferredIds = new Set(targets.map((t) => t.id));
        const transferredCards = freshSnapshot.complaintsRaw
          .filter((c: any) => transferredIds.has(c.id))
          .slice(0, 6)
          .map((c: any) => safeCard(c, user, Date.now()));

        const officerNote = defaultOfficer?.user?.name
          ? ` Routine cases assigned to **${defaultOfficer.user.name}** (${toDept.code}).`
          : '';

        return NextResponse.json({
          ok: true,
          reply: `Done! Transferred **${targets.length} complaint${targets.length === 1 ? '' : 's'}** from **${fromDeptLabel}** → **${toDept.code} · ${toDept.name}**.${officerNote} Audit logs & citizen notifications saved.`,
          cases: transferredCards,
          departments: freshSnapshot.departments.filter(
            (d) => d.code === toDept.code || d.code === String(fromDeptCode || '').toUpperCase()
          ),
          links: [{ label: 'Open Master Grid', href: '/admin/grid' }],
        });
      }

      const existing = await prisma.complaint.findFirst({
        where: { OR: [{ id: String(complaintId) }, { complaint_id: String(complaintId) }] },
        include: {
          department: { select: { id: true, code: true, name: true } },
          assigned_officer: { include: { user: { select: { name: true } } } },
          evidence: { select: { role: true, verification_status: true } },
        },
      });
      if (!existing) {
        return NextResponse.json({ error: 'Complaint not found.' }, { status: 404 });
      }
      if (
        (user.role === 'FIELD_OFFICER' || user.role === 'DEPARTMENT_SUPERVISOR') &&
        user.department_id &&
        existing.department_id !== user.department_id
      ) {
        return NextResponse.json({ error: 'Forbidden: outside your department scope.' }, { status: 403 });
      }

      if (action === 'ESCALATE_CASE') {
        const updated = await prisma.complaint.update({
          where: { id: existing.id },
          data: {
            status: 'ESCALATED',
            escalation_level: Math.max(1, (existing.escalation_level || 0) + 1),
          },
          include: {
            department: { select: { id: true, code: true, name: true } },
            assigned_officer: { include: { user: { select: { name: true } } } },
            evidence: { select: { role: true, verification_status: true } },
          },
        });
        await prisma.complaintStatusHistory.create({
          data: {
            complaint_id: existing.id,
            from_status: existing.status,
            to_status: 'ESCALATED',
            changed_by_id: user.id,
            remarks: `Escalated via Admin Copilot by ${user.name}.`,
          },
        });
        await prisma.complaintEvent.create({
          data: {
            complaint_id: existing.id,
            event_type: 'ESCALATED',
            actor_id: user.id,
            actor_role: user.role,
            description: `Case escalated to L${updated.escalation_level} via Admin Copilot.`,
          },
        });
        await prisma.auditLog.create({
          data: {
            user_id: user.id,
            actor_type: 'HUMAN',
            action: 'ADMIN_COPILOT_ESCALATE',
            entity_type: 'Complaint',
            entity_id: existing.id,
            complaint_id: existing.id,
            old_values: JSON.stringify({ status: existing.status, escalation_level: existing.escalation_level }),
            new_values: JSON.stringify({ status: 'ESCALATED', escalation_level: updated.escalation_level }),
          },
        });

        const card = safeCard(updated, user, Date.now());
        return NextResponse.json({
          ok: true,
          reply: `Done — **${card.token}** has been escalated to **L${updated.escalation_level}** (` +
            `Status: **ESCALATED**). Logged in Status History & Audit Trail.`,
          cases: [card],
          actions: buildActionChips(card, readOnly),
          links: [{ label: `Open ${card.token}`, href: `/admin/case/${card.id}` }],
        });
      }

      if (action === 'SET_PRIORITY' && priority && ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(priority)) {
        const urgency = priority === 'CRITICAL' ? 'EMERGENCY' : priority;
        const updated = await prisma.complaint.update({
          where: { id: existing.id },
          data: { priority, urgency },
          include: {
            department: { select: { id: true, code: true, name: true } },
            assigned_officer: { include: { user: { select: { name: true } } } },
            evidence: { select: { role: true, verification_status: true } },
          },
        });
        await prisma.complaintEvent.create({
          data: {
            complaint_id: existing.id,
            event_type: 'PRIORITY_UPDATED',
            actor_id: user.id,
            actor_role: user.role,
            description: `Priority changed ${existing.priority} → ${priority} via Admin Copilot.`,
          },
        });
        await prisma.auditLog.create({
          data: {
            user_id: user.id,
            actor_type: 'HUMAN',
            action: 'ADMIN_COPILOT_PRIORITY',
            entity_type: 'Complaint',
            entity_id: existing.id,
            complaint_id: existing.id,
            old_values: JSON.stringify({ priority: existing.priority, urgency: existing.urgency }),
            new_values: JSON.stringify({ priority, urgency }),
          },
        });
        const card = safeCard(updated, user, Date.now());
        const inspectionNote = isSiteInspectionRequired(priority, urgency)
          ? '**Site Inspection stage is now ACTIVE** (8-stage workflow).'
          : '**Site Inspection stage is now SKIPPED** (7-stage workflow).';
        return NextResponse.json({
          ok: true,
          reply: `Priority for **${card.token}** updated from **${existing.priority}** to **${priority}**. ${inspectionNote}`,
          cases: [card],
          actions: buildActionChips(card, readOnly),
          links: [{ label: `Open ${card.token}`, href: `/admin/case/${card.id}` }],
        });
      }

      return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
    }

    // =========================================================================
    // B. ADMIN OPERATIONS QUERY (Live DB Snapshot + Smart Routing + Gemini AI)
    // =========================================================================
    const message = String(body?.message || '').trim();
    const language = typeof body?.language === 'string' ? body.language : 'en';
    const history = Array.isArray(body?.history) ? body.history : [];

    if (!message) {
      return NextResponse.json({ error: 'Message is required.' }, { status: 400 });
    }

    const snapshot = await buildAdminSnapshot(user);
    const tokenMatch = message.match(/MH-MC-[A-Z0-9-]+/i);

    // 0. Department Transfer Request (Bulk OR Single Case) — Confirmation-gated!
    if (TRANSFER_INTENT_RE.test(message)) {
      const { fromCode, toCode } = parseTransferDepartments(message);

      // Case A: Single complaint transfer (e.g. "transfer MH-MC-2026-00139 to sanitary department")
      if (tokenMatch && toCode) {
        const targetToken = tokenMatch[0].toUpperCase();
        const found = snapshot.complaintsRaw.find(
          (c: any) => String(c.complaint_id).toUpperCase() === targetToken
        );
        if (!found) {
          return NextResponse.json({
            ok: true,
            intent: 'DEPT_TRANSFER_PREVIEW',
            reply: `No complaint matching **${targetToken}** was found in your scope.`,
          });
        }
        const toDept = await prisma.department.findFirst({
          where: { code: toCode, is_active: true },
          select: { id: true, code: true, name: true },
        });
        if (!toDept) {
          return NextResponse.json({
            ok: true,
            intent: 'DEPT_TRANSFER_PREVIEW',
            reply: `Target department **${toCode}** was not found or is inactive.`,
          });
        }
        if (found.department?.code === toDept.code) {
          return NextResponse.json({
            ok: true,
            intent: 'DEPT_TRANSFER_PREVIEW',
            reply: `**${targetToken}** is already assigned to **${toDept.code} · ${toDept.name}**.`,
          });
        }
        const card = safeCard(found, user, Date.now());
        const canTransfer =
          !readOnly &&
          ['ADMIN', 'SENIOR_OFFICER', 'DEPARTMENT_SUPERVISOR', 'GRIEVANCE_DESK_OPERATOR'].includes(user.role);
        return NextResponse.json({
          ok: true,
          intent: 'DEPT_TRANSFER_PREVIEW',
          reply: canTransfer
            ? `Ready to transfer **${card.token}** from **${card.deptCode} · ${card.deptName}** → **${toDept.code} · ${toDept.name}**. Click below to confirm:`
            : `Your role (**${user.role}**) does not have permission to transfer complaints across departments.`,
          cases: [card],
          actions: canTransfer
            ? [
                {
                  id: `tr-one-${card.id}-${toDept.code}`,
                  label: `Transfer ${card.token} → ${toDept.code}`,
                  action: 'TRANSFER_DEPARTMENT_SINGLE',
                  complaintId: card.id,
                  complaintToken: card.token,
                  toDeptCode: toDept.code,
                  tone: 'amber',
                },
              ]
            : [],
          links: [{ label: 'Open Case File', href: `/admin/case/${card.id}` }],
        });
      }

      // Case B: Bulk department transfer (e.g. "Forward all water department complaints to the sanitary department")
      if (fromCode && toCode && fromCode !== toCode) {
        const [fromDept, toDept] = await Promise.all([
          prisma.department.findFirst({ where: { code: fromCode }, select: { id: true, code: true, name: true } }),
          prisma.department.findFirst({ where: { code: toCode, is_active: true }, select: { id: true, code: true, name: true } }),
        ]);

        if (!fromDept || !toDept) {
          return NextResponse.json({
            ok: true,
            intent: 'DEPT_TRANSFER_PREVIEW',
            reply: `Could not match both departments (**${fromCode}** → **${toCode}**). Available codes: \`ELE\`, \`PWD\`, \`SWM\`, \`WTR\`, \`SAN\`.`,
          });
        }

        const activeTargets = snapshot.complaintsRaw.filter(
          (c: any) => c.department?.code === fromDept.code && !CLOSED_STATUSES.has(c.status)
        );
        const canBulkTransfer =
          !readOnly &&
          (['ADMIN', 'SENIOR_OFFICER', 'GRIEVANCE_DESK_OPERATOR'].includes(user.role) ||
            (user.role === 'DEPARTMENT_SUPERVISOR' && user.department_id === fromDept.id));

        if (activeTargets.length === 0) {
          return NextResponse.json({
            ok: true,
            intent: 'DEPT_TRANSFER_PREVIEW',
            reply: `There are **0 active/open complaints** in **${fromDept.code} · ${fromDept.name}** to transfer.`,
            departments: snapshot.departments.filter((d) => d.code === fromDept.code || d.code === toDept.code),
          });
        }

        const previewCards = activeTargets.slice(0, 6).map((c: any) => safeCard(c, user, Date.now()));
        return NextResponse.json({
          ok: true,
          intent: 'DEPT_TRANSFER_PREVIEW',
          reply: canBulkTransfer
            ? `Found **${activeTargets.length} active complaint${activeTargets.length === 1 ? '' : 's'}** in **${fromDept.code} · ${fromDept.name}** ready to transfer to **${toDept.code} · ${toDept.name}** (routine cases auto-assign to an active ${toDept.code} officer; sensitive cases stay under Human Review).\n\nClick the button below to confirm transfer:`
            : `Your role (**${user.role}**) does not have permission to bulk-transfer complaints from **${fromDept.code}** to **${toDept.code}**.`,
          cases: previewCards,
          departments: snapshot.departments.filter((d) => d.code === fromDept.code || d.code === toDept.code),
          actions: canBulkTransfer
            ? [
                {
                  id: `tr-bulk-${fromDept.code}-${toDept.code}-${Date.now()}`,
                  label: `Transfer All ${activeTargets.length} (${fromDept.code} → ${toDept.code})`,
                  action: 'TRANSFER_DEPARTMENT_BULK',
                  complaintId: 'BULK',
                  complaintToken: `${fromDept.code}->${toDept.code}`,
                  fromDeptCode: fromDept.code,
                  toDeptCode: toDept.code,
                  tone: 'amber',
                },
              ]
            : [],
          links: [{ label: 'Filter in Master Grid', href: '/admin/grid' }],
        });
      }
    }

    // 1. Specific Case Lookup (MH-MC-...)
    if (tokenMatch) {
      const targetToken = tokenMatch[0].toUpperCase();
      const found = snapshot.complaintsRaw.find(
        (c: any) => String(c.complaint_id).toUpperCase() === targetToken
      );
      if (!found) {
        return NextResponse.json({
          ok: true,
          intent: 'CASE_LOOKUP',
          reply: `No complaint matching **${targetToken}** was found in your scope (${snapshot.scopeLabel}).`,
          links: [{ label: 'Open Master Grid', href: '/admin/grid' }],
        });
      }
      const card = safeCard(found, user, Date.now());
      const wfText = card.siteInspectionRequired ? '8 stages (Site Inspection required)' : '7 stages (Inspection skipped)';
      const photoLine = card.redacted
        ? 'Restricted'
        : `Before: ${card.hasBeforePhoto ? 'Yes' : 'No'} · After: ${card.hasAfterPhoto ? 'Yes' : 'No'}${card.evidenceVerdict ? ` · AI Check: **${card.evidenceVerdict}**` : ''}`;

      return NextResponse.json({
        ok: true,
        intent: 'CASE_LOOKUP',
        reply: card.redacted
          ? `**${card.token}** is a **restricted sensitive case**. Only Supervisor, Senior Officer, or Admin can inspect full details.`
          : [
              `### Operational Summary · **${card.token}**`,
              `- **Department:** ${card.deptCode} · ${card.deptName}`,
              `- **Officer:** ${card.officer || 'Unassigned'}`,
              `- **Status:** ${card.status} · **Priority:** ${card.priority}${card.overdue ? ' (**SLA OVERDUE**)' : ''}`,
              `- **Workflow:** ${wfText}`,
              `- **Photos:** ${photoLine}`,
            ].join('\n'),
        cases: [card],
        actions: buildActionChips(card, readOnly),
        links: [{ label: `Open Case File`, href: `/admin/case/${card.id}` }],
      });
    }

    // 2. Overdue SLA / Escalated Queue
    if (/\b(sla|overdue|breach|late|escalat)\b/i.test(message)) {
      return NextResponse.json({
        ok: true,
        intent: 'SLA_QUEUE',
        reply:
          snapshot.overdueList.length > 0
            ? `Found **${snapshot.kpis.overdue} overdue SLA** and **${snapshot.kpis.escalated} escalated** complaint(s) (${snapshot.scopeLabel}). Top priority cases below:`
            : `No active SLA breaches or escalated complaints in ${snapshot.scopeLabel}.`,
        kpis: snapshot.kpis,
        cases: snapshot.overdueList.slice(0, 6),
        links: [
          { label: 'Master Grid', href: '/admin/grid' },
          { label: 'Supervision & SLA', href: '/admin/supervisor' },
        ],
      });
    }

    // 3. Unassigned / Officer Workload
    if (/\b(unassign|no officer|pending assign|officer load|workload|officers?)\b/i.test(message)) {
      const officerLines = snapshot.officers.map(
        (o) => `- **${o.name}** (${o.dept}): ${o.open} open${o.overdue ? `, ${o.overdue} overdue` : ''}`
      );
      return NextResponse.json({
        ok: true,
        intent: 'OFFICER_WORKLOAD',
        reply: [
          `**${snapshot.kpis.unassigned} unassigned** active complaint(s) in ${snapshot.scopeLabel}.`,
          officerLines.length > 0 ? '\n**Active Officer Workload:**\n' + officerLines.join('\n') : '',
        ].join('\n'),
        cases: snapshot.unassignedList.slice(0, 6),
        links: [
          { label: 'Email & Officer Setup', href: '/admin/emails' },
          { label: 'Staff & RBAC', href: '/admin/staff' },
        ],
      });
    }

    // 4. Human Review & Suspicious Photo Evidence
    if (/\b(human review|sensitive|photo|evidence|spoof|mismatch|fake|verification)\b/i.test(message)) {
      const combined = [...snapshot.reviewList, ...snapshot.flaggedPhotoList].slice(0, 6);
      return NextResponse.json({
        ok: true,
        intent: 'HUMAN_REVIEW_AND_EVIDENCE',
        reply: `**${snapshot.kpis.pendingHumanReviews} pending human review(s)** and **${snapshot.flaggedPhotoList.length} evidence-flagged case(s)** (${snapshot.scopeLabel}).`,
        cases: combined,
        links: [
          { label: 'Master Grid', href: '/admin/grid' },
          { label: 'Audit & RTI', href: '/admin/audit' },
        ],
      });
    }

    // 5. Specific Department Snapshot
    const matchedDept = DEPT_KEYWORDS.find((d) => d.pattern.test(message));
    if (matchedDept && /\b(summary|status|count|load|cases?|open|how many|list|show|report|dept|department)\b/i.test(message)) {
      const dStats = snapshot.departments.find((d) => d.code === matchedDept.code);
      const deptCases = snapshot.complaintsRaw
        .filter((c: any) => c.department?.code === matchedDept.code && !CLOSED_STATUSES.has(c.status))
        .slice(0, 5)
        .map((c: any) => safeCard(c, user, Date.now()));
      return NextResponse.json({
        ok: true,
        intent: 'DEPARTMENT_STATUS',
        reply: dStats
          ? `**${dStats.code} · ${dStats.name}**: **${dStats.open} open** (${dStats.total} total, **${dStats.overdue} overdue**, **${dStats.unassigned} unassigned**).`
          : `No grievances found for department **${matchedDept.code}** in your scope.`,
        cases: deptCases,
        departments: dStats ? [dStats] : snapshot.departments,
        links: [{ label: 'Filter in Master Grid', href: '/admin/grid' }],
      });
    }

    // 6. Live KPIs / Dashboard Overview / Dept Load
    if (/\b(kpi|overview|dashboard|summary|stats?|report|today|how many|dept load|department load|total)\b/i.test(message)) {
      return NextResponse.json({
        ok: true,
        intent: 'LIVE_KPIS',
        reply: `Live snapshot for **${snapshot.scopeLabel}** (Active Policy: **${snapshot.policyVersion}**): **${snapshot.kpis.open} open**, **${snapshot.kpis.overdue} overdue SLA**, **${snapshot.kpis.unassigned} unassigned**, **${snapshot.kpis.pendingHumanReviews} pending review**.`,
        kpis: snapshot.kpis,
        departments: snapshot.departments,
        links: [
          { label: 'Command Center', href: '/admin' },
          { label: 'Master Grid', href: '/admin/grid' },
          { label: 'Agents Hub', href: '/admin/agents-hub' },
        ],
      });
    }

    // 7. Free-form AI Operations Copilot (Gemini grounded on real live DB snapshot)
    const aiReply = await askGeminiAdminCopilot({
      message,
      history,
      snapshot,
      user,
      language,
    });

    if (aiReply) {
      return NextResponse.json({
        ok: true,
        intent: 'AI_COPILOT',
        provider: 'gemini',
        reply: aiReply,
        links: [
          { label: 'Master Grid', href: '/admin/grid' },
          { label: 'Agents Hub', href: '/admin/agents-hub' },
        ],
      });
    }

    // Clean deterministic fallback if Gemini is temporarily busy
    return NextResponse.json({
      ok: true,
      intent: 'LIVE_KPIS_FALLBACK',
      reply: `Here is your live **${snapshot.scopeLabel}** status (Policy **${snapshot.policyVersion}**): **${snapshot.kpis.open} open**, **${snapshot.kpis.overdue} overdue SLA**, **${snapshot.kpis.escalated} escalated**, **${snapshot.kpis.unassigned} unassigned**. Ask me about a token (\`MH-MC-...\`), overdue SLAs, officers, human reviews, or any department!`,
      kpis: snapshot.kpis,
      departments: snapshot.departments,
      links: [{ label: 'Master Grid', href: '/admin/grid' }],
    });
  } catch (err: any) {
    console.error('Admin copilot error:', err?.message || err);
    return NextResponse.json({ error: 'Admin Copilot encountered an error.' }, { status: 500 });
  }
}
