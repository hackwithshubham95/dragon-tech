// JanSahayak AI - 8-Stage Work Progress Tracking Service
// Additive service that synchronizes ComplaintStageState, ComplaintStageHistory,
// ComplaintWorkCycle, and Complaint.status inside a single Prisma transaction.

import { prisma } from '@/lib/prisma';
import { checkResolutionEvidenceRequirement } from './evidence-policy';
import { runInBackground, shouldDeferSideEffects } from '@/lib/background';
import { ServerSessionUser, isReadOnlyStaffRole } from '@/lib/server-auth';
import { EmailService } from './email-service';

export const WORK_PROGRESS_STAGES = [
  { number: 1, key: 'REGISTRATION', label: 'Registration' },
  { number: 2, key: 'ASSIGNED_TO_OFFICER', label: 'Assigned to Officer' },
  { number: 3, key: 'SITE_INSPECTION', label: 'Site Inspection' },
  { number: 4, key: 'ESTIMATE_REVIEW', label: 'Estimate Review' },
  { number: 5, key: 'AWAITING_SANCTION', label: 'Awaiting Sanction' },
  { number: 6, key: 'WORK_IN_PROGRESS', label: 'Work in Progress' },
  { number: 7, key: 'WORK_COMPLETED', label: 'Work Completed' },
  { number: 8, key: 'CLOSED_WITH_FEEDBACK', label: 'Closed with Feedback' },
] as const;

/**
 * Dynamic Site Inspection rule:
 * - HIGH / CRITICAL priority (or EMERGENCY urgency) => Stage 3 (Site Inspection) REQUIRED (8 stages)
 * - LOW / MEDIUM priority => Stage 3 (Site Inspection) SKIPPED from working process (7 stages)
 * Stage 3 DB row is preserved so changing priority automatically hides/restores it.
 */
export function isSiteInspectionRequired(priority?: string | null, urgency?: string | null): boolean {
  const p = String(priority || '').trim().toUpperCase();
  const u = String(urgency || '').trim().toUpperCase();
  return p === 'HIGH' || p === 'CRITICAL' || u === 'HIGH' || u === 'EMERGENCY' || u === 'CRITICAL';
}

export type StageStatus =
  | 'PENDING'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'NOT_REQUIRED'
  | 'RETURNED'
  | 'REJECTED'
  | 'BLOCKED';

type TxClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

function statusToComplaintState(
  stageNumber: number,
  newStatus: StageStatus,
  currentComplaintStatus: string
): string | null {
  if (newStatus === 'COMPLETED') {
    switch (stageNumber) {
      case 2:
        return 'ASSIGNED';
      case 3:
        return 'ACTION_PLANNED';
      case 4:
        return 'APPROVAL_PENDING';
      case 5:
        return 'WORK_ASSIGNED';
      case 6:
        return 'VERIFICATION_PENDING';
      case 7:
        return 'CITIZEN_NOTIFIED';
      case 8:
        return 'CLOSED';
      default:
        return null;
    }
  }
  if (newStatus === 'NOT_REQUIRED') {
    if (stageNumber === 4) return 'APPROVAL_PENDING';
    if (stageNumber === 5) return 'WORK_ASSIGNED';
    return null;
  }
  if (newStatus === 'IN_PROGRESS') {
    if (stageNumber === 3) return 'INSPECTION_PENDING';
    if (stageNumber === 4) return 'ACTION_PLANNED';
    if (stageNumber === 5) return 'APPROVAL_PENDING';
    if (stageNumber === 6) return 'WORK_ASSIGNED';
    if (stageNumber === 7) return 'VERIFICATION_PENDING';
    if (stageNumber === 8) return 'CITIZEN_NOTIFIED';
    return null;
  }
  if (newStatus === 'RETURNED' && stageNumber === 4) {
    return 'INSPECTION_PENDING';
  }
  if (newStatus === 'REJECTED' && stageNumber === 5) {
    return 'ACTION_PLANNED';
  }
  if (newStatus === 'BLOCKED' && stageNumber === 6) {
    return currentComplaintStatus === 'CLOSED' ? null : 'WAITING_FOR_EXTERNAL_AGENCY';
  }
  return null;
}

export class WorkProgressService {
  static isMissingTableError(err: unknown): boolean {
    const code = (err as { code?: string } | null)?.code;
    const msg = String((err as { message?: string } | null)?.message || '');
    return code === 'P2021' || (msg.includes('does not exist') && msg.includes('complaint_'));
  }

