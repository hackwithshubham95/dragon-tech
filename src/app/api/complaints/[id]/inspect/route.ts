import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { hasPermission } from '@/lib/permissions';
import { EmailService } from '@/lib/services/email-service';
import { WorkProgressService } from '@/lib/services/work-progress-service';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const sessionUser = getAuthenticatedUser(req);
    if (!sessionUser || !hasPermission(sessionUser.role, 'COMPLAINT_INSPECT')) {
      return NextResponse.json(
        { error: 'Unauthorized: Only Field Officers, Supervisors, or Admin can submit inspection reports.' },
        { status: sessionUser ? 403 : 401 }
      );
    }

    const { id } = params;
    const body = await req.json();
    const {
      visit_date,
      location_verified = true,
      problem_confirmed = true,
      severity = 'MEDIUM',
      required_work,
      materials_required,
      findings,
      estimated_cost,
      recommended_action,
      notes,
      evidence_url,
      requires_contractor = false,
      next_status = 'ACTION_PLANNED',
    } = body;

    if (!findings || !recommended_action) {
      return NextResponse.json(
        { error: 'Inspection findings and recommended action are required' },
        { status: 400 }
      );
    }

    // Validate photo URL / evidence if provided
    if (evidence_url) {
      const val = SecurityGuard.validateEvidenceFile({ url: evidence_url });
      if (!val.isValid) {
        return NextResponse.json({ error: val.error }, { status: 400 });
      }
    }

    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id }, { complaint_id: id }] },
      include: { department: true },
    });

    if (!complaint) {
      return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });
    }

    const actualInspectorId = sessionUser.id;

    const costNumber = estimated_cost ? parseFloat(estimated_cost.toString()) : null;

    // Check for Approval Gates:
    // 1. Expensive repairs > ₹25,000
    // 2. Road reconstruction / डांबरीकरण
    // 3. Bridge-related complaints / पूल
    // 4. Streetlight installation / नवीन खांब
    // 5. Water-tank repair / पाण्याची टाकी
    // 6. Town-planning or enforcement cases
    // 7. Contractor work
    const textCorpus = [
      complaint.category || '',
      complaint.subcategory || '',
      complaint.original_text || '',
      findings || '',
      required_work || '',
      recommended_action || '',
    ].join(' ').toLowerCase();

    let requiresApproval = false;
    let approvalReason = '';

    if (costNumber && costNumber > 25000) {
      requiresApproval = true;
      approvalReason = `High expenditure (₹${costNumber.toLocaleString('en-IN')}) exceeds field delegation limit (> ₹25,000)`;
    } else if (requires_contractor || textCorpus.includes('contractor') || textCorpus.includes('कंत्राटदार')) {
      requiresApproval = true;
      approvalReason = 'Contractor engagement requires executive work-order sanction';
    } else if (textCorpus.includes('road reconstruction') || textCorpus.includes('डांबरीकरण') || textCorpus.includes('रस्ता पुनर्बांधणी')) {
      requiresApproval = true;
      approvalReason = 'Road reconstruction & major civil engineering work gate';
    } else if (textCorpus.includes('bridge') || textCorpus.includes('flyover') || textCorpus.includes('पूल') || textCorpus.includes('उड्डाणपूल')) {
      requiresApproval = true;
      approvalReason = 'Bridge/structure safety structural repair approval gate';
    } else if (textCorpus.includes('streetlight installation') || textCorpus.includes('नवीन खांब') || textCorpus.includes('new pole')) {
      requiresApproval = true;
      approvalReason = 'New capital asset / Streetlight installation approval gate';
    } else if (textCorpus.includes('water tank') || textCorpus.includes('पाण्याची टाकी') || textCorpus.includes('water-tank')) {
      requiresApproval = true;
      approvalReason = 'Municipal water-storage reservoir repair sanction';
    } else if (
      complaint.sensitive_flag ||
      textCorpus.includes('town planning') ||
      textCorpus.includes('encroachment') ||
      textCorpus.includes('अतिक्रमण') ||
      textCorpus.includes('demolition') ||
      textCorpus.includes('enforcement')
    ) {
      requiresApproval = true;
      approvalReason = 'Town-planning / statutory enforcement / sensitive oversight gate';
    }

    // Determine target status
    let targetStatus = next_status;
    if (requiresApproval) {
      targetStatus = 'APPROVAL_PENDING';
    }

    // Create Inspection Report with full checklist
    const report = await prisma.inspectionReport.create({
      data: {
        complaint_id: complaint.id,
        inspector_id: actualInspectorId,
        inspection_date: visit_date ? new Date(visit_date) : new Date(),
        location_verified: Boolean(location_verified),
        problem_confirmed: Boolean(problem_confirmed),
        severity: severity || 'MEDIUM',
        required_work: required_work || null,
        materials_required: materials_required || null,
        findings,
        estimated_cost: costNumber,
        recommended_action,
        notes: notes || null,
        is_verified: true,
      },
    });

    // If approval is required, register a pending Approval record
    let pendingApproval = null;
    if (requiresApproval) {
      pendingApproval = await prisma.approval.create({
        data: {
          complaint_id: complaint.id,
          approver_id: actualInspectorId,
          approval_type: 'WORK_ORDER',
          status: 'PENDING',
          comments: approvalReason,
        },
      });
    }

    // Update complaint status
    const updatedComplaint = await prisma.complaint.update({
      where: { id: complaint.id },
      data: { status: targetStatus },
    });

    await prisma.$transaction(async (tx) => {
      await WorkProgressService.syncStageDirect(tx, {
        complaintId: complaint.id,
        stageNumber: 3,
        toStatus: 'COMPLETED',
        actorId: actualInspectorId,
        actorName: sessionUser.name,
        actorRole: sessionUser.role,
        remark: `Inspection: ${findings.slice(0, 200)} | Action: ${recommended_action}`,
        approvalAmount: costNumber,
      });
    }).catch(() => {});

    // Record Status History
    const statusHist = await prisma.complaintStatusHistory.create({
      data: {
        complaint_id: complaint.id,
        from_status: complaint.status,
        to_status: targetStatus,
        changed_by_id: actualInspectorId,
        remarks: `Inspection completed: ${findings.slice(0, 100)}... ${requiresApproval ? `[Approval Required: ${approvalReason}]` : ''}`,
      },
    });

    await EmailService.notifyCitizenStatusChange({
      complaintId: complaint.id,
      fromStatus: complaint.status,
      toStatus: targetStatus,
      historyId: statusHist.id,
    }).catch(() => {});

    // Attach Photo Evidence if provided
    if (evidence_url) {
      await prisma.complaintEvidence.create({
        data: {
          complaint_id: complaint.id,
          file_url: evidence_url,
          file_type: 'image/jpeg',
          caption: 'Site inspection verification photo',
          uploaded_by_id: actualInspectorId,
          is_internal: true,
        },
      });
    }

    // Event
    await prisma.complaintEvent.create({
      data: {
        complaint_id: complaint.id,
        event_type: 'INSPECTION_COMPLETED',
        actor_id: actualInspectorId,
        actor_role: 'FIELD_OFFICER',
        description: `Field inspection conducted. Status: ${targetStatus}. Recommended: ${recommended_action}${requiresApproval ? ` (${approvalReason})` : ''}`,
      },
    });

    return NextResponse.json({
      success: true,
      report,
      requires_approval: requiresApproval,
      approval_reason: approvalReason,
      approval: pendingApproval,
      status: targetStatus,
      complaint: updatedComplaint,
    });
  } catch (error: any) {
    console.error('Inspection submission error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
