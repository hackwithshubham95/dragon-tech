import { NextRequest, NextResponse } from 'next/server';
import { prisma, containsInsensitive } from '@/lib/prisma';

export const dynamic = 'force-dynamic';
import {
  getGovernanceStore,
  getUpvotesMap,
  setComplaintUpvoteCount,
  toggleComplaintUpvote,
} from '@/lib/portal-store';
import { mapComplaintToUiGrievance } from '@/lib/prisma-mappers';
import { PolicyService } from '@/lib/services/policy-service';
import { DuplicateService } from '@/lib/services/duplicate-service';
import { AgentToolExecutor } from '@/lib/services/agent-tool-executor';
import { WorkProgressService } from '@/lib/services/work-progress-service';
import { recordAndApplySafeAutoResolve } from '@/lib/services/auto-resolve';
import { EmailService } from '@/lib/services/email-service';
import { runInBackground, shouldDeferSideEffects } from '@/lib/background';
import { getActivePolicyVersion, validateDynamicAnswers } from '@/lib/services/live-policy-engine';
import { checkResolutionEvidenceRequirement } from '@/lib/services/evidence-policy';
import { logBlockedPromptInjection, scanForPromptInjection } from '@/lib/services/prompt-injection-guard';
import { classifyComplaintSeverity, verifyComplaintImage } from '@/lib/services/smart-severity';
import { storeEvidenceImage } from '@/lib/services/image-storage';
import { canCloseComplaint } from '@/lib/services/task-dependency-service';
import { markDraftSubmitted } from '@/lib/services/ext05-service';
import { publishRealtimeEvent } from '@/lib/realtime-bus';
import { getAuthenticatedUser, isMutableStaffRole, isReadOnlyStaffRole, isStaffRole, requireAuth } from '@/lib/server-auth';
import { SecurityGuard } from '@/lib/security';
import {
  UI_CATEGORY_MAP,
  resolveValidActorId,
  resolveValidCitizenId,
  resolveValidDepartment,
  resolveValidZoneId,
} from '@/lib/services/fk-resolver';