  static async ensureActiveCycle(tx: TxClient, complaintId: string) {
    const existingCycle = await tx.complaintWorkCycle.findFirst({
      where: { complaint_id: complaintId, is_active: true },
      orderBy: { cycle_number: 'desc' },
    });
    if (existingCycle) return existingCycle;

    const latestCycle = await tx.complaintWorkCycle.findFirst({
      where: { complaint_id: complaintId },
      orderBy: { cycle_number: 'desc' },
    });
    if (latestCycle) return latestCycle;

    const complaint = await tx.complaint.findUnique({
      where: { id: complaintId },
      include: { assigned_officer: { include: { user: { select: { name: true } } } } },
    });
    if (!complaint) throw new Error('Complaint not found');

    const cycle = await tx.complaintWorkCycle.create({
      data: {
        complaint_id: complaint.id,
        cycle_number: 1,
        is_active: complaint.status !== 'CLOSED' && complaint.status !== 'CANCELLED_WITH_REASON',
        started_at: complaint.created_at,
      },
    });

    const stageRows = WORK_PROGRESS_STAGES.map((s) => {
      if (s.number === 1) {
        return {
          complaint_id: complaint.id,
          cycle_number: 1,
          stage_number: 1,
          stage_key: s.key,
          status: 'COMPLETED',
          started_at: complaint.created_at,
          completed_at: complaint.created_at,
          remarks: 'Grievance registered',
        };
      }
      if (s.number === 2 && complaint.assigned_officer_id) {
        return {
          complaint_id: complaint.id,
          cycle_number: 1,
          stage_number: 2,
          stage_key: s.key,
          status: 'COMPLETED',
          responsible_officer_id: complaint.assigned_officer_id,
          responsible_name: complaint.assigned_officer?.user?.name || null,
          started_at: complaint.created_at,
          completed_at: complaint.created_at,
          remarks: 'Assigned to officer',
        };
      }
      return {
        complaint_id: complaint.id,
        cycle_number: 1,
        stage_number: s.number,
        stage_key: s.key,
        status: 'PENDING',
      };
    });

    await tx.complaintStageState.createMany({ data: stageRows, skipDuplicates: true });
    return cycle;
  }

