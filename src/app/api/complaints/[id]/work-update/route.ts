import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';
import {
  isStaffRole,
  requireAuth,
  requireMutableStaff,
} from '@/lib/server-auth';
import { mapEventToWorkUpdate } from '@/lib/work-update-mapper';
import { EmailService } from '@/lib/services/email-service';

export const dynamic = 'force-dynamic';

const ALLOWED_UPDATE_ROLES = [
  'ADMIN',
  'SENIOR_OFFICER',
  'DEPARTMENT_SUPERVISOR',
  'FIELD_OFFICER',
  'GRIEVANCE_DESK_OPERATOR',
];

const VALID_CLEARANCE_STATUSES = ['IN_REVIEW', 'CLEARED', 'PENDING_INFO'] as const;
type ClearanceStatus = (typeof VALID_CLEARANCE_STATUSES)[number];

function parseDateInputToIso(raw: string): Date | null {
  const s = (raw || '').trim();
  if (!s) return null;
  // Accept YYYY-MM-DD (set to end of day UTC so date comparisons stay intuitive in IST/UTC)
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T18:29:59.000Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function sameCalendarDay(a: Date | null | undefined, b: Date | null | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);
}

function fmtShortDate(iso: string | null | undefined): string {
  if (!iso) return 'Not set';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not set';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id: params.id }, { complaint_id: params.id }] },
      select: {
        id: true,
        complaint_id: true,
        citizen_id: true,
        department_id: true,
        assigned_officer_id: true,
        assigned_officer: { select: { user_id: true } },
        sensitive_flag: true,
        identity_protection_flag: true,
      },
    });

    if (!complaint) {
      return NextResponse.json({ error: 'Complaint not found.' }, { status: 404 });
    }

    const user = auth.user;
    if (!isStaffRole(user.role)) {
      if (complaint.citizen_id !== user.id) {
        return NextResponse.json({ error: 'Forbidden: cannot view another citizen complaint updates.' }, { status: 403 });
      }
    } else {
      if (
        (user.role === 'FIELD_OFFICER' || user.role === 'DEPARTMENT_SUPERVISOR') &&
        user.department_id &&
        complaint.department_id !== user.department_id
      ) {
        return NextResponse.json({ error: 'Forbidden: complaint belongs to another department.' }, { status: 403 });
      }
      if (
        SecurityGuard.isSensitiveComplaintRecord(complaint) &&
        !SecurityGuard.isAuthorizedSensitiveViewer(user, complaint)
      ) {
        return NextResponse.json({ error: 'Forbidden: restricted sensitive case.' }, { status: 403 });
      }
    }

    const events = await prisma.complaintEvent.findMany({
      where: {
        complaint_id: complaint.id,
        event_type: 'WORK_UPDATE_EXT01',
      },
      include: {
        complaint: {
          select: {
            id: true,
            complaint_id: true,
            category: true,
            description: true,
            created_at: true,
            policy_version: true,
          },
        },
      },
      orderBy: { created_at: 'desc' },
      take: 30,
    });

    return NextResponse.json({
      ok: true,
      updates: events.map(mapEventToWorkUpdate),
    });
  } catch (error: any) {
    console.error('[GET work-update]', error);
    return NextResponse.json({ error: error?.message || 'Failed to load work updates.' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = requireMutableStaff(req);
    if ('response' in auth) return auth.response;

    const user = auth.user;
    if (!ALLOWED_UPDATE_ROLES.includes(user.role)) {
      return NextResponse.json(
        { error: `Forbidden: Role '${user.role}' cannot submit officer work updates.` },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawDate = typeof body.new_sla_deadline === 'string' ? body.new_sla_deadline.trim() : '';
    const rawDeptId = typeof body.new_department_id === 'string' ? body.new_department_id.trim() : '';
    const report = typeof body.officer_review_report === 'string' ? body.officer_review_report.trim() : '';
    const rawClearance = String(body.clearance_status || 'IN_REVIEW').trim().toUpperCase();

    if (report.length < 5) {
      return NextResponse.json(
        { error: 'Officer review report for clearance is required (minimum 5 characters).' },
        { status: 400 }
      );
    }
    if (report.length > 2000) {
      return NextResponse.json(
        { error: 'Officer review report must be 2000 characters or fewer.' },
        { status: 400 }
      );
    }

    const clearanceStatus: ClearanceStatus = (VALID_CLEARANCE_STATUSES as readonly string[]).includes(rawClearance)
      ? (rawClearance as ClearanceStatus)
      : 'IN_REVIEW';

    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id: params.id }, { complaint_id: params.id }] },
      include: {
        department: { select: { id: true, name: true, code: true } },
        citizen: { select: { id: true, name: true } },
        assigned_officer: { select: { user_id: true } },
      },
    });

    if (!complaint) {
      return NextResponse.json({ error: 'Complaint not found.' }, { status: 404 });
    }

    // Department scoping for field/supervisor staff
    if (
      (user.role === 'FIELD_OFFICER' || user.role === 'DEPARTMENT_SUPERVISOR') &&
      user.department_id &&
      complaint.department_id !== user.department_id
    ) {
      return NextResponse.json(
        { error: 'Forbidden: You can only update complaints assigned to your department.' },
        { status: 403 }
      );
    }

    // Sensitive complaint guard
    if (
      SecurityGuard.isSensitiveComplaintRecord(complaint) &&
      !SecurityGuard.isAuthorizedSensitiveViewer(user, complaint)
    ) {
      return NextResponse.json(
        { error: 'Forbidden: Restricted sensitive case requires Supervisor, Senior Officer, or Admin.' },
        { status: 403 }
      );
    }

    // Validate optional new SLA / work completion date
    let newDueDate: Date | null = null;
    let dateChanged = false;
    if (rawDate) {
      const parsed = parseDateInputToIso(rawDate);
      if (!parsed) {
        return NextResponse.json({ error: 'Invalid target date format. Use YYYY-MM-DD.' }, { status: 400 });
      }
      if (!sameCalendarDay(complaint.sla_deadline, parsed)) {
        newDueDate = parsed;
        dateChanged = true;
      }
    }

    // Validate optional new department
    let newDept = complaint.department;
    let deptChanged = false;
    if (rawDeptId && rawDeptId !== complaint.department_id && rawDeptId !== complaint.department.code) {
      const found = await prisma.department.findFirst({
        where: {
          is_active: true,
          OR: [{ id: rawDeptId }, { code: rawDeptId.toUpperCase() }],
        },
        select: { id: true, name: true, code: true },
      });
      if (!found) {
        return NextResponse.json({ error: 'Selected department was not found or is inactive.' }, { status: 400 });
      }
      if (found.id !== complaint.department_id) {
        newDept = found;
        deptChanged = true;
      }
    }

    const oldDueIso = complaint.sla_deadline ? complaint.sla_deadline.toISOString() : null;
    const effectiveNewDueIso = (newDueDate || complaint.sla_deadline)?.toISOString() || null;

    const complaintTitle = (complaint.description || '').split('\n')[0].trim().slice(0, 140) || complaint.category;
    const summaryParts: string[] = [];
    if (dateChanged) {
      summaryParts.push(`Target date updated: ${fmtShortDate(oldDueIso)} → ${fmtShortDate(effectiveNewDueIso)}`);
    }
    if (deptChanged) {
      summaryParts.push(`Department changed: ${complaint.department.name} → ${newDept.name}`);
    }
    const clearanceLabel =
      clearanceStatus === 'CLEARED'
        ? 'Cleared'
        : clearanceStatus === 'PENDING_INFO'
          ? 'More Info Needed'
          : 'Under Officer Review';
    summaryParts.push(`Clearance: ${clearanceLabel}`);
    summaryParts.push(`Officer report: ${report}`);

    const summaryText = summaryParts.join(' · ');

    const payload = {
      complaint_token: complaint.complaint_id,
      complaint_title: complaintTitle,
      original_created_at: complaint.created_at.toISOString(),
      old_due_at: oldDueIso,
      new_due_at: effectiveNewDueIso,
      date_changed: dateChanged,
      old_department_id: complaint.department.id,
      old_department_code: complaint.department.code,
      old_department_name: complaint.department.name,
      new_department_id: newDept.id,
      new_department_code: newDept.code,
      new_department_name: newDept.name,
      department_changed: deptChanged,
      officer_review_report: report,
      clearance_status: clearanceStatus,
      actor_name: user.name || 'Municipal Officer',
      actor_role: user.role,
      policy_version: complaint.policy_version || 'V1',
    };

    const result = await prisma.$transaction(async (tx) => {
      const actorById = await tx.user.findUnique({ where: { id: user.id }, select: { id: true } });
      const actorByEmail =
        !actorById && user.email
          ? await tx.user.findFirst({ where: { email: user.email.toLowerCase() }, select: { id: true } })
          : null;
      const safeActorId = actorById?.id || actorByEmail?.id || null;

      // Preserve complaint_id and original created_at (Extension 01 invariant)
      const updateData: Record<string, any> = {};
      if (newDueDate) {
        updateData.sla_deadline = newDueDate;
        const diffDays = Math.ceil((newDueDate.getTime() - complaint.created_at.getTime()) / 86400000);
        updateData.effective_sla_days = Math.max(1, diffDays);
      }
      if (deptChanged) {
        updateData.department_id = newDept.id;
        updateData.master_department_id = newDept.code;
        updateData.master_department_name = newDept.name;
      }

      const updatedComplaint =
        Object.keys(updateData).length > 0
          ? await tx.complaint.update({
              where: { id: complaint.id },
              data: updateData,
              select: {
                id: true,
                complaint_id: true,
                sla_deadline: true,
                department_id: true,
                effective_sla_days: true,
                policy_version: true,
                created_at: true,
                updated_at: true,
              },
            })
          : {
              id: complaint.id,
              complaint_id: complaint.complaint_id,
              sla_deadline: complaint.sla_deadline,
              department_id: complaint.department_id,
              effective_sla_days: complaint.effective_sla_days,
              policy_version: complaint.policy_version,
              created_at: complaint.created_at,
              updated_at: complaint.updated_at,
            };

      const event = await tx.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'WORK_UPDATE_EXT01',
          actor_id: safeActorId,
          actor_role: user.role,
          payload_json: JSON.stringify(payload),
          description: summaryText,
        },
        include: {
          complaint: {
            select: {
              id: true,
              complaint_id: true,
              category: true,
              description: true,
              created_at: true,
              policy_version: true,
            },
          },
        },
      });

      await tx.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: complaint.status,
          to_status: complaint.status,
          changed_by_id: safeActorId,
          remarks: `[Work Update · Ext 01] ${summaryText}`.slice(0, 500),
        },
      });

      await tx.auditLog.create({
        data: {
          user_id: safeActorId,
          action: 'EXT01_WORK_UPDATE',
          entity_type: 'Complaint',
          entity_id: complaint.id,
          old_values: JSON.stringify({
            sla_deadline: oldDueIso,
            department_id: complaint.department.id,
            department_name: complaint.department.name,
          }),
          new_values: JSON.stringify({
            sla_deadline: effectiveNewDueIso,
            department_id: newDept.id,
            department_name: newDept.name,
            clearance_status: clearanceStatus,
            officer_review_report: report,
          }),
        },
      });

      // Targeted IN_APP notification strictly for the complaint's owner citizen
      await tx.notification.create({
        data: {
          user_id: complaint.citizen_id,
          complaint_id: complaint.id,
          channel: 'IN_APP',
          title: `Work Update on #${complaint.complaint_id} (${clearanceLabel})`,
          message: summaryText,
          is_read: false,
          delivery_status: 'DELIVERED',
        },
      });

      return { updatedComplaint, event };
    });

    const mappedUpdate = mapEventToWorkUpdate(result.event);

    // Send 1 report email to the citizen (user) AND 1 copy to Administration
    const emailDelivery = await EmailService.notifyWorkUpdateReport({
      eventId: result.event.id,
      complaintId: complaint.id,
      complaintToken: mappedUpdate.complaint_token,
      complaintTitle: mappedUpdate.complaint_title,
      originalCreatedAt: mappedUpdate.original_created_at,
      oldDueAt: mappedUpdate.old_due_at,
      newDueAt: mappedUpdate.new_due_at,
      dateChanged: mappedUpdate.date_changed,
      oldDepartmentName: mappedUpdate.old_department_name,
      newDepartmentName: mappedUpdate.new_department_name,
      departmentChanged: mappedUpdate.department_changed,
      clearanceStatus: mappedUpdate.clearance_status,
      officerReviewReport: mappedUpdate.officer_review_report,
      actorName: mappedUpdate.actor_name,
      actorRole: mappedUpdate.actor_role,
    }).catch(() => ({
      citizen: { success: false, status: 'FAILED', provider: 'unknown' },
      admin: { success: false, status: 'FAILED', provider: 'unknown' },
    }));

    return NextResponse.json({
      ok: true,
      update: mappedUpdate,
      complaint: result.updatedComplaint,
      email_delivery: {
        citizen: emailDelivery.citizen.status,
        admin: emailDelivery.admin.status,
      },
    });
  } catch (error: any) {
    console.error('[POST work-update]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to save work update.' },
      { status: 500 }
    );
  }
}
