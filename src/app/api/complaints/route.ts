import { NextRequest, NextResponse } from 'next/server';
import { prisma, containsInsensitive } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';
import { getAuthenticatedUser, isReadOnlyStaffRole, isStaffRole, requireAuth } from '@/lib/server-auth';
import { EmailService } from '@/lib/services/email-service';
import { runInBackground, shouldDeferSideEffects } from '@/lib/background';
import { classifyComplaintSeverity, verifyComplaintImage } from '@/lib/services/smart-severity';
import { storeEvidenceImage } from '@/lib/services/image-storage';
import { publishRealtimeEvent } from '@/lib/realtime-bus';
import {
  resolveValidCitizenId,
  resolveValidDepartment,
  resolveValidZoneId,
} from '@/lib/services/fk-resolver';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status');
    const department_id = searchParams.get('department_id');
    const urgency = searchParams.get('urgency');
    const priority = searchParams.get('priority');
    const search = searchParams.get('search');
    const citizen_id = searchParams.get('citizen_id');
    const assigned_officer_id = searchParams.get('assigned_officer_id');
    const escalatedOnly = searchParams.get('escalated') === 'true';
    const limit = parseInt(searchParams.get('limit') || '50', 10);

    const where: any = {};

    if (status && status !== 'ALL') {
      where.status = status;
    }

    if (department_id && department_id !== 'ALL') {
      where.department_id = department_id;
    }

    if (urgency && urgency !== 'ALL') {
      where.urgency = urgency;
    }

    if (priority && priority !== 'ALL') {
      where.priority = priority;
    }

    const sessionUser = getAuthenticatedUser(req);

    // Citizens can strictly only see their own complaints; unauthenticated public callers cannot read sensitive cases
    const andClauses: any[] = [];
    if (sessionUser?.role === 'CITIZEN') {
      if (citizen_id && citizen_id !== sessionUser.id) {
        return NextResponse.json(
          { error: 'Forbidden: Citizens can view only their own complaints.' },
          { status: 403 }
        );
      }
      where.citizen_id = sessionUser.id;
    } else if (!sessionUser) {
      andClauses.push({ sensitive_flag: false, identity_protection_flag: false });
      if (citizen_id) {
        return NextResponse.json(
          { error: 'Authentication required to filter by citizen_id.' },
          { status: 401 }
        );
      }
    } else if (citizen_id) {
      where.citizen_id = citizen_id;
    }

    if (assigned_officer_id) {
      where.assigned_officer_id = assigned_officer_id;
    }

    if (escalatedOnly) {
      andClauses.push({
        OR: sessionUser
          ? [
              { status: 'ESCALATED' },
              { urgency: 'EMERGENCY' },
              { priority: 'CRITICAL' },
              { sensitive_flag: true },
            ]
          : [{ status: 'ESCALATED' }, { urgency: 'EMERGENCY' }, { priority: 'CRITICAL' }],
      });
    }

    if (search) {
      andClauses.push({
        OR: [
          { complaint_id: containsInsensitive(search) },
          ...(sessionUser ? [{ original_text: containsInsensitive(search) }] : []),
          { description: containsInsensitive(search) },
          { location: containsInsensitive(search) },
          { category: containsInsensitive(search) },
        ],
      });
    }

    if (andClauses.length > 0) {
      where.AND = andClauses;
    }

    const complaints = await prisma.complaint.findMany({
      where,
      include: {
        department: { select: { id: true, name: true, code: true } },
        zone: { select: { id: true, name: true, zone_code: true } },
        citizen: { select: { id: true, name: true, phone: true, email: true } },
        assigned_officer: {
          select: {
            id: true,
            user_id: true,
            department_id: true,
            designation: true,
            employee_id: true,
            badge_no: true,
            is_available: true,
            user: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { created_at: 'desc' },
      take: limit,
    });

    const sanitizedComplaints = !sessionUser
      ? complaints.map((c) => ({
          ...c,
          citizen_id: '',
          original_text: SecurityGuard.redactPiiText(String(c.original_text || '')),
          description: SecurityGuard.redactPiiText(String(c.description || '')),
          location: SecurityGuard.redactPiiText(String(c.location || '')),
          citizen: c.citizen ? { id: '', name: 'Protected identity', phone: '', email: '' } : c.citizen,
          identity_masked: true,
        }))
      : complaints.map((c) => {
          const isOwner = Boolean(sessionUser && c.citizen_id === sessionUser.id);
          if (!isOwner && SecurityGuard.isSensitiveComplaintRecord(c)) {
            if (!SecurityGuard.isAuthorizedSensitiveViewer(sessionUser, c)) {
              return SecurityGuard.redactSensitivePrismaComplaint(c);
            }
            return SecurityGuard.maskSensitivePrismaForAuthorizedScreen(c);
          }
          if (!isOwner) {
            return {
              ...c,
              citizen_id: '',
              citizen: c.citizen ? { id: '', name: 'Protected identity', phone: '', email: '' } : c.citizen,
              identity_masked: true,
            };
          }
          return c;
        });

    return NextResponse.json({ complaints: sanitizedComplaints, total: sanitizedComplaints.length });
  } catch (error: any) {
    console.error('Error fetching complaints:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    if (isReadOnlyStaffRole(auth.user.role)) {
      return NextResponse.json(
        { error: `Forbidden: Role '${auth.user.role}' is read-only and cannot create complaints.` },
        { status: 403 }
      );
    }

    const body = await req.json();
    const {
      citizen_id,
      original_text,
      language = 'mr',
      category,
      subcategory,
      description,
      location,
      latitude,
      longitude,
      urgency = 'MEDIUM',
      priority = 'MEDIUM',
      department_id,
      zone_id,
      sensitive_flag = false,
      identity_protection_flag = false,
      is_draft = false,
      evidence_url,
      manual_verification_bypass = false,
      manual_verification_reason = '',
    } = body;

    if (auth.user.role === 'CITIZEN' && citizen_id && citizen_id !== auth.user.id) {
      return NextResponse.json(
        { error: 'Forbidden: Citizens cannot create complaints under another user ID.' },
        { status: 403 }
      );
    }

    if (!original_text || !category || !description || !location || !department_id) {
      return NextResponse.json(
        { error: 'Missing required grievance fields (text, category, description, location, department)' },
        { status: 400 }
      );
    }

    // Sanitize user input against prompt injection & HTML injection
    const sanitizedText = SecurityGuard.sanitizeCivicText(original_text);
    const sanitizedDesc = SecurityGuard.sanitizeCivicText(description);
    const sanitizedLocation = SecurityGuard.sanitizeCivicText(location);

    // Validate all foreign keys against existing DB records
    const citizenResolved = await resolveValidCitizenId(
      isStaffRole(auth.user.role) ? citizen_id : auth.user.id,
      auth.user
    );
    if ('error' in citizenResolved) {
      return NextResponse.json({ error: citizenResolved.error }, { status: 400 });
    }
    const citizenUserId = citizenResolved.id;

    const deptResolved = await resolveValidDepartment(department_id);
    if ('error' in deptResolved) {
      return NextResponse.json({ error: deptResolved.error }, { status: 400 });
    }
    const validDepartmentId = deptResolved.id;
    const validZoneId = await resolveValidZoneId(zone_id, sanitizedLocation);

    // NEVER trust frontend severity/urgency/evidenceRequired — classify server-side FIRST
    const smartSeverity = await classifyComplaintSeverity({
      text: `${sanitizedDesc}\n${sanitizedText}`.trim(),
      description: sanitizedDesc,
      location: sanitizedLocation,
      category,
      language,
    });

    // Validate & securely store image (outside PostgreSQL) BEFORE creating complaint or generating token
    let resolvedEvidenceUrl: string | null =
      typeof evidence_url === 'string' && evidence_url.trim() ? evidence_url.trim() : null;
    if (resolvedEvidenceUrl) {
      if (resolvedEvidenceUrl.startsWith('data:')) {
        try {
          const stored = await storeEvidenceImage(resolvedEvidenceUrl);
          resolvedEvidenceUrl = stored.url;
        } catch (imgErr: any) {
          return NextResponse.json({ error: imgErr?.message || 'Invalid image upload.' }, { status: 400 });
        }
      } else {
        const val = SecurityGuard.validateEvidenceFile({ url: resolvedEvidenceUrl });
        if (!val.isValid) {
          return NextResponse.json({ error: val.error }, { status: 400 });
        }
      }
    }

    const manualBypass = Boolean(manual_verification_bypass);
    const manualBypassReason = String(manual_verification_reason || '').trim().slice(0, 300);

    // Enforce mandatory image for CRITICAL complaints BEFORE generating any tracking token
    if (!is_draft && smartSeverity.severity === 'CRITICAL' && !resolvedEvidenceUrl && !manualBypass) {
      return NextResponse.json(
        {
          error:
            'Photo evidence is mandatory for CRITICAL safety complaints. Upload a valid photo (JPG, JPEG, PNG, or WEBP) or use the Emergency Manual Verification alternative.',
          code: 'EVIDENCE_REQUIRED',
          severity: 'CRITICAL',
          evidenceRequired: true,
          analysis: smartSeverity,
        },
        { status: 400 }
      );
    }

    // Run vision AI + duplicate check when image is attached
    let evidenceVerification: any = null;
    if (resolvedEvidenceUrl && !is_draft) {
      try {
        evidenceVerification = await verifyComplaintImage({
          fileUrl: resolvedEvidenceUrl,
          complaintText: `${sanitizedDesc}\n${sanitizedText}`.trim(),
          category,
          severity: smartSeverity.severity,
        });
      } catch (verErr: any) {
        evidenceVerification = {
          status: 'MANUAL_REVIEW',
          reason: verErr?.message || 'Image could not be verified automatically; queued for human review.',
          aiFailed: true,
        };
      }
    }

    const requiresManualReview =
      smartSeverity.aiFailed ||
      (smartSeverity.severity === 'CRITICAL' && manualBypass) ||
      Boolean(evidenceVerification && evidenceVerification.status !== 'VERIFIED');

    const authoritativePriority = smartSeverity.severity;
    const authoritativeUrgency =
      smartSeverity.severity === 'CRITICAL'
        ? 'EMERGENCY'
        : smartSeverity.severity === 'MEDIUM'
          ? 'MEDIUM'
          : 'LOW';

    // Generate unique complaint ID: MH-MC-2026-XXXXX
    const count = await prisma.complaint.count();
    let sequenceNumber = (count + 101).toString().padStart(5, '0');
    let complaint_id = `MH-MC-2026-${sequenceNumber}`;
    const existingToken = await prisma.complaint.findUnique({ where: { complaint_id }, select: { id: true } });
    if (existingToken) {
      sequenceNumber = String(Math.floor(10000 + Math.random() * 89999));
      complaint_id = `MH-MC-2026-${sequenceNumber}`;
    }

    // Calculate SLA deadline
    const categoryRecord = await prisma.complaintCategory.findFirst({
      where: { name: category, department_id: validDepartmentId },
      include: { sla_rules: true },
    });

    const slaHours = categoryRecord?.default_sla_hours || 48;
    const sla_deadline = new Date(Date.now() + slaHours * 60 * 60 * 1000);

    const initialStatus = is_draft
      ? 'DRAFT'
      : requiresManualReview
        ? 'HUMAN_REVIEW_REQUIRED'
        : 'REGISTERED';

    let complaint: any = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        complaint = await prisma.complaint.create({
          data: {
            complaint_id,
            citizen_id: citizenUserId,
            original_text: sanitizedText,
            language,
            category,
            subcategory: subcategory || null,
            description: sanitizedDesc,
            location: sanitizedLocation,
            latitude: latitude ? parseFloat(latitude) : null,
            longitude: longitude ? parseFloat(longitude) : null,
            urgency: authoritativeUrgency,
            priority: authoritativePriority,
            status: initialStatus,
            department_id: validDepartmentId,
            zone_id: validZoneId,
            sensitive_flag: Boolean(sensitive_flag),
            identity_protection_flag: Boolean(identity_protection_flag),
            human_intervention_required: requiresManualReview,
            evidence_mode:
              smartSeverity.severity === 'CRITICAL'
                ? 'required'
                : smartSeverity.severity === 'MEDIUM'
                  ? 'optional'
                  : 'not_required',
            confidence_score: smartSeverity.confidence,
            ai_extracted_json: JSON.stringify({
              provider_mode: smartSeverity.aiFailed ? 'MOCK_FALLBACK' : 'GEMINI_LIVE',
              is_mock: smartSeverity.aiFailed,
              smart_severity: {
                ...smartSeverity,
                manualVerificationBypass: manualBypass,
                manualBypassReason: manualBypassReason || null,
                frontendSubmittedPriority: priority || null,
                frontendSubmittedUrgency: urgency || null,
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
            sla_deadline,
            created_by: citizenUserId,
          },
          include: {
            department: { select: { id: true, name: true, code: true, description: true, is_active: true } },
            zone: true,
          },
        });
        break;
      } catch (createErr: any) {
        if (createErr?.code === 'P2002' && attempt < 7) {
          complaint_id = `MH-MC-2026-${Math.floor(100000 + Math.random() * 899999)}`;
          continue;
        }
        throw createErr;
      }
    }

    // Create Event
    await prisma.complaintEvent.create({
      data: {
        complaint_id: complaint.id,
        event_type: initialStatus === 'DRAFT' ? 'DRAFT_CREATED' : 'COMPLAINT_REGISTERED',
        actor_id: citizenUserId,
        actor_role: 'CITIZEN',
        description: `Grievance ${initialStatus === 'DRAFT' ? 'drafted' : 'registered successfully'} with token ${complaint_id}`,
      },
    });

    // Create Status History
    await prisma.complaintStatusHistory.create({
      data: {
        complaint_id: complaint.id,
        from_status: 'DRAFT',
        to_status: initialStatus,
        changed_by_id: citizenUserId,
        remarks: 'Citizen submission via digital portal.',
      },
    });

    // Attach Evidence if provided
    if (resolvedEvidenceUrl) {
      const extMime = resolvedEvidenceUrl.toLowerCase().endsWith('.png')
        ? 'image/png'
        : resolvedEvidenceUrl.toLowerCase().endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';
      await prisma.complaintEvidence.create({
        data: {
          complaint_id: complaint.id,
          role: 'INTAKE',
          file_url: resolvedEvidenceUrl,
          file_type: extMime,
          caption: 'Evidence uploaded by citizen',
          uploaded_by_id: citizenUserId,
          is_internal: false,
          sha256_hash: evidenceVerification?.sha256 || null,
          perceptual_hash: evidenceVerification?.perceptualHash || null,
          width: evidenceVerification?.width ?? null,
          height: evidenceVerification?.height ?? null,
          captured_at: evidenceVerification?.capturedAt ? new Date(evidenceVerification.capturedAt) : null,
          exif_lat: evidenceVerification?.exifLat ?? null,
          exif_lng: evidenceVerification?.exifLng ?? null,
          verification_status: evidenceVerification?.status || 'MANUAL_REVIEW',
          verification_json: evidenceVerification ? JSON.stringify(evidenceVerification) : null,
        },
      });
    }

    // Create Notification
    await prisma.notification.create({
      data: {
        user_id: citizenUserId,
        complaint_id: complaint.id,
        channel: 'IN_APP',
        title: `Grievance #${complaint_id} Registered`,
        message: `Your grievance regarding "${category}" at ${location} has been registered with SLA target ${slaHours} hours.`,
        is_read: false,
      },
    });

    // Audit Log
    await prisma.auditLog.create({
      data: {
        user_id: citizenUserId,
        action: 'SUBMIT_COMPLAINT',
        entity_type: 'Complaint',
        entity_id: complaint.id,
        complaint_id: complaint.id,
        new_values: JSON.stringify({ complaint_id, category, status: initialStatus, severity: smartSeverity.severity }),
      },
    });
    await prisma.auditLog.create({
      data: {
        user_id: citizenUserId,
        actor_type: smartSeverity.aiFailed ? 'SYSTEM' : 'AI_SYSTEM',
        action: 'AI_SEVERITY_CLASSIFIED',
        entity_type: 'Complaint',
        entity_id: complaint.id,
        complaint_id: complaint.id,
        new_values: JSON.stringify({
          severity: smartSeverity.severity,
          suggestedPriority: smartSeverity.suggestedPriority,
          confidence: smartSeverity.confidence,
          evidenceRequired: smartSeverity.evidenceRequired,
          provider: smartSeverity.provider,
          modelUsed: smartSeverity.modelUsed,
          aiFailed: smartSeverity.aiFailed,
          manualVerificationBypass: manualBypass,
        }),
      },
    }).catch(() => {});

    if (!is_draft) {
      const dispatchEmails = () =>
        Promise.allSettled([
          EmailService.notifyNewComplaint(complaint.id).catch(() => {}),
          EmailService.notifyNewComplaintOfficer(complaint.id).catch(() => {}),
          EmailService.notifyComplaintReceivedCitizen(complaint.id).catch(() => {}),
        ]);
      if (shouldDeferSideEffects()) {
        runInBackground('complaint-post-commit-emails', dispatchEmails);
      } else {
        await dispatchEmails();
      }
    }

    // Notify admins in real time
    publishRealtimeEvent({
      type: 'COMPLAINT_CREATED',
      complaintId: complaint.id,
      complaintToken: complaint.complaint_id,
      targetDepartmentId: complaint.department_id,
      citizenId: complaint.citizen_id,
      summary: `New ${authoritativePriority} complaint ${complaint.complaint_id} (${category})`,
    });

    return NextResponse.json(
      { success: true, complaint, smartSeverity, evidenceVerification },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('Error creating complaint:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