  static async getWorkProgress(idOrToken: string, viewer: ServerSessionUser) {
    const key = String(idOrToken || '').trim();
    if (!key) {
      return { ok: false as const, status: 404, error: 'Complaint not found' };
    }
    const complaint = await prisma.complaint.findFirst({
      where: {
        OR: [
          { id: key },
          { complaint_id: key },
          { complaint_id: key.toUpperCase() },
        ],
      },
      include: {
        department: {
          select: {
            id: true,
            code: true,
            name: true,
            officer_name: true,
            officer_email: true,
            verified_at: true,
          },
        },
        zone: { select: { id: true, zone_code: true, name: true } },
        assigned_officer: {
          include: { user: { select: { id: true, name: true } } },
        },
        feedbacks: { orderBy: { created_at: 'desc' }, take: 1 },
        human_reviews: { orderBy: { created_at: 'desc' }, take: 1, select: { status: true, review_reason: true } },
      },
    });
    if (!complaint) {
      return { ok: false as const, status: 404, error: 'Complaint not found' };
    }

    const isCitizen = viewer.role === 'CITIZEN';
    if (isCitizen && complaint.citizen_id !== viewer.id) {
      return {
        ok: false as const,
        status: 403,
        error: 'Forbidden: You can only view progress for your own grievances.',
      };
    }

    if (
      (viewer.role === 'FIELD_OFFICER' || viewer.role === 'DEPARTMENT_SUPERVISOR') &&
      viewer.department_id &&
      complaint.department_id !== viewer.department_id &&
      complaint.assigned_officer?.user?.id !== viewer.id
    ) {
      return {
        ok: false as const,
        status: 403,
        error: 'Forbidden: This grievance belongs to another department.',
      };
    }

    let effectiveComplaintStatus = complaint.status;

    const autoAssignedOfficer = await prisma.$transaction(async (tx): Promise<{ id: string; userId: string; name: string } | null> => {
      let assignedResult: { id: string; userId: string; name: string } | null = null;
      const cycle = await this.ensureActiveCycle(tx, complaint.id);
      let resolvedOfficerId = complaint.assigned_officer_id;
      let resolvedOfficerName = complaint.assigned_officer?.user?.name || null;

      // Auto-assign Stage 2 automatically without asking when no officer is assigned yet.
      // Sensitive / identity-protected cases keep HUMAN_REVIEW_REQUIRED closure guard & prefer Supervisor/Senior.
      if (
        !resolvedOfficerId &&
        complaint.status !== 'CLOSED' &&
        complaint.status !== 'CANCELLED_WITH_REASON'
      ) {
        const deptOfficers = await tx.officer.findMany({
          where: { department_id: complaint.department_id, is_available: true },
          include: {
            user: { select: { id: true, name: true, role: true } },
            _count: {
              select: {
                complaints: { where: { status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON'] } } },
              },
            },
          },
          orderBy: { created_at: 'asc' },
        });
        const poolBase =
          deptOfficers.length > 0
            ? deptOfficers
            : await tx.officer.findMany({
                where: { is_available: true },
                include: {
                  user: { select: { id: true, name: true, role: true } },
                  _count: {
                    select: {
                      complaints: { where: { status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON'] } } },
                    },
                  },
                },
                orderBy: { created_at: 'asc' },
              });

        if (poolBase.length > 0) {
          const isSens = Boolean(complaint.sensitive_flag || complaint.identity_protection_flag);
          const preferred = isSens
            ? poolBase.filter((o) =>
                ['DEPARTMENT_SUPERVISOR', 'SENIOR_OFFICER'].includes(o.user.role)
              )
            : poolBase.filter((o) =>
                ['FIELD_OFFICER', 'DEPARTMENT_SUPERVISOR'].includes(o.user.role)
              );
          const pool = preferred.length > 0 ? preferred : poolBase;
          pool.sort((a, b) => a._count.complaints - b._count.complaints);
          const chosen = pool[0];

          const nextStatus =
            ['REGISTERED', 'TRIAGED'].includes(complaint.status) && !isSens
              ? 'ASSIGNED'
              : complaint.status;

          const claimed = await tx.complaint.updateMany({
            where: { id: complaint.id, assigned_officer_id: null },
            data: {
              assigned_officer_id: chosen.id,
              needs_officer: false,
              status: nextStatus,
              updated_at: new Date(),
            },
          });

          if (claimed.count > 0) {
            resolvedOfficerId = chosen.id;
            resolvedOfficerName = chosen.user.name;
            effectiveComplaintStatus = nextStatus;
            assignedResult = {
              id: chosen.id,
              userId: chosen.user.id,
              name: chosen.user.name,
            };

            const assigner = await tx.user.findFirst({
              where: { role: { in: ['ADMIN', 'DEPARTMENT_SUPERVISOR', 'SENIOR_OFFICER'] } },
              select: { id: true },
            });
            await tx.complaintAssignment.create({
              data: {
                complaint_id: complaint.id,
                assigned_to_user_id: chosen.user.id,
                assigned_by_user_id: assigner?.id || chosen.user.id,
                role: chosen.designation,
                notes: isSens
                  ? `Automatic Stage 2 assignment (${chosen.user.name}); Human Review closure guard preserved.`
                  : `Automatic Stage 2 assignment (${chosen.user.name}) via Administration Portal.`,
              },
            });
            await tx.complaintEvent.create({
              data: {
                complaint_id: complaint.id,
                event_type: 'ASSIGNED',
                actor_role: 'SYSTEM',
                description: `Auto-assigned to ${chosen.user.name} at Stage 2 (${complaint.department?.code || 'DEPT'}).`,
              },
            });
            await tx.auditLog.create({
              data: {
                user_id: assigner?.id || null,
                actor_type: 'SYSTEM',
                action: 'AUTO_ASSIGN_STAGE2',
                entity_type: 'Complaint',
                entity_id: complaint.id,
                complaint_id: complaint.id,
                old_values: JSON.stringify({ assigned_officer_id: null, status: complaint.status }),
                new_values: JSON.stringify({
                  assigned_officer_id: chosen.id,
                  assigned_officer_name: chosen.user.name,
                  status: nextStatus,
                }),
              },
            });
          }
        }
      }

      if (resolvedOfficerId) {
        const stage2 = await tx.complaintStageState.findUnique({
          where: {
            complaint_id_cycle_number_stage_number: {
              complaint_id: complaint.id,
              cycle_number: cycle.cycle_number,
              stage_number: 2,
            },
          },
          select: { id: true, status: true },
        });
        if (stage2 && stage2.status === 'PENDING') {
          await this.syncStageDirect(tx, {
            complaintId: complaint.id,
            stageNumber: 2,
            toStatus: 'COMPLETED',
            actorName: 'JanSahayak AI',
            actorRole: 'SYSTEM',
            responsibleOfficerId: resolvedOfficerId,
            responsibleName: resolvedOfficerName,
            remark: assignedResult
              ? `Auto-assigned to ${resolvedOfficerName} via Administration Portal`
              : 'Synced from existing officer assignment',
            reason: assignedResult ? 'Automatic Stage 2 Assignment' : 'Assignment Reconciliation',
          });
        }
      }
      return assignedResult;
    });

    const [cycles, allStages, allHistory] = await Promise.all([
      prisma.complaintWorkCycle.findMany({
        where: { complaint_id: complaint.id },
        orderBy: { cycle_number: 'desc' },
      }),
      prisma.complaintStageState.findMany({
        where: { complaint_id: complaint.id },
        orderBy: [{ cycle_number: 'desc' }, { stage_number: 'asc' }],
      }),
      prisma.complaintStageHistory.findMany({
        where: {
          complaint_id: complaint.id,
          ...(isCitizen ? { is_internal: false } : {}),
        },
        orderBy: { created_at: 'desc' },
      }),
    ]);

    const siteInspectionRequired = isSiteInspectionRequired(complaint.priority, complaint.urgency);
    const filterStagesForPriority = <T extends { stage_number: number }>(rows: T[]) =>
      siteInspectionRequired ? rows : rows.filter((s) => s.stage_number !== 3);

    const activeCycle = cycles.find((c) => c.is_active) || cycles[0];
    const activeCycleNum = activeCycle?.cycle_number || 1;
    const activeStages = filterStagesForPriority(
      allStages.filter((s) => s.cycle_number === activeCycleNum)
    );

    const applicableStages = activeStages.filter((s) => s.status !== 'NOT_REQUIRED');
    const completedCount = applicableStages.filter((s) => s.status === 'COMPLETED').length;
    const totalApplicable = applicableStages.length || (siteInspectionRequired ? 8 : 7);
    const currentStageRow =
      activeStages.find((s) => s.status !== 'COMPLETED' && s.status !== 'NOT_REQUIRED') ||
      activeStages[activeStages.length - 1];

    const formatStage = (s: (typeof activeStages)[number]) => {
      const def = WORK_PROGRESS_STAGES.find((d) => d.number === s.stage_number);
      const stageHist = allHistory
        .filter((h) => h.cycle_number === s.cycle_number && h.stage_number === s.stage_number)
        .map((h) => ({
          id: h.id,
          from_status: h.from_status,
          to_status: h.to_status,
          actor_name: isCitizen ? h.actor_role || 'Municipal Staff' : h.actor_name,
          actor_role: h.actor_role,
          remark: isCitizen ? null : h.remark,
          reason: h.reason,
          created_at: h.created_at.toISOString(),
        }));

      return {
        id: s.id,
        stage_number: s.stage_number,
        stage_key: s.stage_key,
        name: def?.label || s.stage_key,
        cycle_number: s.cycle_number,
        status: s.status,
        responsible_name: isCitizen ? null : s.responsible_name,
        started_at: s.started_at ? s.started_at.toISOString() : null,
        completed_at: s.completed_at ? s.completed_at.toISOString() : null,
        remarks: isCitizen ? null : s.remarks,
        approval_amount: isCitizen ? null : s.approval_amount,
        approval_reference: isCitizen ? null : s.approval_reference,
        approver_name: isCitizen ? null : s.approver_name,
        approval_decision: s.approval_decision,
        not_required_reason: s.not_required_reason,
        is_historical_untracked: s.is_historical_untracked,
        version: s.version,
        updated_at: s.updated_at.toISOString(),
        history: stageHist,
      };
    };

    const isCancelled = complaint.status === 'CANCELLED_WITH_REASON';
    const latestFeedback = complaint.feedbacks[0] || null;
    const latestReview = complaint.human_reviews[0] || null;
    const deptEmailConfigured = Boolean(complaint.department?.officer_email?.trim());
    const deptEmailVerified = Boolean(deptEmailConfigured && complaint.department?.verified_at);

    const stage2Row = activeStages.find((s) => s.stage_number === 2);
    const stage2Completed = stage2Row?.status === 'COMPLETED';
    const effectiveAssignedOfficerName = isCitizen
      ? null
      : autoAssignedOfficer?.name ||
        complaint.assigned_officer?.user?.name ||
        (stage2Completed
          ? stage2Row?.responsible_name ||
            complaint.department?.officer_name ||
            complaint.department?.officer_email ||
            null
          : null);

    let assignmentDiagnostic: {
      needs_officer: boolean;
      status: string;
      department_email_configured: boolean;
      department_email_verified: boolean;
      requires_email_verification: boolean;
      human_review_reason: string | null;
      blocking_reason: string;
    } | null = null;

    if (!isCitizen && !complaint.assigned_officer_id && !autoAssignedOfficer && !stage2Completed && !isCancelled) {
      let blockingReason =
        'No officer has been assigned yet. Assign an officer from the Case File or Master Grid (⋯ → Reassign officer).';
      if (complaint.status === 'HUMAN_REVIEW_REQUIRED') {
        if (complaint.sensitive_flag || complaint.identity_protection_flag) {
          blockingReason =
            'Awaiting mandatory Human Review (sensitive / identity-protected case). AI auto-assignment is blocked by safety guard — approve review or assign an officer manually.';
        } else {
          blockingReason = `Awaiting Human Review (${
            latestReview?.review_reason || 'policy rule requires review'
          }). AI auto-assignment waits while status is HUMAN REVIEW — approve review or assign an officer manually.`;
        }
      } else if (!deptEmailConfigured) {
        blockingReason =
          'No department officer email is configured in Email Delivery Logs. Configure an officer email, or assign an officer manually.';
      } else if (complaint.needs_officer) {
        blockingReason =
          'No active Field Officer or Department Supervisor account is available for auto-assignment in this department. Add an officer account or assign manually.';
      }

      assignmentDiagnostic = {
        needs_officer: Boolean(complaint.needs_officer),
        status: complaint.status,
        department_email_configured: deptEmailConfigured,
        department_email_verified: deptEmailVerified,
        requires_email_verification: !deptEmailConfigured,
        human_review_reason: latestReview?.review_reason || null,
        blocking_reason: blockingReason,
      };
    }

    return {
      ok: true as const,
      data: {
        complaint: {
          id: complaint.id,
          token: complaint.complaint_id,
          title: complaint.description?.slice(0, 100) || complaint.category,
          category: complaint.category,
          status: effectiveComplaintStatus,
          priority: complaint.priority,
          urgency: complaint.urgency,
          site_inspection_required: siteInspectionRequired,
          department: complaint.department
            ? {
                id: complaint.department.id,
                code: complaint.department.code,
                name: complaint.department.name,
              }
            : null,
          ward: complaint.zone,
          location: complaint.location,
          assigned_officer_name: effectiveAssignedOfficerName,
          assigned_officer_user_id: isCitizen
            ? null
            : autoAssignedOfficer?.userId || complaint.assigned_officer?.user?.id || null,
          assignment_diagnostic: assignmentDiagnostic,
          reopen_count: complaint.reopen_count,
          sla_deadline: complaint.sla_deadline.toISOString(),
          updated_at: complaint.updated_at.toISOString(),
          is_cancelled: isCancelled,
          feedback: latestFeedback
            ? {
                rating: latestFeedback.rating,
                comment: latestFeedback.comment,
                reopened: latestFeedback.reopened,
                created_at: latestFeedback.created_at.toISOString(),
              }
            : null,
        },
        summary: {
          completed_count: completedCount,
          total_applicable: totalApplicable,
          pending_count: Math.max(0, totalApplicable - completedCount),
          current_stage_number: currentStageRow?.stage_number || 1,
          current_stage_name:
            WORK_PROGRESS_STAGES.find((d) => d.number === currentStageRow?.stage_number)?.label ||
            'Registration',
          active_cycle_number: activeCycleNum,
        },
        stages: activeStages.map(formatStage),
        cycles: cycles.map((c) => ({
          cycle_number: c.cycle_number,
          is_active: c.is_active,
          started_at: c.started_at.toISOString(),
          closed_at: c.closed_at ? c.closed_at.toISOString() : null,
          reopen_reason: c.reopen_reason,
          stages: filterStagesForPriority(
            allStages.filter((s) => s.cycle_number === c.cycle_number)
          ).map(formatStage),
        })),
      },
    };
  }

  static async updateStage(params: {
    idOrToken: string;
    stageNumber: number;
    newStatus: StageStatus;
    expectedVersion?: number;
    remark?: string;
    reason?: string;
    approvalAmount?: number | null;
    approvalReference?: string;
    isInternal?: boolean;
    actor: ServerSessionUser;
  }) {
    if (isReadOnlyStaffRole(params.actor.role)) {
      return { ok: false as const, status: 403, error: 'Forbidden: Read-only role cannot update work progress.' };
    }

    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id: params.idOrToken }, { complaint_id: params.idOrToken }] },
      include: { assigned_officer: { include: { user: { select: { id: true, name: true } } } } },
    });
    if (!complaint) {
      return { ok: false as const, status: 404, error: 'Complaint not found' };
    }
    if (complaint.status === 'CANCELLED_WITH_REASON') {
      return {
        ok: false as const,
        status: 409,
        error: 'This grievance is cancelled/rejected; further stage updates are blocked.',
      };
    }

