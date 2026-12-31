import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { hasPermission } from '@/lib/permissions';
import { AgentToolExecutor } from '@/lib/services/agent-tool-executor';
import { EmailService } from '@/lib/services/email-service';
import { WorkProgressService } from '@/lib/services/work-progress-service';
import { publishRealtimeEvent } from '@/lib/realtime-bus';

const SAFE_DEPARTMENT_SELECT = {
  id: true,
  code: true,
  name: true,
} as const;

const SAFE_OFFICER_SELECT = {
  id: true,
  user_id: true,
  department_id: true,
  designation: true,
  employee_id: true,
  badge_no: true,
  is_available: true,
  user: {
    select: {
      id: true,
      name: true,
      role: true,
    },
  },
  department: {
    select: SAFE_DEPARTMENT_SELECT,
  },
} as const;

const SAFE_COMPLAINT_SELECT = {
  id: true,
  complaint_id: true,
  citizen_id: true,
  category: true,
  subcategory: true,
  description: true,
  location: true,
  urgency: true,
  priority: true,
  status: true,
  department_id: true,
  master_department_id: true,
  master_department_name: true,
  ai_extracted_json: true,
  zone_id: true,
  assigned_officer_id: true,
  sensitive_flag: true,
  identity_protection_flag: true,
  needs_officer: true,
  reopen_count: true,
  sla_deadline: true,
  created_at: true,
  updated_at: true,
  department: {
    select: SAFE_DEPARTMENT_SELECT,
  },
  assigned_officer: {
    select: SAFE_OFFICER_SELECT,
  },
} as const;

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const sessionUser = getAuthenticatedUser(req);
    if (!sessionUser || !hasPermission(sessionUser.role, 'COMPLAINT_ASSIGN')) {
      return NextResponse.json(
        { error: 'Unauthorized: Only Supervisors, Grievance Desk, Senior Officers, or Admin can assign officers.' },
        { status: sessionUser ? 403 : 401 }
      );
    }

    const { id } = params;
    const body = await req.json();
    const { officer_id, notes } = body;

    if (!officer_id) {
      return NextResponse.json({ error: 'officer_id is required' }, { status: 400 });
    }

    // Parallel pre-reads (1 RTT instead of 3 serial RTTs) with explicit safe selects only
    const [complaint, officer] = await Promise.all([
      prisma.complaint.findFirst({
        where: { OR: [{ id }, { complaint_id: id }] },
        select: SAFE_COMPLAINT_SELECT,
      }),
      prisma.officer.findUnique({
        where: { id: String(officer_id) },
        select: SAFE_OFFICER_SELECT,
      }),
    ]);

    if (!complaint) {
      return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });
    }

    if (!officer) {
      return NextResponse.json({ error: 'Officer record not found' }, { status: 404 });
    }

    const targetStatusFor = (s: string) =>
      ['DRAFT', 'REGISTERED', 'TRIAGED'].includes(s) ? 'ASSIGNED' : s;

    const initialNewStatus = targetStatusFor(complaint.status);
    // Fast-path idempotent repeat: already assigned to exact same officer, department & status
    if (
      complaint.assigned_officer_id === officer.id &&
      complaint.department_id === officer.department_id &&
      complaint.status === initialNewStatus
    ) {
      const { ai_extracted_json: _omitAiFast, ...safeFastComplaint } = complaint;
      return NextResponse.json({
        success: true,
        unchanged: true,
        message: `Assigned to ${officer.user.name}`,
        complaint: safeFastComplaint,
      });
    }

    // Pre-read assignment count outside interactive tx to keep tx minimal (<= 4 RTTs total)
    const priorAssignCount = await prisma.complaintAssignment.count({
      where: { complaint_id: complaint.id },
    });
    const assignerId = sessionUser.id;
    let currentSnapshot: {
      status: string;
      department_id: string;
      assigned_officer_id: string | null;
      master_department_id: string | null;
      master_department_name: string | null;
      ai_extracted_json: string | null;
      updated_at: Date;
    } = {
      status: complaint.status,
      department_id: complaint.department_id,
      assigned_officer_id: complaint.assigned_officer_id,
      master_department_id: complaint.master_department_id,
      master_department_name: complaint.master_department_name,
      ai_extracted_json: complaint.ai_extracted_json,
      updated_at: complaint.updated_at,
    };

    type TxOutcome =
      | { kind: 'NOT_FOUND' }
      | { kind: 'UNCHANGED'; updated_at: Date; status: string; department_id: string; assigned_officer_id: string | null }
      | { kind: 'RETRY'; next: typeof currentSnapshot }
      | {
          kind: 'ASSIGNED';
          preChangeUpdatedAt: Date;
          nextUpdatedAt: Date;
          fromStatus: string;
          toStatus: string;
          fromDepartmentId: string;
          isFirstAssignment: boolean;
        };

    let finalOutcome: TxOutcome | null = null;

    // Max 2 lean atomic transaction attempts (retry only if another concurrent write mutated to a different state)
    for (let attempt = 0; attempt < 2; attempt++) {
      const outcome = await prisma.$transaction(async (tx): Promise<TxOutcome> => {
        const preChangeUpdatedAt = currentSnapshot.updated_at;
        const effectivePrevStatus = currentSnapshot.status;
        const effectivePrevDeptId = currentSnapshot.department_id;
        const effectiveNewStatus = targetStatusFor(effectivePrevStatus);

        if (
          currentSnapshot.assigned_officer_id === officer.id &&
          effectivePrevDeptId === officer.department_id &&
          effectivePrevStatus === effectiveNewStatus
        ) {
          return {
            kind: 'UNCHANGED',
            updated_at: preChangeUpdatedAt,
            status: effectivePrevStatus,
            department_id: effectivePrevDeptId,
            assigned_officer_id: currentSnapshot.assigned_officer_id,
          };
        }

        const nextUpdatedAt = new Date(Math.max(Date.now(), preChangeUpdatedAt.getTime() + 1));

        // Keep master_department_id/name & ai_extracted_json.original_department_id aligned when department changes (mirrors PUT /api/grievances)
        const isMasterDeptCode = /^D\d{3}$/i.test(officer.department.code);
        const deptMetaSync: {
          master_department_id?: string | null;
          master_department_name?: string | null;
          ai_extracted_json?: string | null;
        } = {};
        if (effectivePrevDeptId !== officer.department_id) {
          deptMetaSync.master_department_id = isMasterDeptCode ? officer.department.code : null;
          deptMetaSync.master_department_name = isMasterDeptCode ? officer.department.name : null;
          if (currentSnapshot.ai_extracted_json) {
            try {
              const parsed = JSON.parse(currentSnapshot.ai_extracted_json);
              if (parsed && typeof parsed === 'object') {
                parsed.original_department_id = isMasterDeptCode ? officer.department.code : null;
                deptMetaSync.ai_extracted_json = JSON.stringify(parsed);
              }
            } catch {}
          }
        }

        // Atomic conditional write keeping complaint.department_id consistent with officer.department_id
        const guard = await tx.complaint.updateMany({
          where: {
            id: complaint.id,
            updated_at: preChangeUpdatedAt,
          },
          data: {
            assigned_officer_id: officer.id,
            department_id: officer.department_id,
            ...deptMetaSync,
            needs_officer: false,
            status: effectiveNewStatus,
            updated_at: nextUpdatedAt,
          },
        });

        if (guard.count === 0) {
          // Lost optimistic race: read minimal scalar columns only (no heavy joins inside tx)
          const latest = await tx.complaint.findUnique({
            where: { id: complaint.id },
            select: {
              status: true,
              department_id: true,
              assigned_officer_id: true,
              master_department_id: true,
              master_department_name: true,
              ai_extracted_json: true,
              updated_at: true,
            },
          });
          if (!latest) return { kind: 'NOT_FOUND' };
          const latestTargetStatus = targetStatusFor(latest.status);
          if (
            latest.assigned_officer_id === officer.id &&
            latest.department_id === officer.department_id &&
            latest.status === latestTargetStatus
          ) {
            return {
              kind: 'UNCHANGED',
              updated_at: latest.updated_at,
              status: latest.status,
              department_id: latest.department_id,
              assigned_officer_id: latest.assigned_officer_id,
            };
          }
          return { kind: 'RETRY', next: latest };
        }

        await tx.complaintAssignment.create({
          data: {
            complaint_id: complaint.id,
            assigned_to_user_id: officer.user_id,
            assigned_by_user_id: assignerId,
            role: officer.designation,
            notes: notes || 'Assigned for field action',
          },
        });

        if (effectiveNewStatus !== effectivePrevStatus) {
          await tx.complaintStatusHistory.create({
            data: {
              complaint_id: complaint.id,
              from_status: effectivePrevStatus,
              to_status: effectiveNewStatus,
              changed_by_id: assignerId,
              remarks: `Assigned to ${officer.designation} (${officer.user.name}). ${notes || ''}`,
            },
          });
        }

        await WorkProgressService.syncStageDirect(tx, {
          complaintId: complaint.id,
          stageNumber: 2,
          toStatus: 'COMPLETED',
          actorId: assignerId,
          actorName: sessionUser.name,
          actorRole: sessionUser.role,
          responsibleOfficerId: officer.id,
          responsibleName: officer.user.name,
          remark: `Department: ${officer.department.name} (${officer.department.code}) | Method: Admin Manual${notes ? ` | ${notes}` : ''}`,
          reason: 'Admin Manual',
        });

        await tx.complaintEvent.create({
          data: {
            complaint_id: complaint.id,
            event_type: 'OFFICER_ASSIGNED',
            actor_id: assignerId,
            description: `Assigned to ${officer.user.name} (${officer.designation}). Badge: ${officer.badge_no}${
              effectivePrevDeptId !== officer.department_id
                ? ` [Department aligned to ${officer.department.code}]`
                : ''
            }`,
          },
        });

        // Batched single round-trip insert for both IN_APP notifications (instead of 2 serial creates)
        await tx.notification.createMany({
          data: [
            {
              user_id: officer.user_id,
              complaint_id: complaint.id,
              channel: 'IN_APP',
              title: `New Case Assigned: #${complaint.complaint_id}`,
              message: `You have been allocated grievance for "${complaint.category}" at ${complaint.location}.`,
              is_read: false,
            },
            {
              user_id: complaint.citizen_id,
              complaint_id: complaint.id,
              channel: 'IN_APP',
              title: `Officer Assigned to #${complaint.complaint_id}`,
              message: `Field Officer ${officer.user.name} (${officer.designation}) has been assigned to your grievance.`,
              is_read: false,
            },
          ],
        });

        return {
          kind: 'ASSIGNED',
          preChangeUpdatedAt,
          nextUpdatedAt,
          fromStatus: effectivePrevStatus,
          toStatus: effectiveNewStatus,
          fromDepartmentId: effectivePrevDeptId,
          isFirstAssignment: priorAssignCount === 0,
        };
      });

      if (outcome.kind === 'RETRY') {
        currentSnapshot = outcome.next;
        continue;
      }
      finalOutcome = outcome;
      break;
    }

    if (!finalOutcome) {
      return NextResponse.json(
        { error: 'Concurrent assignment conflict. Please retry.' },
        { status: 409 }
      );
    }

    if (finalOutcome.kind === 'NOT_FOUND') {
      return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });
    }

    const { ai_extracted_json: _omitAiExtracted, ...safeComplaintBase } = complaint;

    if (finalOutcome.kind === 'UNCHANGED') {
      const safeCurrent = {
        ...safeComplaintBase,
        status: finalOutcome.status,
        department_id: finalOutcome.department_id,
        assigned_officer_id: finalOutcome.assigned_officer_id,
        updated_at: finalOutcome.updated_at,
        ...(finalOutcome.assigned_officer_id === officer.id
          ? {
              assigned_officer: officer,
              department: officer.department,
            }
          : {}),
      };
      return NextResponse.json({
        success: true,
        unchanged: true,
        message: `Assigned to ${officer.user.name}`,
        complaint: safeCurrent,
      });
    }

    const isMasterDeptCodeResp = /^D\d{3}$/i.test(officer.department.code);
    const deptChangedResp = finalOutcome.fromDepartmentId !== officer.department_id;
    const updated = {
      ...safeComplaintBase,
      assigned_officer_id: officer.id,
      department_id: officer.department_id,
      ...(deptChangedResp
        ? {
            master_department_id: isMasterDeptCodeResp ? officer.department.code : null,
            master_department_name: isMasterDeptCodeResp ? officer.department.name : null,
          }
        : {}),
      department: officer.department,
      assigned_officer: officer,
      status: finalOutcome.toStatus,
      updated_at: finalOutcome.nextUpdatedAt,
    };

    const departmentChanged = finalOutcome.fromDepartmentId !== officer.department_id;
    const assignTransitionKey = `${officer.department_id}:${officer.id}:${finalOutcome.preChangeUpdatedAt.getTime()}`;

    await Promise.allSettled([
      AgentToolExecutor.toolDispatchWebhook({
        complaintId: complaint.id,
        eventType: 'MANUAL_ASSIGNED',
        webhookTarget: 'mock',
        idempotencyKey: `WH:${complaint.id}:MANUAL_ASSIGNED:${officer.id}:${finalOutcome.preChangeUpdatedAt.getTime()}:mock`,
        customPayload: {
          assigned_officer_id: officer.id,
          department_id: officer.department_id,
          assigned_by: sessionUser.id,
        },
      }).catch((e) => console.warn('[POST assign] webhook notice:', e)),
      EmailService.notifyAssignment({
        complaintId: complaint.id,
        departmentId: officer.department_id,
        officerId: officer.id,
        assignmentId: assignTransitionKey,
        mode: 'ASSIGN_OFFICER',
      }).catch(() => {}),
      EmailService.notifyCitizenStatusChange({
        complaintId: complaint.id,
        fromStatus: finalOutcome.fromStatus,
        toStatus: finalOutcome.toStatus,
        historyId: assignTransitionKey,
        departmentChanged,
        firstAssignment: finalOutcome.isFirstAssignment,
        targetDepartmentId: officer.department_id,
        targetDepartmentName: officer.department.name,
      }).catch(() => {}),
    ]);

    publishRealtimeEvent({
      type: departmentChanged ? 'DEPT_ASSIGNED' : 'OFFICER_ASSIGNED',
      complaintId: complaint.id,
      complaintToken: complaint.complaint_id,
      departmentCode: officer.department.code,
      targetDepartmentId: officer.department_id,
      targetUserId: complaint.citizen_id,
      citizenId: complaint.citizen_id,
      summary: `Assigned ${complaint.complaint_id} to ${officer.user.name} (${officer.department.code})`,
    });

    return NextResponse.json({
      success: true,
      message: `Assigned to ${officer.user.name}`,
      complaint: updated,
    });
  } catch (error: any) {
    console.error('Assignment error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