function uiStageToPrismaStatus(stage?: string, status?: string, approvalStatus?: string): string | undefined {
  if (status === 'closed') return 'CLOSED';
  if (status === 'rejected') return 'CANCELLED_WITH_REASON';
  if (status === 'escalated') return 'ESCALATED';
  if (status === 'resolved') return 'RESOLUTION_REPORTED';
  if (approvalStatus === 'pending_sanction') return 'APPROVAL_PENDING';
  if (approvalStatus === 'sanctioned') return 'WORK_ASSIGNED';
  if (approvalStatus === 'revision_required') return 'INSPECTION_PENDING';
  switch (stage) {
    case 'registered':
      return 'REGISTERED';
    case 'triaged':
      return 'TRIAGED';
    case 'assigned':
      return 'ASSIGNED';
    case 'inspection':
      return 'INSPECTION_PENDING';
    case 'estimation':
      return 'ACTION_PLANNED';
    case 'approval':
      return 'APPROVAL_PENDING';
    case 'in_progress':
      return 'WORK_ASSIGNED';
    case 'resolved':
      return 'RESOLUTION_REPORTED';
    case 'closed':
      return 'CLOSED';
    default:
      return undefined;
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const token = searchParams.get('token');
    const citizenUserId = searchParams.get('citizen_user_id');
    const departmentId = searchParams.get('department_id');
    const wardId = searchParams.get('ward_id');
    const isPublic = searchParams.get('is_public');
    const limit = parseInt(searchParams.get('limit') || '400', 10);

    const sessionUser = getAuthenticatedUser(req);
    const staffAuthorized = isStaffRole(sessionUser?.role);
    const publicTransparencyBoard = isPublic === 'true' && !token && !id && !citizenUserId;

    if (!sessionUser) {
      if (!publicTransparencyBoard) {
        return NextResponse.json(
          { error: 'Authentication required to inspect citizen grievances.' },
          { status: 401 }
        );
      }
    } else if (!staffAuthorized) {
      if (citizenUserId && citizenUserId !== sessionUser.id) {
        return NextResponse.json(
          { error: 'Forbidden: cannot inspect another citizen grievance list.' },
          { status: 403 }
        );
      }
    }

    const where: any = {};
    const andClauses: any[] = [];
    if (id) {
      andClauses.push({ OR: [{ id }, { complaint_id: id }] });
    }
    if (token) {
      where.complaint_id = token.trim().toUpperCase();
    }
    if (!sessionUser) {
      where.sensitive_flag = false;
      where.identity_protection_flag = false;
    } else if (!staffAuthorized) {
      if (!publicTransparencyBoard) {
        where.citizen_id = sessionUser.id;
      } else {
        where.sensitive_flag = false;
        where.identity_protection_flag = false;
      }
    } else if (citizenUserId) {
      where.citizen_id = citizenUserId;
    }
    if (andClauses.length > 0) {
      where.AND = andClauses;
    }
    if (departmentId) {
      where.department_id = departmentId;
    } else if (
      sessionUser &&
      !publicTransparencyBoard &&
      !(citizenUserId && citizenUserId === sessionUser.id) &&
      (sessionUser.role === 'FIELD_OFFICER' || sessionUser.role === 'DEPARTMENT_SUPERVISOR') &&
      sessionUser.department_id
    ) {
      where.department_id = sessionUser.department_id;
    }
    if (wardId) {
      where.zone_id = wardId;
    }
    if (isPublic === 'true') {
      where.sensitive_flag = false;
      where.identity_protection_flag = false;
    }

    const complaints = await prisma.complaint.findMany({
      where,
      include: {
        department: true,
        zone: true,
        citizen: { select: { id: true, name: true, phone: true } },
        assigned_officer: {
          select: {
            id: true,
            user_id: true,
            department_id: true,
            designation: true,
            employee_id: true,
            badge_no: true,
            is_available: true,
            user: { select: { name: true } },
          },
        },
        inspection_reports: { orderBy: { created_at: 'desc' }, take: 1 },
        approvals: { orderBy: { created_at: 'desc' }, take: 1 },
        evidence: { orderBy: { created_at: 'desc' }, take: 10 },
        root_incident: {
          select: {
            incident_code: true,
            title: true,
            _count: { select: { complaints: true } },
          },
        },
        sla_risk_alerts: {
          where: { status: 'OPEN' },
          orderBy: { created_at: 'desc' },
          take: 3,
          select: { id: true, risk_level: true, risk_score: true, reason: true, recommended_action: true },
        },
        human_reviews: { orderBy: { created_at: 'desc' }, take: 1, select: { status: true, review_reason: true } },
        tasks: { select: { id: true, status: true, required: true, department_code: true, transfer_count: true, handoffs: { select: { id: true } } } },
      },
      orderBy: { created_at: 'desc' },
      take: limit,
    });

    const upvotesMap = await getUpvotesMap(complaints.map((c) => c.id));
    const mapped = complaints.map((c) => {
      const ui = mapComplaintToUiGrievance(c, upvotesMap);
      const isOwner = Boolean(sessionUser && c.citizen_id === sessionUser.id);
      if (staffAuthorized && !isOwner && SecurityGuard.isSensitiveComplaintRecord(c)) {
        const isAllowedViewer = SecurityGuard.isAuthorizedSensitiveViewer(sessionUser, c);
        if (!isAllowedViewer) {
          return SecurityGuard.redactSensitiveUiGrievance(ui);
        }
        return SecurityGuard.maskSensitiveForAuthorizedScreen(ui, {
          protectLocation: Boolean(c.identity_protection_flag),
        });
      }
      if (!staffAuthorized && !isOwner) {
        ui.citizen_user_id = '';
        ui.citizen_name = 'Protected identity';
        ui.citizen_phone = '';
        if (ui.title) ui.title = SecurityGuard.redactPiiText(String(ui.title));
        if (ui.description) ui.description = SecurityGuard.redactPiiText(String(ui.description));
        if (ui.location_text) ui.location_text = SecurityGuard.redactPiiText(String(ui.location_text));
        if (ui.ai_summary) ui.ai_summary = SecurityGuard.redactPiiText(ui.ai_summary);
        if (ui.policy_gate_reason) ui.policy_gate_reason = SecurityGuard.redactPiiText(ui.policy_gate_reason);
      }
      if (staffAuthorized && !isOwner && !SecurityGuard.isSensitiveComplaintRecord(c)) {
        ui.citizen_user_id = '';
        ui.citizen_name = 'Protected identity';
        ui.citizen_phone = '';
      }
      return ui;
    });
    return NextResponse.json(mapped);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    const b = await req.json();
    const sessionUser = auth.user;

    if (isReadOnlyStaffRole(sessionUser.role)) {
      return NextResponse.json(
        { error: `Forbidden: Role '${sessionUser.role}' is read-only and cannot lodge grievances.` },
        { status: 403 }
      );
    }

    if (sessionUser.role === 'CITIZEN' && b.citizen_user_id && b.citizen_user_id !== sessionUser.id) {
      return NextResponse.json(
        { error: 'Forbidden: Citizens cannot lodge complaints under another citizen user ID.' },
        { status: 403 }
      );
    }

    // 0. Ext 05: Idempotent client_request_id check (prevents duplicate grievances on offline/retry)
    const clientRequestId =
      typeof b.client_request_id === 'string' && b.client_request_id.trim()
        ? b.client_request_id.trim().slice(0, 128)
        : null;
    if (clientRequestId) {
      const existingByReqId = await prisma.complaint.findUnique({
        where: { client_request_id: clientRequestId },
        include: {
          department: true,
          zone: true,
          citizen: { select: { id: true, name: true, phone: true } },
          assigned_officer: { include: { user: { select: { name: true } } } },
          inspection_reports: true,
          approvals: true,
          evidence: true,
        },
      });
      if (existingByReqId) {
        if (!isStaffRole(sessionUser.role) && existingByReqId.citizen_id !== sessionUser.id) {
          return NextResponse.json(
            { error: 'Forbidden: client_request_id belongs to another citizen account.' },
            { status: 403 }
          );
        }
        const existingUpvotes = await getUpvotesMap([existingByReqId.id]);
        return NextResponse.json(
          { ...mapComplaintToUiGrievance(existingByReqId, existingUpvotes), deduplicated: true },
          { status: 200 }
        );
      }
    }

    // 1. Validate citizen_id against real Prisma users table
    const citizenResolved = await resolveValidCitizenId(
      isStaffRole(sessionUser.role) ? b.citizen_user_id : sessionUser.id,
      sessionUser
    );
    if ('error' in citizenResolved) {
      return NextResponse.json({ error: citizenResolved.error }, { status: 400 });
    }
    const citizenId = citizenResolved.id;

    // 2. Respect citizen's manually selected category & department consistency
    const categoryKey = String(b.category || 'other').trim().toLowerCase();
    const uiMapping = UI_CATEGORY_MAP[categoryKey];
    const hasManualDeptOrCategory = Boolean(b.department_id) || Boolean(uiMapping && categoryKey !== 'other');

    const deptResolved = await resolveValidDepartment(b.department_id, uiMapping?.deptCode || 'GENERAL');
    if ('error' in deptResolved) {
      return NextResponse.json({ error: deptResolved.error }, { status: 400 });
    }

    const slaHours = Number(b.sla_hours) || 48;
    const now = new Date();
    const due = new Date(now.getTime() + slaHours * 3600000);
    const pad = String(Math.floor(10000 + Math.random() * 89999));
    let token = `MH-MC-${now.getFullYear()}-${pad}`;

    const priorityMap: Record<string, string> = {
      low: 'LOW',
      medium: 'MEDIUM',
      high: 'HIGH',
      critical: 'CRITICAL',
    };
    const urgencyMap: Record<string, string> = {
      low: 'LOW',
      medium: 'MEDIUM',
      high: 'HIGH',
      critical: 'EMERGENCY',
    };

    const govData = await getGovernanceStore();
    const rawText = `${b.title || ''} ${b.description || ''}`.trim();
    const textLower = rawText.toLowerCase();
    const keywordSensitive = govData.keywords.some(
      (k) => k.blocks_auto_close && textLower.includes(k.keyword.toLowerCase())
    );

    // Ext 02: Scan citizen submission as untrusted data (keeps genuine civic report, blocks injected directives)
    const injectionAnalysis = scanForPromptInjection(rawText, 'CITIZEN_INPUT');

    // Securely store up to 3 uploaded photos outside PostgreSQL BEFORE severity classification so hasPhoto boosts confidence
    const rawPhotoList: string[] = [];
    if (Array.isArray(b.photo_urls)) {
      for (const item of b.photo_urls) {
        if (typeof item === 'string' && item.trim()) rawPhotoList.push(item.trim());
      }
    }
    if (typeof b.photo_url === 'string' && b.photo_url.trim()) {
      rawPhotoList.unshift(b.photo_url.trim());
    }
    const uniqueRawPhotos = Array.from(new Set(rawPhotoList)).slice(0, 3);
    const resolvedPhotoUrls: string[] = [];
    for (const candidate of uniqueRawPhotos) {
      if (candidate.startsWith('data:')) {
        try {
          const stored = await storeEvidenceImage(candidate);
          resolvedPhotoUrls.push(stored.url);
        } catch (imgErr: any) {
          return NextResponse.json({ error: imgErr?.message || 'Invalid image upload.' }, { status: 400 });
        }
      } else {
        resolvedPhotoUrls.push(candidate);
      }
    }
    let resolvedPhotoUrl: string | null = resolvedPhotoUrls[0] || null;

    // Smart Severity Detection: NEVER trust frontend severity — always recalculate server-side from full context!
    const safeTextForAi = injectionAnalysis.detected ? injectionAnalysis.sanitized_text : rawText;
    const smartSeverity = await classifyComplaintSeverity({
      text: safeTextForAi,
      title: b.title || '',
      description: b.description || '',
      location: `${b.location_text || ''} ${b.landmark || ''}`.trim(),
      category: uiMapping?.label || b.category || '',
      language: b.language || 'en',
      hasPhoto: resolvedPhotoUrls.length > 0,
      photoCount: resolvedPhotoUrls.length,
    });

    // Parse optional map coordinates
    const rawLat = b.latitude !== undefined && b.latitude !== null && b.latitude !== '' ? Number(b.latitude) : NaN;
    const rawLng = b.longitude !== undefined && b.longitude !== null && b.longitude !== '' ? Number(b.longitude) : NaN;
    const validLat = Number.isFinite(rawLat) && rawLat >= -90 && rawLat <= 90 ? rawLat : null;
    const validLng = Number.isFinite(rawLng) && rawLng >= -180 && rawLng <= 180 ? rawLng : null;

    const manualVerificationBypass = Boolean(b.manual_verification_bypass);
    const manualBypassReason = typeof b.manual_verification_reason === 'string' ? b.manual_verification_reason.trim().slice(0, 300) : '';

    if (smartSeverity.severity === 'CRITICAL' && !resolvedPhotoUrl && !manualVerificationBypass) {
      return NextResponse.json(
        {
          error:
            'Photo evidence is mandatory for CRITICAL safety complaints. Upload a clear photo (JPG/PNG/WEBP) or use the Manual Verification / Emergency Reporting option.',
          code: 'EVIDENCE_REQUIRED',
          severity: 'CRITICAL',
          analysis: smartSeverity,
        },
        { status: 400 }
      );
    }

    // AI Image Verification (vision match, visibility, blur, duplicate hash)
    let evidenceVerification: any = null;
    if (resolvedPhotoUrl) {
      try {
        evidenceVerification = await verifyComplaintImage({
          fileUrl: resolvedPhotoUrl,
          complaintText: safeTextForAi,
          category: uiMapping?.label || b.category || 'civic issue',
          severity: smartSeverity.severity,
        });
      } catch (verErr: any) {
        console.warn('[POST /api/grievances] Image verification warning:', verErr?.message);
        evidenceVerification = {
          status: 'MANUAL_REVIEW',
          reason: verErr?.message || 'Image could not be verified automatically; queued for officer review.',
          sha256: null,
          perceptualHash: null,
          aiFailed: true,
        };
      }
    }

    const needsManualReviewFromSeverity =
      (smartSeverity.severity === 'CRITICAL' && manualVerificationBypass) ||
      Boolean(smartSeverity.aiFailed) ||
      Boolean(evidenceVerification && evidenceVerification.status !== 'VERIFIED');

    const authoritativePriority = smartSeverity.severity;
    const authoritativeUrgency =
      smartSeverity.severity === 'CRITICAL'
        ? 'EMERGENCY'
        : smartSeverity.severity === 'HIGH'
          ? 'HIGH'
          : smartSeverity.severity === 'MEDIUM'
            ? 'MEDIUM'
            : 'LOW';
    const computedEvidenceMode =
      smartSeverity.severity === 'CRITICAL'
        ? 'required'
        : smartSeverity.severity === 'HIGH' || smartSeverity.severity === 'MEDIUM'
          ? 'optional'
          : 'not_required';

    // Ext 01: Resolve active policy snapshot, local taluka rule, master category & dynamic form answers
    const activePolicyVersion = await getActivePolicyVersion().catch(() => 'V1');
    const talukaVal = String(b.taluka || '').trim() || null;
    const masterCategoryId = uiMapping?.masterCategoryId || null;
    const [masterCategory, localRule] = await Promise.all([
      masterCategoryId
        ? prisma.grievanceCategoryMaster
            .findFirst({ where: { category_id: masterCategoryId, is_active_in_version: true } })
            .catch(() => prisma.grievanceCategoryMaster.findUnique({ where: { category_id: masterCategoryId } }))
            .catch(() => null)
        : Promise.resolve(null),
      masterCategoryId && talukaVal
        ? prisma.policyLocalRule
            .findFirst({
              where: {
                category_id: masterCategoryId,
                taluka: { equals: talukaVal, mode: 'insensitive' },
              },
            })
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    const requiredFieldIds = (masterCategory?.required_fields || '')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    const fieldDefs =
      requiredFieldIds.length > 0
        ? await prisma.policyFieldDef.findMany({ where: { field_id: { in: requiredFieldIds } } }).catch(() => [])
        : [];
    const fieldDefsMap = new Map(fieldDefs.map((f) => [f.field_id, f]));
    const parsedAnswersObj: Record<string, unknown> = (() => {
      if (b.answers_json && typeof b.answers_json === 'object' && !Array.isArray(b.answers_json)) {
        return b.answers_json as Record<string, unknown>;
      }
      if (typeof b.answers_json === 'string' && b.answers_json.trim()) {
        try {
          const parsed = JSON.parse(b.answers_json);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
        } catch {
          return {};
        }
      }
      return {};
    })();
    const fieldValidation =
      requiredFieldIds.length > 0
        ? validateDynamicAnswers(requiredFieldIds, fieldDefsMap, parsedAnswersObj)
        : { missing: [], invalid: [], valid: [] };
    const missingFieldIds = [
      ...fieldValidation.missing.map((m) => m.field_id),
      ...fieldValidation.invalid.map((inv) => inv.field_id),
    ];
    const effectiveSlaDays = localRule?.sla_days ?? masterCategory?.sla_days ?? null;

    // Agent 02: Evaluate sensitivity & SLA policy without overriding citizen's manually selected category/department
    const policyEval = await PolicyService.evaluateFromMaster(
      {
        category: uiMapping?.label || b.category || 'other',
        subcategory: b.landmark || '',
        description: injectionAnalysis.detected ? injectionAnalysis.sanitized_text : rawText,
        location_text: b.location_text || '',
        urgency: (urgencyMap[b.priority] as any) || 'MEDIUM',
        affected_population: 'Ward residents',
        missing_details: missingFieldIds,
        language: b.language || 'en',
        sensitive: keywordSensitive,
        confidence: keywordSensitive ? 0.72 : 0.94,
        suggested_department_code: (deptResolved.code as any) || 'SWM',
        provider_mode: 'MOCK_FALLBACK',
        is_mock: true,
        model_used: 'grievance-post-intake',
        ai_failed: false,
      },
      uiMapping?.masterCategoryId
    );

    const isSensitive = keywordSensitive || policyEval.sensitive_case;
    const isIdentityHiding = isSensitive || policyEval.identity_protection_required;
    const policyAutoResolutionAllowed = isIdentityHiding ? false : Boolean(policyEval.auto_resolution_allowed);
    const requirePolicyReview = Boolean(localRule?.require_review) || isIdentityHiding || policyEval.mandatory_human_review;
    const effectiveDue =
      smartSeverity.severity === 'CRITICAL'
        ? new Date(now.getTime() + 4 * 3600000)
        : smartSeverity.severity === 'HIGH'
          ? new Date(now.getTime() + 12 * 3600000)
          : effectiveSlaDays
            ? new Date(now.getTime() + effectiveSlaDays * 86400000)
            : policyEval.default_sla_hours
              ? new Date(now.getTime() + policyEval.default_sla_hours * 3600000)
              : due;

    // Never override citizen's explicitly selected valid department unless AI detects statutory safety/vigilance escalation or manual selection wasn't given
    const finalDeptResolved = hasManualDeptOrCategory
      ? deptResolved
      : await resolveValidDepartment(policyEval.department_id, policyEval.department_code || deptResolved.code);
    if ('error' in finalDeptResolved) {
      return NextResponse.json({ error: finalDeptResolved.error }, { status: 400 });
    }

    // 3. Validate ward_id / zone_id against Prisma department_zones (never pass empty or non-existent string)
    const validatedZoneId = await resolveValidZoneId(
      b.ward_id || policyEval.zone_id,
      `${b.location_text || ''} ${b.landmark || ''}`
    );

    const createdByUserId = await resolveValidActorId(
      sessionUser?.id,
      citizenId
    );

    let created: any = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        created = await prisma.complaint.create({
          data: {
            complaint_id: token,
            citizen_id: citizenId,
            original_text: b.description || b.title || '',
            language: b.language || 'en',
            category: b.category || 'other',
            subcategory: b.landmark || null,
            description: b.title || b.description || '',
            location: `${b.location_text || ''}${b.landmark ? ` (${b.landmark})` : ''}`.trim() || 'Shivneri Municipal Area',
            latitude: validLat,
            longitude: validLng,
            urgency: authoritativeUrgency,
            priority: authoritativePriority,
            status:
              requirePolicyReview ||
              isIdentityHiding ||
              needsManualReviewFromSeverity
                ? 'HUMAN_REVIEW_REQUIRED'
                : 'REGISTERED',
            department_id: finalDeptResolved.id,
            zone_id: validatedZoneId,
            sensitive_flag: isSensitive,
            identity_protection_flag: isIdentityHiding,
            human_intervention_required: Boolean(requirePolicyReview || isIdentityHiding || needsManualReviewFromSeverity),
            ai_extracted_json: JSON.stringify({
              original_category_id: policyEval.category_id || undefined,
              original_department_id: policyEval.responsible_department_id || undefined,
              policy_default_assignee: policyEval.default_assignee || undefined,
              policy_sla_days: policyEval.sla_days || undefined,
              policy_note: policyEval.policy_note || undefined,
              policy_sensitive: isSensitive,
              policy_identity_hiding: isIdentityHiding,
              policy_default_priority: policyEval.priority,
              policy_auto_resolution_allowed: policyAutoResolutionAllowed,
              policy_rule_id: policyEval.primary_rule_id,
              provider_mode: smartSeverity.aiFailed ? 'MOCK_FALLBACK' : 'GEMINI_LIVE',
              is_mock: smartSeverity.aiFailed,
              smart_severity: {
                ...smartSeverity,
                manualVerificationBypass,
                manualBypassReason: manualBypassReason || null,
                frontendSubmittedPriority: b.priority || null,
                evidenceVerification: evidenceVerification
                  ? {
                      status: evidenceVerification.status,
                      reason: evidenceVerification.reason,
                      matchesComplaint: evidenceVerification.matchesComplaint ?? null,
                      issueVisible: evidenceVerification.issueVisible ?? null,
                      isBlurry: evidenceVerification.isBlurry ?? null,
                      isIrrelevant: evidenceVerification.isIrrelevant ?? null,
                      isDuplicate: Boolean(evidenceVerification.isDuplicate),
                      confidence: evidenceVerification.confidence ?? null,
                      provider: evidenceVerification.provider || null,
                      modelUsed: evidenceVerification.modelUsed || null,
                    }
                  : null,
              },
            }),
            confidence_score: smartSeverity.confidence,
            sla_deadline: effectiveDue,
            created_by: b.actor_role && b.actor_role !== 'citizen' ? b.actor_name || 'CFC Clerk' : createdByUserId || citizenId,
            taluka: talukaVal,
            category_master_id: masterCategoryId,
            master_department_id: localRule?.department_id || masterCategory?.responsible_department_id || null,
            master_department_name: masterCategory?.responsible_department || null,
            policy_version: activePolicyVersion,
            effective_sla_days: effectiveSlaDays,
            answers_json: Object.keys(parsedAnswersObj).length > 0 ? JSON.stringify(parsedAnswersObj) : null,
            missing_fields_json: missingFieldIds.length > 0 ? JSON.stringify(missingFieldIds) : null,
            evidence_mode: masterCategory?.evidence_mode || computedEvidenceMode,
            client_request_id: clientRequestId,
            injection_detected: injectionAnalysis.detected,
          },
          include: {
            department: true,
            zone: true,
            citizen: { select: { id: true, name: true, phone: true } },
            assigned_officer: {
          select: {
            id: true,
            user_id: true,
            department_id: true,
            designation: true,
            employee_id: true,
            badge_no: true,
            is_available: true,
            user: { select: { name: true } },
          },
        },
            inspection_reports: true,
            approvals: true,
            evidence: true,
          },
        });
        break;
      } catch (createErr: any) {
        if (createErr?.code === 'P2002') {
          if (clientRequestId) {
            const target = Array.isArray(createErr?.meta?.target)
              ? createErr.meta.target.join(',')
              : String(createErr?.meta?.target || '');
            if (target.includes('client_request_id')) {
              const dupReq = await prisma.complaint.findUnique({
                where: { client_request_id: clientRequestId },
                include: {
                  department: true,
                  zone: true,
                  citizen: { select: { id: true, name: true, phone: true } },
                  assigned_officer: { include: { user: { select: { name: true } } } },
                  inspection_reports: true,
                  approvals: true,
                  evidence: true,
                },
              });
              if (dupReq) {
                if (!isStaffRole(sessionUser.role) && dupReq.citizen_id !== sessionUser.id) {
                  return NextResponse.json(
                    { error: 'Forbidden: client_request_id belongs to another citizen account.' },
                    { status: 403 }
                  );
                }
                const dupUpvotes = await getUpvotesMap([dupReq.id]);
                return NextResponse.json(
                  { ...mapComplaintToUiGrievance(dupReq, dupUpvotes), deduplicated: true },
                  { status: 200 }
                );
              }
            }
          }
          if (attempt < 7) {
            token = `MH-MC-${now.getFullYear()}-${Math.floor(100000 + Math.random() * 899999)}`;
            continue;
          }
        }
        throw createErr;
      }
    }

    if (injectionAnalysis.detected) {
      await logBlockedPromptInjection({
        complaintId: created.id,
        complaintCode: created.complaint_id,
        actorId: createdByUserId || citizenId,
        actorRole: sessionUser.role,
        analysis: injectionAnalysis,
      }).catch(() => {});
    }

    // Extension 05: Mark linked persistent draft as SUBMITTED (never deletes submitted grievance)
    const draftRef =
      typeof b.draft_id === 'string' && b.draft_id.trim()
        ? b.draft_id.trim()
        : typeof b.draft_session_key === 'string' && b.draft_session_key.trim()
          ? b.draft_session_key.trim()
          : clientRequestId;
    if (draftRef) {
      await markDraftSubmitted(citizenId, draftRef, created.id);
    }

    if (resolvedPhotoUrls.length > 0) {
      for (let pIdx = 0; pIdx < resolvedPhotoUrls.length; pIdx++) {
        const pUrl = resolvedPhotoUrls[pIdx];
        const extMime = pUrl.toLowerCase().endsWith('.png')
          ? 'image/png'
          : pUrl.toLowerCase().endsWith('.webp')
            ? 'image/webp'
            : 'image/jpeg';
        await prisma.complaintEvidence.create({
          data: {
            complaint_id: created.id,
            role: 'BEFORE',
            file_type: extMime,
            file_url: pUrl,
            caption: `Citizen intake evidence ${resolvedPhotoUrls.length > 1 ? `(${pIdx + 1}/${resolvedPhotoUrls.length})` : ''}`.trim(),
            uploaded_by_id: createdByUserId || citizenId,
            sha256_hash: pIdx === 0 ? evidenceVerification?.sha256 || null : null,
            perceptual_hash: pIdx === 0 ? evidenceVerification?.perceptualHash || null : null,
            width: pIdx === 0 ? evidenceVerification?.width ?? null : null,
            height: pIdx === 0 ? evidenceVerification?.height ?? null : null,
            captured_at: pIdx === 0 && evidenceVerification?.capturedAt ? new Date(evidenceVerification.capturedAt) : null,
            exif_lat: pIdx === 0 ? evidenceVerification?.exifLat ?? validLat : validLat,
            exif_lng: pIdx === 0 ? evidenceVerification?.exifLng ?? validLng : validLng,
            verification_status: pIdx === 0 ? evidenceVerification?.status || 'MANUAL_REVIEW' : 'PENDING',
            verification_json: pIdx === 0 && evidenceVerification ? JSON.stringify(evidenceVerification) : null,
          },
        });
      }
    }

    // Audit log for backend AI Severity Classification (& Image Verification if attached)
    await prisma.auditLog.create({
      data: {
        user_id: createdByUserId || citizenId,
        actor_type: smartSeverity.aiFailed ? 'SYSTEM' : 'AI_SYSTEM',
        action: 'AI_SEVERITY_CLASSIFIED',
        entity_type: 'Complaint',
        entity_id: created.id,
        complaint_id: created.id,
        new_values: JSON.stringify({
          severity: smartSeverity.severity,
          confidence: smartSeverity.confidence,
          evidenceRequired: smartSeverity.evidenceRequired,
          recommendedDepartment: smartSeverity.recommendedDepartment,
          provider: smartSeverity.provider,
          modelUsed: smartSeverity.modelUsed,
          aiFailed: smartSeverity.aiFailed,
          manualVerificationBypass,
          frontendSubmittedPriority: b.priority || null,
        }),
      },
    }).catch(() => {});

    if (evidenceVerification) {
      await prisma.auditLog.create({
        data: {
          user_id: createdByUserId || citizenId,
          actor_type: evidenceVerification.aiFailed ? 'SYSTEM' : 'AI_SYSTEM',
          action: 'AI_IMAGE_VERIFIED',
          entity_type: 'ComplaintEvidence',
          entity_id: created.id,
          complaint_id: created.id,
          new_values: JSON.stringify({
            status: evidenceVerification.status,
            matchesComplaint: evidenceVerification.matchesComplaint ?? null,
            issueVisible: evidenceVerification.issueVisible ?? null,
            isBlurry: evidenceVerification.isBlurry ?? null,
            isIrrelevant: evidenceVerification.isIrrelevant ?? null,
            isDuplicate: Boolean(evidenceVerification.isDuplicate),
            provider: evidenceVerification.provider || null,
            reason: evidenceVerification.reason,
          }),
        },
      }).catch(() => {});
    }

    if (missingFieldIds.length > 0 && created?.id) {
      await prisma.complaintEvent
        .create({
          data: {
            complaint_id: created.id,
            event_type: 'INTAKE_FOLLOWUP_REQUESTED',
            actor_role: 'SYSTEM',
            description: `Follow-up requested for missing/invalid intake field(s) under policy ${activePolicyVersion}: ${missingFieldIds.join(', ')}. Report preserved and urgent/sensitive review not delayed.`,
          },
        })
        .catch(() => {});
      await prisma.notification
        .create({
          data: {
            user_id: created.citizen_id,
            complaint_id: created.id,
            channel: 'IN_APP',
            title: `Additional details requested for #${created.complaint_id}`,
            message: `Your complaint is registered safely. Please share: ${missingFieldIds.join(', ')}.`,
          },
        })
        .catch(() => {});
    }

    await prisma.complaintEvent.create({
      data: {
        complaint_id: created.id,
        event_type: 'REGISTERED',
        actor_role: (b.actor_role || 'CITIZEN').toUpperCase(),
        description:
          isSensitive || policyEval.identity_protection_required
            ? `Grievance registered via ${b.channel || 'web'}. Token ${token} issued.`
            : `Grievance registered via ${b.channel || 'web'}. Token ${token} issued by ${b.actor_name || b.citizen_name || 'Citizen'}.`,
      },
    });

    await prisma.complaintStatusHistory.create({
      data: {
        complaint_id: created.id,
        from_status: 'DRAFT',
        to_status: created.status,
        changed_by_id: createdByUserId || citizenId,
        remarks: `Registered via ${b.channel || 'web'}`,
      },
    });

    // Agent 04: Duplicate check & Zero-Silent-Drops RootIncident linking
    try {
      const dupCheck = await DuplicateService.detectDuplicates({
        department_id: created.department_id,
        category: created.category,
        location: created.location,
        description: created.description,
        currentComplaintId: created.id,
      });
      if (dupCheck.recommendation === 'GROUP_UNDER_ROOT_INCIDENT' && dupCheck.matched_complaints.length > 0) {
        await DuplicateService.linkToRootIncident({
          complaintId: created.id,
          departmentId: created.department_id,
          zoneId: created.zone_id,
          category: created.category,
          location: created.location,
          matchedComplaintIds: dupCheck.matched_complaints.map((m) => m.id),
          actorId: citizenId,
        });
      }
    } catch (dupErr) {
      console.warn('Non-blocking duplicate clustering notice:', dupErr);
    }

    // T7: Evaluate & audit AUTO_RESOLVE_V1 verdict for every registered case via /api/grievances too
    try {
      const intakeForPost = {
        category: uiMapping?.label || b.category || 'other',
        subcategory: b.landmark || '',
        description: rawText,
        location_text: b.location_text || '',
        urgency: (urgencyMap[b.priority] as any) || 'MEDIUM',
        affected_population: 'Ward residents',
        missing_details: [],
        language: b.language || 'en',
        sensitive: isSensitive,
        confidence: isSensitive ? 0.72 : 0.94,
        public_safety_flag: isSensitive,
        legal_or_enforcement_flag: false,
        suggested_department_code: (finalDeptResolved.code as any) || 'SWM',
        provider_mode: 'MOCK_FALLBACK' as const,
        is_mock: true,
        model_used: 'grievance-post-intake',
        ai_failed: false,
      };
      const arVerdict = await recordAndApplySafeAutoResolve({
        complaintId: created.id,
        complaintToken: created.complaint_id,
        currentStatus: created.status,
        citizenId,
        intake: intakeForPost,
        policy: policyEval,
        complaintText: rawText,
        estimatedCost: b.estimated_cost ?? null,
        requiresFieldWork: b.requires_field_work,
        requiresContractor: Boolean(b.requires_contractor),
        requiresApproval: Boolean(b.requires_approval),
        resolverUserId: createdByUserId || citizenId,
      });
      if (arVerdict.approved) {
        await AgentToolExecutor.toolDispatchWebhook({
          complaintId: created.id,
          eventType: 'AUTO_RESOLVED',
          webhookTarget: 'mock',
        });
      }
    } catch (arErr) {
      console.warn('Non-blocking auto-resolve verdict audit notice:', arErr);
    }

    // For non-sensitive complaints, AI directly assigns an officer of the respected department
    let pendingAssignEmail: any = null;
    if (!isSensitive && !created.assigned_officer_id) {
      try {
        const execRes = await AgentToolExecutor.executeAutonomousBackendPipeline(created.id, {
          skipCitizenStatusEmail: true,
          deferAssignmentEmail: true,
        });
        pendingAssignEmail = execRes?.assignment?.pendingEmail || null;
      } catch (assignErr) {
        console.warn('Non-blocking AI auto-assignment notice:', assignErr);
      }
    }

    // Agent 06 & Email: Dispatch independent admin, verified officer & citizen confirmation emails concurrently.
    // In EMAIL_MODE=real, defer via Vercel waitUntil so the citizen gets their tracking token in ~1-2s
    // while ALL emails, webhooks, and multichannel logs still complete reliably in the background.
    const postCommitDispatch = async () => {
      try {
        await Promise.allSettled([
          EmailService.notifyNewComplaint(created.id).catch(() => {}),
          (async () => {
            if (pendingAssignEmail) {
              await EmailService.notifyAssignment(pendingAssignEmail).catch(() => {});
            }
            await EmailService.notifyNewComplaintOfficer(created.id).catch(() => {});
          })(),
          EmailService.notifyComplaintReceivedCitizen(created.id).catch(() => {}),
        ]);
        await AgentToolExecutor.toolDispatchWebhook({
          complaintId: created.id,
          eventType: 'GRIEVANCE_REGISTERED',
          webhookTarget: 'mock',
        });
        await AgentToolExecutor.toolSendMultichannelNotification({
          complaintId: created.id,
          channels: ['WHATSAPP', 'EMAIL'],
        });
      } catch (toolErr) {
        console.warn('Non-blocking AgentToolExecutor notice:', toolErr);
      }
    };
    if (shouldDeferSideEffects()) {
      runInBackground('grievance-post-commit', postCommitDispatch);
    } else {
      await postCommitDispatch();
    }

    // Create real DB Notification for citizen ("Complaint received") & broadcast SSE live update
    await prisma.notification
      .create({
        data: {
          user_id: citizenId,
          complaint_id: created.id,
          channel: 'IN_APP',
          title: `Complaint Received • #${token}`,
          message: `Your grievance has been saved and routed to ${finalDeptResolved.name}. Track live status with token ${token}.`,
          is_read: false,
          delivery_status: 'DELIVERED',
        },
      })
      .catch(() => {});

    publishRealtimeEvent({
      type: 'COMPLAINT_CREATED',
      complaintId: created.id,
      complaintToken: token,
      departmentCode: finalDeptResolved.code,
      targetDepartmentId: finalDeptResolved.id,
      targetUserId: citizenId,
      citizenId,
      summary: `Complaint #${token} filed (${finalDeptResolved.code})`,
    });

    const refreshed = await prisma.complaint.findUnique({
      where: { id: created.id },
      include: {
        department: true,
        zone: true,
        citizen: { select: { id: true, name: true, phone: true } },
        assigned_officer: {
          select: {
            id: true,
            user_id: true,
            department_id: true,
            designation: true,
            employee_id: true,
            badge_no: true,
            is_available: true,
            user: { select: { name: true } },
          },
        },
        inspection_reports: true,
        approvals: true,
        evidence: true,
      },
    });

    const createdUpvotesMap = await getUpvotesMap([created.id]);
    const mappedCreated = mapComplaintToUiGrievance(refreshed, createdUpvotesMap);
    const createdIsOwner = Boolean(refreshed && refreshed.citizen_id === sessionUser.id);
    if (refreshed && !createdIsOwner && SecurityGuard.isSensitiveComplaintRecord(refreshed)) {
      return NextResponse.json(
        SecurityGuard.isAuthorizedSensitiveViewer(sessionUser, refreshed)
          ? SecurityGuard.maskSensitiveForAuthorizedScreen(mappedCreated, {
              protectLocation: Boolean(refreshed.identity_protection_flag),
            })
          : SecurityGuard.redactSensitiveUiGrievance(mappedCreated),
        { status: 201 }
      );
    }
    return NextResponse.json(mappedCreated, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    const b = await req.json();
    if (!b.id) return NextResponse.json({ error: 'id required' }, { status: 400 });

    if (isReadOnlyStaffRole(auth.user.role)) {
      return NextResponse.json(
        { error: `Forbidden: Role '${auth.user.role}' is read-only and cannot modify grievances.` },
        { status: 403 }
      );
    }

    const staffAuthorized = isMutableStaffRole(auth.user.role);
    const mutatingWorkflowFields = Boolean(
      b.department_id ||
        b.ward_id ||
        b.due_at ||
        b.priority ||
        b.severity_override ||
        b.assigned_to ||
        b.assigned_officer_id ||
        b.stage ||
        b.status ||
        b.approval_status ||
        b.event
    );
    if (!staffAuthorized && mutatingWorkflowFields) {
      return NextResponse.json(
        { error: 'Forbidden: Only authorised municipal staff can route, assign, or alter grievance status.' },
        { status: 403 }
      );
    }

    const existing = await prisma.complaint.findFirst({
      where: { OR: [{ id: String(b.id) }, { complaint_id: String(b.id) }] },
    });
    if (!existing) return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });

    const data: any = {};
    if (b.department_id) {
      const deptCheck = await resolveValidDepartment(String(b.department_id));
      if ('error' in deptCheck) {
        return NextResponse.json({ error: deptCheck.error }, { status: 400 });
      }
      data.department_id = deptCheck.id;
      if (deptCheck.id !== existing.department_id) {
        if (/^D\d{3}$/i.test(deptCheck.code)) {
          data.master_department_id = deptCheck.code;
          data.master_department_name = deptCheck.name;
        } else {
          data.master_department_id = null;
          data.master_department_name = null;
        }
        if (existing.ai_extracted_json) {
          try {
            const parsed = JSON.parse(existing.ai_extracted_json);
            if (parsed && typeof parsed === 'object') {
              parsed.original_department_id = /^D\d{3}$/i.test(deptCheck.code) ? deptCheck.code : null;
              data.ai_extracted_json = JSON.stringify(parsed);
            }
          } catch {}
        }
      }
    }
    if (b.ward_id) {
      const validZone = await resolveValidZoneId(String(b.ward_id));
      if (!validZone) {
        return NextResponse.json({ error: `Invalid ward_id '${b.ward_id}'.` }, { status: 400 });
      }
      data.zone_id = validZone;
    }
    if (b.due_at) data.sla_deadline = new Date(b.due_at);
    if (b.priority) {
      const pMap: Record<string, string> = { low: 'LOW', medium: 'MEDIUM', high: 'HIGH', critical: 'CRITICAL' };
      const uMap: Record<string, string> = { low: 'LOW', medium: 'MEDIUM', high: 'HIGH', critical: 'EMERGENCY' };
      data.priority = pMap[b.priority] || existing.priority;
      data.urgency = uMap[b.priority] || existing.urgency;
    }

    // Authorised Admin / Senior Officer / Supervisor AI Severity Override with full Audit Log
    let severityOverrideMeta: {
      fromSeverity: string;
      toSeverity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
      reason: string;
    } | null = null;
    if (b.severity_override) {
      if (!['ADMIN', 'SENIOR_OFFICER', 'DEPARTMENT_SUPERVISOR'].includes(auth.user.role)) {
        return NextResponse.json(
          { error: 'Forbidden: Only Admin, Senior Officer, or Department Supervisor can override AI severity.' },
          { status: 403 }
        );
      }
      const nextSevRaw = String(b.severity_override.severity || '').trim().toUpperCase();
      if (!['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(nextSevRaw)) {
        return NextResponse.json(
          { error: 'Severity override must be CRITICAL, HIGH, MEDIUM, or LOW.' },
          { status: 400 }
        );
      }
      const nextSev = nextSevRaw as 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
      const overrideReason = String(b.severity_override.reason || '').trim();
      if (overrideReason.length < 4) {
        return NextResponse.json(
          { error: 'Please provide a brief reason (min 4 characters) for overriding AI severity.' },
          { status: 400 }
        );
      }
      let existingAiJson: Record<string, any> = {};
      if (existing.ai_extracted_json) {
        try {
          existingAiJson = JSON.parse(existing.ai_extracted_json);
        } catch {}
      }
      const existingSmart = existingAiJson.smart_severity || {};
      const fromSeverity = String(existingSmart.severity || existing.priority || 'MEDIUM').toUpperCase();
      const overrideSlaHours =
        nextSev === 'CRITICAL' ? 4 : nextSev === 'HIGH' ? 12 : nextSev === 'MEDIUM' ? 24 : 48;
      data.priority = nextSev;
      data.urgency =
        nextSev === 'CRITICAL'
          ? 'EMERGENCY'
          : nextSev === 'HIGH'
            ? 'HIGH'
            : nextSev === 'MEDIUM'
              ? 'MEDIUM'
              : 'LOW';
      if (!b.due_at) {
        data.sla_deadline = new Date(Date.now() + overrideSlaHours * 3600000);
      }
      data.evidence_mode =
        existing.evidence_mode === 'before_after'
          ? 'before_after'
          : nextSev === 'CRITICAL'
            ? 'required'
            : nextSev === 'HIGH' || nextSev === 'MEDIUM'
              ? 'optional'
              : 'not_required';
      data.ai_extracted_json = JSON.stringify({
        ...existingAiJson,
        smart_severity: {
          ...existingSmart,
          severity: nextSev,
          slaHours: overrideSlaHours,
          suggestedPriority:
            nextSev === 'CRITICAL' ? 'IMMEDIATE' : nextSev === 'HIGH' || nextSev === 'MEDIUM' ? 'STANDARD' : 'ROUTINE',
          evidenceRequired: nextSev === 'CRITICAL',
          evidencePolicy:
            nextSev === 'CRITICAL'
              ? 'MANDATORY'
              : nextSev === 'HIGH' || nextSev === 'MEDIUM'
                ? 'RECOMMENDED'
                : 'NOT_REQUIRED',
          adminOverride: {
            by: auth.user.name,
            userId: auth.user.id,
            role: auth.user.role,
            fromSeverity,
            toSeverity: nextSev,
            reason: overrideReason,
            at: new Date().toISOString(),
          },
        },
      });
      severityOverrideMeta = { fromSeverity, toSeverity: nextSev, reason: overrideReason };
    }

    let resolvedOfficerRecord: {
      id: string;
      user_id: string;
      department_id: string;
      designation: string;
      user: { name: string };
    } | null = null;
    if (b.assigned_officer_id) {
      const byId = await prisma.officer.findUnique({
        where: { id: String(b.assigned_officer_id) },
        include: { user: { select: { name: true } } },
      });
      if (!byId) {
        return NextResponse.json({ error: `Invalid assigned_officer_id '${b.assigned_officer_id}'.` }, { status: 400 });
      }
      data.assigned_officer_id = byId.id;
      data.needs_officer = false;
      resolvedOfficerRecord = byId;
    } else if (b.assigned_to) {
      const rawAssignee = String(b.assigned_to).trim();
      const cleanName = rawAssignee.split('(')[0].trim();
      const targetDeptId = data.department_id || existing.department_id;

      const byExact = await prisma.officer.findFirst({
        where: {
          department_id: targetDeptId,
          user: { name: { in: Array.from(new Set([rawAssignee, cleanName].filter(Boolean))) } },
        },
        include: { user: { select: { name: true } } },
      });
      const byExactAnyDept =
        byExact ||
        (await prisma.officer.findFirst({
          where: { user: { name: { in: Array.from(new Set([rawAssignee, cleanName].filter(Boolean))) } } },
          include: { user: { select: { name: true } } },
        }));
      const byContains =
        byExactAnyDept ||
        (await prisma.officer.findFirst({
          where: {
            department_id: targetDeptId,
            user: { name: containsInsensitive(cleanName || rawAssignee) },
          },
          include: { user: { select: { name: true } } },
        })) ||
        (await prisma.officer.findFirst({
          where: { user: { name: containsInsensitive(cleanName || rawAssignee) } },
          include: { user: { select: { name: true } } },
        }));

      if (!byContains) {
        return NextResponse.json(
          {
            error: `Officer '${rawAssignee}' not found in the Officer Directory. Provision the account under Staff & 7-Role RBAC first.`,
          },
          { status: 400 }
        );
      }
      data.assigned_officer_id = byContains.id;
      data.needs_officer = false;
      resolvedOfficerRecord = byContains;
    }

    const explicitNextStatus = uiStageToPrismaStatus(b.stage, b.status, b.approval_status);
    const nextStatus =
      explicitNextStatus ||
      (data.assigned_officer_id && ['DRAFT', 'REGISTERED', 'TRIAGED'].includes(existing.status)
        ? 'ASSIGNED'
        : undefined);
    if (nextStatus === 'CLOSED' && existing.status !== 'CLOSED') {
      const taskGate = await canCloseComplaint(existing.id);
      if (!taskGate.canClose) {
        return NextResponse.json(
          {
            error: `Cannot close complaint while ${taskGate.incomplete.length} required linked department task(s) are incomplete.`,
            code: 'TASKS_INCOMPLETE',
            incomplete: taskGate.incomplete,
          },
          { status: 409 }
        );
      }
    }
    if (nextStatus) {
      if (['RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'CLOSED'].includes(nextStatus)) {
        const beforeUrl = b.before_photo_url || b.before_evidence_url || null;
        const afterUrl = b.after_photo_url || b.after_evidence_url || b.evidence_url || null;
        for (const [label, u] of [
          ['BEFORE photo', beforeUrl],
          ['AFTER photo', afterUrl],
        ] as const) {
          if (u) {
            const val = SecurityGuard.validateEvidenceFile({ url: String(u) });
            if (!val.isValid) {
              return NextResponse.json({ error: `${label}: ${val.error}` }, { status: 400 });
            }
          }
        }
        const evCheck = await checkResolutionEvidenceRequirement(prisma, existing.id, {
          note: b.event?.remarks || b.resolution_note || null,
          incomingBeforeUrl: beforeUrl ? String(beforeUrl) : null,
          incomingAfterUrl: afterUrl ? String(afterUrl) : null,
        });
        if (!evCheck.ok) {
          return NextResponse.json(
            { error: evCheck.error, evidence_mode: evCheck.mode, missing: evCheck.missing },
            { status: evCheck.status }
          );
        }
        if (beforeUrl) {
          await prisma.complaintEvidence.create({
            data: {
              complaint_id: existing.id,
              file_url: String(beforeUrl),
              file_type: 'image/jpeg',
              role: 'BEFORE',
              caption: 'Pre-work condition photo',
              uploaded_by_id: auth.user.id,
              is_internal: false,
            },
          });
        }
        if (afterUrl) {
          await prisma.complaintEvidence.create({
            data: {
              complaint_id: existing.id,
              file_url: String(afterUrl),
              file_type: 'image/jpeg',
              role: 'AFTER',
              caption: 'Post-resolution ground proof photo',
              uploaded_by_id: auth.user.id,
              is_internal: false,
            },
          });
        }
      }
      data.status = nextStatus;
    }

    const deptChanged = Boolean(data.department_id && data.department_id !== existing.department_id);
    const officerChanged = Boolean(
      data.assigned_officer_id && data.assigned_officer_id !== existing.assigned_officer_id
    );
    const priorAssignCount =
      !deptChanged && (officerChanged || (nextStatus === 'ASSIGNED' && existing.status !== 'ASSIGNED'))
        ? await prisma.complaintAssignment.count({ where: { complaint_id: existing.id } })
        : 0;
    const isFirstAssignment =
      !deptChanged &&
      (officerChanged || (Boolean(nextStatus) && nextStatus === 'ASSIGNED' && existing.status !== 'ASSIGNED')) &&
      existing.assigned_officer_id === null &&
      priorAssignCount === 0;

    let updatedUpvotesMap: Record<string, number>;
    if (b.toggle_upvote === true) {
      const upvoteRes = await toggleComplaintUpvote(existing.id, auth.user.id);
      updatedUpvotesMap = { [existing.id]: upvoteRes.upvotes };
    } else if (b.upvotes !== undefined) {
      const totalUpvotes = await setComplaintUpvoteCount(existing.id, Number(b.upvotes));
      updatedUpvotesMap = { [existing.id]: totalUpvotes };
    } else {
      updatedUpvotesMap = await getUpvotesMap([existing.id]);
    }

    const updated = await prisma.complaint.update({
      where: { id: existing.id },
      data,
      include: {
        department: true,
        zone: true,
        citizen: { select: { id: true, name: true, phone: true } },
        assigned_officer: {
          select: {
            id: true,
            user_id: true,
            department_id: true,
            designation: true,
            employee_id: true,
            badge_no: true,
            is_available: true,
            user: { select: { name: true } },
          },
        },
        inspection_reports: { orderBy: { created_at: 'desc' }, take: 1 },
        approvals: { orderBy: { created_at: 'desc' }, take: 1 },
        evidence: { orderBy: { created_at: 'desc' }, take: 10 },
        root_incident: {
          select: {
            incident_code: true,
            title: true,
            _count: { select: { complaints: true } },
          },
        },
        sla_risk_alerts: {
          where: { status: 'OPEN' },
          orderBy: { created_at: 'desc' },
          take: 3,
          select: { id: true, risk_level: true, risk_score: true, reason: true, recommended_action: true },
        },
        human_reviews: { orderBy: { created_at: 'desc' }, take: 1, select: { status: true, review_reason: true } },
        tasks: { select: { id: true, status: true, required: true, department_code: true, transfer_count: true, handoffs: { select: { id: true } } } },
      },
    });

    if (severityOverrideMeta) {
      await prisma.auditLog.create({
        data: {
          user_id: auth.user.id,
          actor_type: 'HUMAN',
          action: 'ADMIN_SEVERITY_OVERRIDE',
          entity_type: 'Complaint',
          entity_id: existing.id,
          complaint_id: existing.id,
          old_values: JSON.stringify({
            severity: severityOverrideMeta.fromSeverity,
            priority: existing.priority,
            urgency: existing.urgency,
          }),
          new_values: JSON.stringify({
            severity: severityOverrideMeta.toSeverity,
            priority: updated.priority,
            urgency: updated.urgency,
            reason: severityOverrideMeta.reason,
            overriddenBy: auth.user.name,
            role: auth.user.role,
          }),
        },
      });
      await prisma.complaintEvent.create({
        data: {
          complaint_id: existing.id,
          event_type: 'SEVERITY_OVERRIDDEN',
          actor_id: auth.user.id,
          actor_role: auth.user.role,
          description: `Authorised ${auth.user.role} (${auth.user.name}) overrode AI severity: ${severityOverrideMeta.fromSeverity} → ${severityOverrideMeta.toSeverity}. Reason: ${severityOverrideMeta.reason}`,
        },
      });
    }

    if (b.event) {
      await prisma.complaintEvent.create({
        data: {
          complaint_id: existing.id,
          event_type: String(b.event.action || 'UPDATED').toUpperCase(),
          actor_role: String(b.event.actor_role || 'ADMIN').toUpperCase(),
          description: b.event.remarks || 'Case updated',
          payload_json: JSON.stringify({ actor_name: b.event.actor_name, remarks_mr: b.event.remarks_mr }),
        },
      });
    }

    let statusHistoryId: string | null = null;
    if (nextStatus && nextStatus !== existing.status) {
      const histRow = await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: existing.id,
          from_status: existing.status,
          to_status: nextStatus,
          changed_by_id: auth.user.id,
          remarks: b.event?.remarks || `Status updated to ${nextStatus}`,
        },
      });
      statusHistoryId = histRow.id;
    }

    let createdAssignmentId: string | null = null;
    if (
      data.assigned_officer_id &&
      data.assigned_officer_id !== existing.assigned_officer_id &&
      resolvedOfficerRecord
    ) {
      const assignmentRow = await prisma.complaintAssignment.create({
        data: {
          complaint_id: existing.id,
          assigned_to_user_id: resolvedOfficerRecord.user_id,
          assigned_by_user_id: auth.user.id,
          role: resolvedOfficerRecord.designation,
          notes: b.event?.remarks || `Assigned to ${resolvedOfficerRecord.user.name} via grievance desk`,
        },
      });
      createdAssignmentId = assignmentRow.id;

      try {
        await prisma.$transaction(async (tx) => {
          await WorkProgressService.syncStageDirect(tx, {
            complaintId: existing.id,
            stageNumber: 2,
            toStatus: 'COMPLETED',
            actorId: auth.user.id,
            actorName: auth.user.name,
            actorRole: auth.user.role,
            responsibleOfficerId: resolvedOfficerRecord!.id,
            responsibleName: resolvedOfficerRecord!.user.name,
            remark: `Department: ${updated.department?.name || 'Department'} (${updated.department?.code || ''}) | Method: Manual Assignment${
              b.event?.remarks ? ` | ${b.event.remarks}` : ''
            }`,
            reason: 'Manual Assignment',
          });
        });
      } catch (wpErr) {
        if (WorkProgressService.isMissingTableError(wpErr)) {
          console.warn('[PUT /api/grievances] Work progress tables not present; skipping Stage 2 sync.');
        } else {
          throw wpErr;
        }
      }

      await prisma.auditLog.create({
        data: {
          user_id: auth.user.id,
          actor_type: 'HUMAN',
          action: 'ASSIGN_OFFICER',
          entity_type: 'Complaint',
          entity_id: existing.id,
          complaint_id: existing.id,
          old_values: JSON.stringify({ assigned_officer_id: existing.assigned_officer_id || null }),
          new_values: JSON.stringify({
            assigned_officer_id: data.assigned_officer_id,
            assigned_to_name: resolvedOfficerRecord.user.name,
            assignment_id: assignmentRow.id,
          }),
        },
      });
    } else if (
      (data.department_id && data.department_id !== existing.department_id) ||
      (nextStatus && nextStatus !== existing.status)
    ) {
      await prisma.auditLog.create({
        data: {
          user_id: auth.user.id,
          actor_type: 'HUMAN',
          action:
            data.department_id && data.department_id !== existing.department_id
              ? 'ROUTE_DEPARTMENT'
              : 'UPDATE_STATUS',
          entity_type: 'Complaint',
          entity_id: existing.id,
          complaint_id: existing.id,
          old_values: JSON.stringify({
            department_id: existing.department_id,
            status: existing.status,
          }),
          new_values: JSON.stringify({
            department_id: updated.department_id,
            status: updated.status,
          }),
        },
      });
    }

    // T8: Dispatch idempotent simulated workflow webhooks for manual routing, assignment & status lifecycle
    const whEvents: Array<{ eventType: string; idempotencyKey: string }> = [];
    if (data.department_id && data.department_id !== existing.department_id) {
      whEvents.push({
        eventType: 'MANUAL_ROUTED',
        idempotencyKey: `WH:${existing.id}:MANUAL_ROUTED:${data.department_id}:mock`,
      });
    }
    if (data.assigned_officer_id && data.assigned_officer_id !== existing.assigned_officer_id) {
      whEvents.push({
        eventType: 'MANUAL_ASSIGNED',
        idempotencyKey: `WH:${existing.id}:MANUAL_ASSIGNED:${data.assigned_officer_id}:mock`,
      });
    }
    if (nextStatus && nextStatus !== existing.status) {
      const statusEventMap: Record<string, string> = {
        ESCALATED: 'SLA_ESCALATION',
        RESOLUTION_REPORTED: 'COMPLAINT_RESOLVED',
        CITIZEN_NOTIFIED: 'COMPLAINT_RESOLVED',
        CLOSED: 'COMPLAINT_CLOSED',
        REOPENED: 'COMPLAINT_REOPENED',
      };
      const mappedEvt = statusEventMap[nextStatus];
      if (mappedEvt) {
        whEvents.push({
          eventType: mappedEvt,
          idempotencyKey: `WH:${existing.id}:${mappedEvt}:mock`,
        });
      }
    }
    for (const evt of whEvents) {
      await AgentToolExecutor.toolDispatchWebhook({
        complaintId: existing.id,
        eventType: evt.eventType,
        webhookTarget: 'mock',
        idempotencyKey: evt.idempotencyKey,
      }).catch((e) => console.warn('[PUT /api/grievances] webhook notice:', e));
    }

    // Feature 3: Non-blocking assignment & citizen status emails run concurrently (no mutual log dependency)
    // If both department and officer changed in the same request, notify ONCE via ASSIGN_OFFICER
    // using existing recipient resolution (verified officer email, else verified department email).
    const transitionEpoch = existing.updated_at.getTime();
    const emailTasks: Promise<unknown>[] = [
      EmailService.notifyCitizenStatusChange({
        complaintId: existing.id,
        fromStatus: existing.status,
        toStatus: nextStatus || existing.status,
        historyId: statusHistoryId || createdAssignmentId || String(transitionEpoch),
        departmentChanged: deptChanged,
        firstAssignment: isFirstAssignment,
        targetDepartmentId: updated.department_id,
        targetDepartmentName: updated.department?.name || null,
      }).catch(() => {}),
    ];

    if (deptChanged && officerChanged) {
      emailTasks.push(
        EmailService.notifyAssignment({
          complaintId: existing.id,
          departmentId: updated.department_id,
          officerId: data.assigned_officer_id,
          assignmentId: `dept_officer:${updated.department_id}:${data.assigned_officer_id}:${transitionEpoch}`,
          mode: 'ASSIGN_OFFICER',
        }).catch(() => {})
      );
    } else if (deptChanged) {
      emailTasks.push(
        EmailService.notifyAssignment({
          complaintId: existing.id,
          departmentId: updated.department_id,
          assignmentId: `dept:${updated.department_id}:${transitionEpoch}`,
          mode: 'ASSIGN_DEPARTMENT',
        }).catch(() => {})
      );
    } else if (officerChanged) {
      emailTasks.push(
        EmailService.notifyAssignment({
          complaintId: existing.id,
          departmentId: updated.department_id,
          officerId: data.assigned_officer_id,
          assignmentId: `officer:${updated.department_id}:${data.assigned_officer_id}:${transitionEpoch}`,
          mode: 'ASSIGN_OFFICER',
        }).catch(() => {})
      );
    }

    await Promise.allSettled(emailTasks);

    if (deptChanged || officerChanged || (nextStatus && nextStatus !== existing.status)) {
      const citizenNotifTitle =
        nextStatus === 'CLOSED' || nextStatus === 'RESOLUTION_REPORTED'
          ? `Grievance Resolved • #${updated.complaint_id}`
          : deptChanged
            ? `Department Handoff Done • #${updated.complaint_id}`
            : officerChanged
              ? `Department Assigned • #${updated.complaint_id}`
              : `Status Updated • #${updated.complaint_id}`;
      const citizenNotifMessage =
        nextStatus === 'CLOSED' || nextStatus === 'RESOLUTION_REPORTED'
          ? `Your grievance #${updated.complaint_id} has been marked ${updated.status}. Please review and confirm.`
          : deptChanged
            ? `Your grievance #${updated.complaint_id} was handed off to ${updated.department?.name || 'the assigned department'}.`
            : officerChanged
              ? `${updated.assigned_officer?.user?.name || 'An officer'} (${updated.department?.name || ''}) is now assigned to #${updated.complaint_id}.`
              : `Status changed to ${updated.status} for grievance #${updated.complaint_id}.`;

      await prisma.notification
        .create({
          data: {
            user_id: updated.citizen_id,
            complaint_id: updated.id,
            channel: 'IN_APP',
            title: citizenNotifTitle,
            message: citizenNotifMessage,
            is_read: false,
            delivery_status: 'DELIVERED',
          },
        })
        .catch(() => {});

      publishRealtimeEvent({
        type:
          nextStatus === 'CLOSED' || nextStatus === 'RESOLUTION_REPORTED'
            ? 'COMPLAINT_RESOLVED'
            : officerChanged
              ? 'OFFICER_ASSIGNED'
              : deptChanged
                ? 'DEPT_ASSIGNED'
                : 'TASK_HANDOFF',
        complaintId: updated.id,
        complaintToken: updated.complaint_id,
        targetDepartmentId: updated.department_id,
        targetUserId: updated.citizen_id,
        citizenId: updated.citizen_id,
        summary: `Case ${updated.complaint_id} updated → ${updated.status}`,
      });
    }

    const mappedUpdated = mapComplaintToUiGrievance(updated, updatedUpvotesMap);
    const updatedIsOwner = updated.citizen_id === auth.user.id;
    if (!updatedIsOwner && SecurityGuard.isSensitiveComplaintRecord(updated)) {
      return NextResponse.json(
        SecurityGuard.isAuthorizedSensitiveViewer(auth.user, updated)
          ? SecurityGuard.maskSensitiveForAuthorizedScreen(mappedUpdated, {
              protectLocation: Boolean(updated.identity_protection_flag),
            })
          : SecurityGuard.redactSensitiveUiGrievance(mappedUpdated)
      );
    }
    return NextResponse.json(mappedUpdated);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