    const { stageNumber, newStatus, actor } = params;
    const siteInspectionRequired = isSiteInspectionRequired(complaint.priority, complaint.urgency);
    if (stageNumber === 3 && !siteInspectionRequired) {
      return {
        ok: false as const,
        status: 400,
        error: 'Site Inspection is not part of the workflow for LOW or MEDIUM priority complaints.',
      };
    }
    if (stageNumber < 3 || stageNumber > 8) {
      return {
        ok: false as const,
        status: 400,
        error: 'Stages 1 (Registration) and 2 (Assigned to Officer) are system-driven.',
      };
    }

    // Role & ownership authorization
    const isAdmin = actor.role === 'ADMIN';
    const isSenior = actor.role === 'SENIOR_OFFICER';
    const isSupervisor = actor.role === 'DEPARTMENT_SUPERVISOR';
    const isField = actor.role === 'FIELD_OFFICER';
    const isAssignedOfficer = complaint.assigned_officer?.user?.id === actor.id;
    const isSameDept = Boolean(actor.department_id && actor.department_id === complaint.department_id);

    if (actor.role === 'CITIZEN') {
      if (stageNumber !== 8 || complaint.citizen_id !== actor.id) {
        return { ok: false as const, status: 403, error: 'Forbidden: Citizens cannot update internal stages.' };
      }
    } else if (isField && !isAssignedOfficer && !isSameDept) {
      return {
        ok: false as const,
        status: 403,
        error: 'Forbidden: You can only update grievances assigned to you or your department.',
      };
    } else if (isSupervisor && !isSameDept) {
      return {
        ok: false as const,
        status: 403,
        error: 'Forbidden: Supervisors can only update grievances in their own department.',
      };
    }

