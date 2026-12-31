// JanSahayak AI - Confirmed Registration Endpoint
// Registers the grievance ONLY after the citizen reviews, edits, or confirms the AI extraction.
// Recalculates Smart Severity server-side (never trusts frontend severity), enforces CRITICAL photo rules,
// verifies uploaded evidence securely, and invokes Agent 04, 06, and 05.

import { NextRequest, NextResponse } from 'next/server';
import { CaseOrchestrator } from '@/lib/services/case-orchestrator';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { resolveValidActorId, resolveValidCitizenId } from '@/lib/services/fk-resolver';
import { classifyComplaintSeverity, verifyComplaintImage } from '@/lib/services/smart-severity';
import { storeEvidenceImage } from '@/lib/services/image-storage';
import { markDraftSubmitted } from '@/lib/services/ext05-service';

export async function POST(req: NextRequest) {
  try {
    const sessionUser = getAuthenticatedUser(req);
    const body = await req.json();
    const {
      citizenId,
      confirmedCategory,
      confirmedSubcategory,
      confirmedDescription,
      confirmedLocation,
      confirmedUrgency,
      confirmedDepartmentId,
      confirmedZoneId,
      latitude,
      longitude,
      originalText,
      language,
      evidenceUrl,
      manualVerificationBypass,
      manualVerificationReason,
      affectedPopulation,
      aiExtractedJson,
      retrievedHistoricalCaseIds,
      matchedDuplicateIds,
      estimatedCost,
      requiresFieldWork,
      requiresContractor,
      requiresApproval,
      clientRequestId,
      client_request_id,
      draftId,
      draft_id,
      draftSessionKey,
    } = body;

    const idempotencyKeyRaw =
      typeof clientRequestId === 'string' && clientRequestId.trim()
        ? clientRequestId.trim()
        : typeof client_request_id === 'string' && client_request_id.trim()
          ? client_request_id.trim()
          : null;
    const effectiveClientRequestId = idempotencyKeyRaw ? idempotencyKeyRaw.slice(0, 128) : null;

    // Extension 05: Idempotent pre-check before creating another grievance on chatbot retry
    if (effectiveClientRequestId) {
      const existingByKey = await prisma.complaint.findUnique({
        where: { client_request_id: effectiveClientRequestId },
        include: { department: true, zone: true },
      });
      if (existingByKey) {
        if (sessionUser?.role === 'CITIZEN' && existingByKey.citizen_id !== sessionUser.id) {
          return NextResponse.json(
            { error: 'Forbidden: submission key belongs to another citizen account.' },
            { status: 403 }
          );
        }
        return NextResponse.json({
          success: true,
          deduplicated: true,
          complaint: existingByKey,
          initialStatus: existingByKey.status,
        });
      }
    }

    const citizenResolved = await resolveValidCitizenId(
      sessionUser?.role === 'CITIZEN' ? sessionUser.id : citizenId,
      sessionUser
    );
    if ('error' in citizenResolved) {
      return NextResponse.json({ error: citizenResolved.error }, { status: 400 });
    }
    const actualCitizenId = citizenResolved.id;
    const actorId = (await resolveValidActorId(sessionUser?.id, actualCitizenId)) || actualCitizenId;

    // 1. Authoritative backend Smart Severity recalculation (never trust frontend severity!)
    const smartSeverity = await classifyComplaintSeverity({
      text: originalText || confirmedDescription || '',
      description: confirmedDescription || '',
      location: confirmedLocation || '',
      category: confirmedCategory || '',
      language: language || 'en',
    });

    // 2. Store any base64 evidence securely outside PostgreSQL
    let resolvedEvidenceUrl: string | undefined =
      typeof evidenceUrl === 'string' && evidenceUrl.trim() ? evidenceUrl.trim() : undefined;
    if (resolvedEvidenceUrl && resolvedEvidenceUrl.startsWith('data:')) {
      try {
        const stored = await storeEvidenceImage(resolvedEvidenceUrl);
        resolvedEvidenceUrl = stored.url;
      } catch (imgErr: any) {
        return NextResponse.json({ error: imgErr?.message || 'Invalid image upload.' }, { status: 400 });
      }
    }

    const bypassFlag = Boolean(manualVerificationBypass);
    const bypassReason =
      typeof manualVerificationReason === 'string' ? manualVerificationReason.trim().slice(0, 300) : '';

    // 3. Enforce conditional photo upload for CRITICAL complaints
    if (smartSeverity.severity === 'CRITICAL' && !resolvedEvidenceUrl && !bypassFlag) {
      return NextResponse.json(
        {
          error:
            'Photo evidence is mandatory for CRITICAL safety complaints. Upload a clear photo (JPG/PNG/WEBP) or use Emergency Manual Verification.',
          code: 'EVIDENCE_REQUIRED',
          severity: 'CRITICAL',
          analysis: smartSeverity,
        },
        { status: 400 }
      );
    }

    // 4. AI image verification + DB duplicate check when photo attached
    let evidenceVerification: any = null;
    if (resolvedEvidenceUrl) {
      try {
        evidenceVerification = await verifyComplaintImage({
          fileUrl: resolvedEvidenceUrl,
          complaintText: originalText || confirmedDescription || confirmedCategory || 'Civic complaint',
          category: confirmedCategory,
          severity: smartSeverity.severity,
        });
      } catch (verErr: any) {
        evidenceVerification = {
          status: 'MANUAL_REVIEW',
          reason: verErr?.message || 'Could not verify image automatically; queued for manual review.',
          aiFailed: true,
        };
      }
    }

    const authoritativeUrgency =
      smartSeverity.severity === 'CRITICAL'
        ? 'EMERGENCY'
        : smartSeverity.severity === 'MEDIUM'
          ? 'MEDIUM'
          : 'LOW';

    const enrichedAiJson = {
      ...(aiExtractedJson || {}),
      smart_severity: {
        ...smartSeverity,
        manualVerificationBypass: bypassFlag,
        manualBypassReason: bypassReason || null,
        frontendSubmittedUrgency: confirmedUrgency || null,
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
    };

    const context = {
      actorId,
      actorRole: (sessionUser?.role || 'CITIZEN') as any,
    };

    const result = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: actualCitizenId,
        confirmedCategory,
        confirmedSubcategory,
        confirmedDescription,
        confirmedLocation,
        confirmedUrgency: authoritativeUrgency,
        confirmedDepartmentId,
        confirmedZoneId,
        latitude,
        longitude,
        originalText: originalText || confirmedDescription,
        language: language || 'mr',
        evidenceUrl: resolvedEvidenceUrl,
        affectedPopulation,
        aiExtractedJson: enrichedAiJson,
        retrievedHistoricalCaseIds,
        matchedDuplicateIds,
        estimatedCost,
        requiresFieldWork,
        requiresContractor,
        requiresApproval,
        clientRequestId: effectiveClientRequestId,
      },
      context
    );

    if (!result.success) {
      return NextResponse.json({ error: result.error || result.message }, { status: 400 });
    }

    // Extension 05: If idempotent retry hit a race condition, return existing record cleanly
    if (result.complaint?.deduplicated) {
      if (sessionUser?.role === 'CITIZEN' && result.complaint.citizen_id !== sessionUser.id) {
        return NextResponse.json(
          { error: 'Forbidden: submission key belongs to another citizen account.' },
          { status: 403 }
        );
      }
      return NextResponse.json({
        success: true,
        deduplicated: true,
        complaint: result.complaint,
        initialStatus: result.complaint.status,
      });
    }

    const linkedDraftRef =
      typeof draftId === 'string' && draftId.trim()
        ? draftId.trim()
        : typeof draft_id === 'string' && draft_id.trim()
          ? draft_id.trim()
          : typeof draftSessionKey === 'string' && draftSessionKey.trim()
            ? draftSessionKey.trim()
            : effectiveClientRequestId;
    if (result.complaint?.id && linkedDraftRef) {
      await markDraftSubmitted(actualCitizenId, linkedDraftRef, result.complaint.id);
    }

    // 5. Persist severity metadata, evidence verification details & audit log on created complaint
    const complaintId = result.complaint?.id;
    if (complaintId) {
      const needsHumanReview =
        (smartSeverity.severity === 'CRITICAL' && bypassFlag) ||
        Boolean(smartSeverity.aiFailed) ||
        Boolean(evidenceVerification && evidenceVerification.status !== 'VERIFIED');

      await prisma.complaint
        .update({
          where: { id: complaintId },
          data: {
            priority: smartSeverity.severity,
            urgency: authoritativeUrgency,
            confidence_score: smartSeverity.confidence,
            evidence_mode:
              smartSeverity.severity === 'CRITICAL'
                ? 'required'
                : smartSeverity.severity === 'MEDIUM'
                  ? 'optional'
                  : 'not_required',
            ...(needsHumanReview
              ? { human_intervention_required: true, status: 'HUMAN_REVIEW_REQUIRED' }
              : {}),
          },
        })
        .catch(() => {});

      if (resolvedEvidenceUrl && evidenceVerification) {
        const existingEv = await prisma.complaintEvidence.findFirst({
          where: { complaint_id: complaintId, file_url: resolvedEvidenceUrl },
          orderBy: { created_at: 'desc' },
        });
        if (existingEv) {
          await prisma.complaintEvidence
            .update({
              where: { id: existingEv.id },
              data: {
                role: 'INTAKE',
                sha256_hash: evidenceVerification.sha256 || null,
                perceptual_hash: evidenceVerification.perceptualHash || null,
                width: evidenceVerification.width ?? null,
                height: evidenceVerification.height ?? null,
                captured_at: evidenceVerification.capturedAt ? new Date(evidenceVerification.capturedAt) : null,
                exif_lat: evidenceVerification.exifLat ?? null,
                exif_lng: evidenceVerification.exifLng ?? null,
                verification_status: evidenceVerification.status,
                verification_json: JSON.stringify(evidenceVerification),
              },
            })
            .catch(() => {});
        }
      }

      await prisma.auditLog
        .create({
          data: {
            user_id: actorId,
            actor_type: smartSeverity.aiFailed ? 'SYSTEM' : 'AI_SYSTEM',
            action: 'AI_SEVERITY_CLASSIFIED',
            entity_type: 'Complaint',
            entity_id: complaintId,
            complaint_id: complaintId,
            new_values: JSON.stringify({
              severity: smartSeverity.severity,
              confidence: smartSeverity.confidence,
              evidenceRequired: smartSeverity.evidenceRequired,
              recommendedDepartment: smartSeverity.recommendedDepartment,
              provider: smartSeverity.provider,
              modelUsed: smartSeverity.modelUsed,
              aiFailed: smartSeverity.aiFailed,
              manualVerificationBypass: bypassFlag,
            }),
          },
        })
        .catch(() => {});
    }

    return NextResponse.json({
      success: true,
      complaint: result.complaint,
      smartSeverity,
      evidenceVerification,
      policy: result.policy,
      initialStatus: result.initialStatus,
      duplicateAnalysis: result.duplicateAnalysis,
      rootIncident: result.rootIncident,
      agent06Execution: result.agent06Execution,
      slaRisk: result.slaRisk,
      autoResolveVerdict: result.autoResolveVerdict,
    });
  } catch (error: any) {
    console.error('Confirmed registration error:', error);
    return NextResponse.json({ error: error.message || 'Registration failed' }, { status: 500 });
  }
}
