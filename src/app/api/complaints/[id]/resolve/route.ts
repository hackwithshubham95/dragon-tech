import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { hasPermission } from '@/lib/permissions';
import { AgentToolExecutor } from '@/lib/services/agent-tool-executor';
import { EmailService } from '@/lib/services/email-service';
import { verifyAndSaveEvidence } from '@/lib/services/evidence-verifier';
import { checkResolutionEvidenceRequirement } from '@/lib/services/evidence-policy';
import { WorkProgressService } from '@/lib/services/work-progress-service';
import { publishRealtimeEvent } from '@/lib/realtime-bus';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const sessionUser = getAuthenticatedUser(req);
    if (!sessionUser || !hasPermission(sessionUser.role, 'COMPLAINT_RESOLVE')) {
      return NextResponse.json(
        { error: 'Unauthorized: Only Field Officers, Supervisors, or Admin can submit resolution reports.' },
        { status: sessionUser ? 403 : 401 }
      );
    }

    const { id } = params;
    const body = await req.json();
    const {
      actions_taken,
      materials_used,
      evidence_url,
      after_evidence_url,
      before_evidence_url,
      is_verified = true,
      verification_notes,
      next_status,
      auto_notify_citizen = true,
    } = body;
    const afterUrl = after_evidence_url || evidence_url || null;
    const beforeUrl = before_evidence_url || null;

    if (beforeUrl) {
      const val = SecurityGuard.validateEvidenceFile({ url: beforeUrl });
      if (!val.isValid) {
        return NextResponse.json({ error: val.error }, { status: 400 });
      }
    }
    if (afterUrl) {
      const val = SecurityGuard.validateEvidenceFile({ url: afterUrl });
      if (!val.isValid) {
        return NextResponse.json({ error: val.error }, { status: 400 });
      }
    }

    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id }, { complaint_id: id }] },
      include: { citizen: true, work_orders: { where: { status: 'IN_PROGRESS' } } },
    });

    if (!complaint) {
      return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });
    }

    const trimmedNote = String(actions_taken || verification_notes || '').trim();
    const evidenceCheck = await checkResolutionEvidenceRequirement(prisma, complaint.id, {
      note: trimmedNote,
      incomingBeforeUrl: beforeUrl,
      incomingAfterUrl: afterUrl,
    });
    if (!evidenceCheck.ok) {
      return NextResponse.json(
        { error: evidenceCheck.error, evidence_mode: evidenceCheck.mode, missing: evidenceCheck.missing },
        { status: evidenceCheck.status }
      );
    }

    if (!trimmedNote) {
      return NextResponse.json({ error: 'Actions taken description is required' }, { status: 400 });
    }

    const actualResolverId = sessionUser.id;

    // Persist any inline BEFORE photo first so AFTER verification can pair against it
    if (beforeUrl) {
      try {
        await verifyAndSaveEvidence({
          complaintId: complaint.id,
          role: 'BEFORE',
          dataBase64OrUrl: String(beforeUrl),
          note: 'Pre-work condition photo',
          uploadedById: actualResolverId,
        });
      } catch {
        await prisma.complaintEvidence.create({
          data: {
            complaint_id: complaint.id,
            file_url: beforeUrl,
            file_type: 'image/jpeg',
            role: 'BEFORE',
            caption: 'Pre-work condition photo',
            uploaded_by_id: actualResolverId,
            is_internal: false,
          },
        });
      }
    }

    // Create Resolution Report
    const resolutionReport = await prisma.resolutionReport.create({
      data: {
        complaint_id: complaint.id,
        resolved_by_id: actualResolverId,
        actions_taken,
        materials_used: materials_used || 'Standard municipal spares & consumables',
        citizen_signoff: false,
        is_verified: Boolean(is_verified),
        verification_notes: verification_notes || null,
      },
    });

    // Close any in-progress work orders
    if (complaint.work_orders.length > 0) {
      await prisma.workOrder.updateMany({
        where: { complaint_id: complaint.id, status: 'IN_PROGRESS' },
        data: {
          status: 'COMPLETED',
          scheduled_end: new Date(),
        },
      });
    }

    // Determine target status
    let targetStatus = next_status;
    if (!targetStatus) {
      if (!is_verified) {
        targetStatus = 'VERIFICATION_PENDING';
      } else if (auto_notify_citizen) {
        targetStatus = 'CITIZEN_NOTIFIED';
      } else {
        targetStatus = 'RESOLUTION_REPORTED';
      }
    }

    // Update Complaint Status
    const updated = await prisma.complaint.update({
      where: { id: complaint.id },
      data: { status: targetStatus },
    });

    await prisma.$transaction(async (tx) => {
      await WorkProgressService.syncStageDirect(tx, {
        complaintId: complaint.id,
        stageNumber: 6,
        toStatus: 'COMPLETED',
        actorId: actualResolverId,
        actorName: sessionUser.name,
        actorRole: sessionUser.role,
        remark: actions_taken,
      });
      await WorkProgressService.syncStageDirect(tx, {
        complaintId: complaint.id,
        stageNumber: 7,
        toStatus: is_verified ? 'COMPLETED' : 'IN_PROGRESS',
        actorId: actualResolverId,
        actorName: sessionUser.name,
        actorRole: sessionUser.role,
        remark: actions_taken,
      });
    }).catch(() => {});

    // Record Status History
    const statusHist = await prisma.complaintStatusHistory.create({
      data: {
        complaint_id: complaint.id,
        from_status: complaint.status,
        to_status: targetStatus,
        changed_by_id: actualResolverId,
        remarks: `Resolution reported: ${actions_taken}. Verification: ${is_verified ? 'Verified on-site' : 'Pending verification'}`,
      },
    });

    if (auto_notify_citizen && targetStatus === 'CITIZEN_NOTIFIED') {
      await EmailService.notifyCitizenFeedbackRequest(complaint.id).catch(() => {});
    } else {
      await EmailService.notifyCitizenStatusChange({
        complaintId: complaint.id,
        fromStatus: complaint.status,
        toStatus: targetStatus,
        historyId: statusHist.id,
      }).catch(() => {});
    }

    // Attach & automatically verify officer AFTER photo evidence (EXIF metadata + hash + Gemini Vision)
    let evidenceVerification: any = null;
    if (afterUrl) {
      try {
        const verified = await verifyAndSaveEvidence({
          complaintId: complaint.id,
          role: 'AFTER',
          dataBase64OrUrl: String(afterUrl),
          note: 'Post-resolution ground proof photo',
          uploadedById: actualResolverId,
        });
        evidenceVerification = verified.verification;
      } catch (verErr) {
        console.warn('[POST resolve] evidence verifier fallback:', verErr);
        await prisma.complaintEvidence.create({
          data: {
            complaint_id: complaint.id,
            file_url: afterUrl,
            file_type: 'image/jpeg',
            role: 'AFTER',
            caption: 'Post-resolution ground proof photo',
            uploaded_by_id: actualResolverId,
            is_internal: false,
          },
        });
      }
    }

    // Event
    await prisma.complaintEvent.create({
      data: {
        complaint_id: complaint.id,
        event_type: 'RESOLUTION_REPORTED',
        actor_id: actualResolverId,
        description: `Remediation executed on site. Status: ${targetStatus}. Actions: ${actions_taken}`,
      },
    });

    // Citizen Notification
    if (auto_notify_citizen) {
      await prisma.notification.create({
        data: {
          user_id: complaint.citizen_id,
          complaint_id: complaint.id,
          channel: 'IN_APP',
          title: `Action Completed for Grievance #${complaint.complaint_id}`,
          message: `Work has been reported completed on site. Actions: ${actions_taken}. Please check and confirm satisfaction.`,
          is_read: false,
        },
      });
    }

    await AgentToolExecutor.toolDispatchWebhook({
      complaintId: complaint.id,
      eventType: 'COMPLAINT_RESOLVED',
      webhookTarget: 'mock',
      idempotencyKey: `WH:${complaint.id}:COMPLAINT_RESOLVED:${resolutionReport.id}:mock`,
      customPayload: { is_verified: Boolean(is_verified), target_status: targetStatus },
    }).catch((e) => console.warn('[POST resolve] webhook notice:', e));

    publishRealtimeEvent({
      type: 'COMPLAINT_RESOLVED',
      complaintId: complaint.id,
      complaintToken: complaint.complaint_id,
      targetDepartmentId: complaint.department_id,
      targetUserId: complaint.citizen_id,
      citizenId: complaint.citizen_id,
      summary: `Resolution reported for ${complaint.complaint_id}`,
    });

    return NextResponse.json({
      success: true,
      report: resolutionReport,
      complaint: updated,
      status: targetStatus,
      ...(evidenceVerification ? { evidence_verification: evidenceVerification } : {}),
    });
  } catch (error: any) {
    console.error('Resolution submission error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