    if (stageNumber === 4 && newStatus === 'COMPLETED' && !isSupervisor && !isSenior && !isAdmin) {
      return {
        ok: false as const,
        status: 403,
        error: 'Forbidden: Only Department Supervisor, Senior Officer, or Admin can accept an estimate.',
      };
    }
    if (stageNumber === 5 && (newStatus === 'COMPLETED' || newStatus === 'REJECTED') && !isSenior && !isAdmin && !isSupervisor) {
      return {
        ok: false as const,
        status: 403,
        error: 'Forbidden: Only authorized sanctioning officers can approve or reject Stage 5.',
      };
    }
    if (newStatus === 'NOT_REQUIRED' && !isSupervisor && !isSenior && !isAdmin) {
      return {
        ok: false as const,
        status: 403,
        error: 'Forbidden: Only Supervisor, Senior Officer, or Admin can mark a stage Not required.',
      };
    }
    if (newStatus === 'NOT_REQUIRED' && !(params.reason || '').trim()) {
      return { ok: false as const, status: 400, error: 'A reason is required when marking a stage Not required.' };
    }
    if ((newStatus === 'REJECTED' || newStatus === 'BLOCKED' || newStatus === 'RETURNED') && !(params.reason || params.remark || '').trim()) {
      return { ok: false as const, status: 400, error: 'A reason is required for Rejected, Blocked, or Returned updates.' };
    }
    if ((stageNumber === 3 || stageNumber === 7) && newStatus === 'COMPLETED' && !(params.remark || '').trim()) {
      return { ok: false as const, status: 400, error: 'Remarks are required to complete this stage.' };
    }

    try {
      const result = await prisma.$transaction(async (tx) => {
        const cycle = await this.ensureActiveCycle(tx, complaint.id);
        const stages = await tx.complaintStageState.findMany({
          where: { complaint_id: complaint.id, cycle_number: cycle.cycle_number },
          orderBy: { stage_number: 'asc' },
        });

        // Prerequisite check: all prior applicable stages 1..(stageNumber-1) must be COMPLETED or NOT_REQUIRED
        // (Skips Stage 3 Site Inspection when priority is LOW/MEDIUM.)
        const blockingPrior = stages.find(
          (s) =>
            s.stage_number < stageNumber &&
            (siteInspectionRequired || s.stage_number !== 3) &&
            s.status !== 'COMPLETED' &&
            s.status !== 'NOT_REQUIRED'
        );
        if (blockingPrior) {
          throw {
            status: 400,
            message: `Stage ${stageNumber} cannot be updated until Stage ${blockingPrior.stage_number} is completed.`,
          };
        }

        const target = stages.find((s) => s.stage_number === stageNumber);
        if (!target) {
          throw { status: 404, message: 'Stage state not found.' };
        }
        if (params.expectedVersion !== undefined && target.version !== params.expectedVersion) {
          throw {
            status: 409,
            message: 'Stale update: another user modified this stage. Please refresh and try again.',
          };
        }

        if (stageNumber === 7 && newStatus === 'COMPLETED') {
          const evCheck = await checkResolutionEvidenceRequirement(tx, complaint.id, {
            note: params.remark || target.remarks || null,
          });
          if (!evCheck.ok) {
            throw { status: evCheck.status, message: evCheck.error };
          }
        }

        const now = new Date();
        const isTerminalSuccess = newStatus === 'COMPLETED';
        const actorById = await tx.user.findUnique({
          where: { id: actor.id },
          select: { id: true },
        });
        const actorByEmail =
          !actorById && actor.email
            ? await tx.user.findFirst({
                where: { email: actor.email.toLowerCase() },
                select: { id: true },
              })
            : null;
        const safeActorId = actorById?.id || actorByEmail?.id || null;

        const updatedStage = await tx.complaintStageState.update({
          where: { id: target.id },
          data: {
            status: newStatus,
            responsible_officer_id:
              target.responsible_officer_id || complaint.assigned_officer_id || null,
            responsible_name:
              target.responsible_name ||
              complaint.assigned_officer?.user?.name ||
              actor.name,
            started_at: target.started_at || now,
            completed_at: isTerminalSuccess ? now : newStatus === 'PENDING' ? null : target.completed_at,
            remarks: params.remark !== undefined ? params.remark.trim() : target.remarks,
            approval_amount:
              params.approvalAmount !== undefined ? params.approvalAmount : target.approval_amount,
            approval_reference:
              params.approvalReference !== undefined
                ? params.approvalReference.trim()
                : target.approval_reference,
            approver_id:
              stageNumber === 4 || stageNumber === 5 ? safeActorId : target.approver_id,
            approver_name:
              stageNumber === 4 || stageNumber === 5 ? actor.name : target.approver_name,
            approval_decision:
              stageNumber === 4 || stageNumber === 5 ? newStatus : target.approval_decision,
            not_required_reason:
              newStatus === 'NOT_REQUIRED' ? (params.reason || '').trim() : target.not_required_reason,
            is_historical_untracked: false,
            version: { increment: 1 },
            updated_by_id: safeActorId,
          },
        });

        await tx.complaintStageHistory.create({
          data: {
            complaint_id: complaint.id,
            cycle_number: cycle.cycle_number,
            stage_number: stageNumber,
            from_status: target.status,
            to_status: newStatus,
            actor_id: safeActorId,
            actor_name: actor.name,
            actor_role: actor.role,
            remark: (params.remark || '').trim() || null,
            reason: (params.reason || '').trim() || null,
            is_internal: Boolean(params.isInternal),
          },
        });

        const nextComplaintStatus = statusToComplaintState(
          stageNumber,
          newStatus,
          complaint.status
        );
        if (nextComplaintStatus && nextComplaintStatus !== complaint.status) {
          await tx.complaint.update({
            where: { id: complaint.id },
            data: { status: nextComplaintStatus },
          });
          await tx.complaintStatusHistory.create({
            data: {
              complaint_id: complaint.id,
              from_status: complaint.status,
              to_status: nextComplaintStatus,
              changed_by_id: safeActorId,
              remarks:
                (params.remark || params.reason || '').trim() ||
                `Work Progress Stage ${stageNumber} -> ${newStatus}`,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            user_id: safeActorId,
            actor_type: 'HUMAN',
            complaint_id: complaint.id,
            action: 'UPDATE_WORK_PROGRESS_STAGE',
            entity_type: 'ComplaintStageState',
            entity_id: updatedStage.id,
            old_values: JSON.stringify({ stage: stageNumber, status: target.status }),
            new_values: JSON.stringify({
              stage: stageNumber,
              status: newStatus,
              remark: params.remark || null,
              reason: params.reason || null,
            }),
          },
        });

        return { updatedStage, cycleNumber: cycle.cycle_number };
      });

      // Automatically notify citizen for feedback when workflow enters its final stage
      // (Stage 7 Work Completed -> COMPLETED moves to Stage 8 Feedback awaited, or Stage 8 -> IN_PROGRESS)
      let feedbackEmailTriggered = false;
      const enteredFinalFeedbackStage =
        (stageNumber === 7 && newStatus === 'COMPLETED') ||
        (stageNumber === 8 && newStatus === 'IN_PROGRESS');

      if (enteredFinalFeedbackStage) {
        feedbackEmailTriggered = true;
        const dispatchFeedback = async () => {
          await prisma.notification
            .create({
              data: {
                user_id: complaint.citizen_id,
                complaint_id: complaint.id,
                channel: 'IN_APP',
                title: `Feedback Requested for #${complaint.complaint_id}`,
                message: 'Work on your grievance is complete. Please open your complaint to rate the resolution (1–5 ★) or reopen if needed.',
                is_read: false,
              },
            })
            .catch(() => {});
          await EmailService.notifyCitizenFeedbackRequest(complaint.id, result.cycleNumber).catch(() => {});
        };
        if (shouldDeferSideEffects()) {
          runInBackground('stage8-feedback-email', dispatchFeedback);
        } else {
          await dispatchFeedback();
        }
      } else if (stageNumber === 8 && newStatus === 'COMPLETED') {
        const dispatchClosed = () =>
          EmailService.notifyCitizenStatusChange({
            complaintId: complaint.id,
            fromStatus: complaint.status,
            toStatus: 'CLOSED',
          }).catch(() => {});
        if (shouldDeferSideEffects()) {
          runInBackground('stage8-closed-email', dispatchClosed);
        } else {
          await dispatchClosed();
        }
      }

      return { ok: true as const, stage: result.updatedStage, feedbackEmailTriggered };
    } catch (err: any) {
      if (err && typeof err.status === 'number') {
        return { ok: false as const, status: err.status, error: err.message };
      }
      throw err;
    }
  }

  static async syncStageDirect(
    tx: TxClient,
    params: {
      complaintId: string;
      stageNumber: number;
      toStatus: StageStatus;
      actorId?: string | null;
      actorName?: string | null;
      actorRole?: string | null;
      responsibleOfficerId?: string | null;
      responsibleName?: string | null;
      remark?: string | null;
      reason?: string | null;
      approvalAmount?: number | null;
      approvalReference?: string | null;
      approverId?: string | null;
      approverName?: string | null;
      approvalDecision?: string | null;
    }
  ) {
    const cycle = await this.ensureActiveCycle(tx, params.complaintId);
    const existing = await tx.complaintStageState.findUnique({
      where: {
        complaint_id_cycle_number_stage_number: {
          complaint_id: params.complaintId,
          cycle_number: cycle.cycle_number,
          stage_number: params.stageNumber,
        },
      },
    });
    if (!existing) return;

    const now = new Date();
    await tx.complaintStageState.update({
      where: { id: existing.id },
      data: {
        status: params.toStatus,
        responsible_officer_id:
          params.responsibleOfficerId !== undefined
            ? params.responsibleOfficerId
            : existing.responsible_officer_id,
        responsible_name:
          params.responsibleName !== undefined
            ? params.responsibleName
            : existing.responsible_name,
        started_at: existing.started_at || now,
        completed_at:
          params.toStatus === 'COMPLETED'
            ? now
            : params.toStatus === 'PENDING'
            ? null
            : existing.completed_at,
        remarks: params.remark !== undefined ? params.remark : existing.remarks,
        approval_amount:
          params.approvalAmount !== undefined ? params.approvalAmount : existing.approval_amount,
        approval_reference:
          params.approvalReference !== undefined
            ? params.approvalReference
            : existing.approval_reference,
        approver_id:
          params.approverId !== undefined ? params.approverId : existing.approver_id,
        approver_name:
          params.approverName !== undefined ? params.approverName : existing.approver_name,
        approval_decision:
          params.approvalDecision !== undefined
            ? params.approvalDecision
            : existing.approval_decision,
        is_historical_untracked: false,
        version: { increment: 1 },
        updated_by_id: params.actorId || existing.updated_by_id,
      },
    });

    await tx.complaintStageHistory.create({
      data: {
        complaint_id: params.complaintId,
        cycle_number: cycle.cycle_number,
        stage_number: params.stageNumber,
        from_status: existing.status,
        to_status: params.toStatus,
        actor_id: params.actorId || null,
        actor_name: params.actorName || null,
        actor_role: params.actorRole || 'SYSTEM',
        remark: params.remark || null,
        reason: params.reason || null,
        is_internal: false,
      },
    });
  }

  static async startNewCycleOnReopen(
    tx: TxClient,
    params: {
      complaintId: string;
      actorId?: string | null;
      actorName?: string | null;
      actorRole?: string | null;
      reason: string;
    }
  ) {
    const active = await this.ensureActiveCycle(tx, params.complaintId);
    const complaint = await tx.complaint.findUnique({
      where: { id: params.complaintId },
      include: { assigned_officer: { include: { user: { select: { name: true } } } } },
    });
    if (!complaint) return;

    await tx.complaintWorkCycle.update({
      where: { id: active.id },
      data: { is_active: false, closed_at: new Date() },
    });

    const nextNum = active.cycle_number + 1;
    await tx.complaintWorkCycle.create({
      data: {
        complaint_id: complaint.id,
        cycle_number: nextNum,
        is_active: true,
        reopen_reason: params.reason,
        reopened_by: params.actorId || null,
      },
    });

    const rows = WORK_PROGRESS_STAGES.map((s) => {
      if (s.number === 1) {
        return {
          complaint_id: complaint.id,
          cycle_number: nextNum,
          stage_number: 1,
          stage_key: s.key,
          status: 'COMPLETED',
          started_at: complaint.created_at,
          completed_at: complaint.created_at,
          remarks: 'Carried forward from initial registration',
        };
      }
      if (s.number === 2 && complaint.assigned_officer_id) {
        return {
          complaint_id: complaint.id,
          cycle_number: nextNum,
          stage_number: 2,
          stage_key: s.key,
          status: 'COMPLETED',
          responsible_officer_id: complaint.assigned_officer_id,
          responsible_name: complaint.assigned_officer?.user?.name || null,
          started_at: new Date(),
          completed_at: new Date(),
          remarks: 'Officer assignment carried forward on reopen',
        };
      }
      return {
        complaint_id: complaint.id,
        cycle_number: nextNum,
        stage_number: s.number,
        stage_key: s.key,
        status: 'PENDING',
      };
    });

    await tx.complaintStageState.createMany({ data: rows });
    await tx.complaintStageHistory.create({
      data: {
        complaint_id: complaint.id,
        cycle_number: nextNum,
        stage_number: 3,
        from_status: null,
        to_status: 'PENDING',
        actor_id: params.actorId || null,
        actor_name: params.actorName || null,
        actor_role: params.actorRole || 'CITIZEN',
        reason: params.reason,
        remark: `Cycle ${nextNum} started on reopen`,
      },
    });
  }
}
