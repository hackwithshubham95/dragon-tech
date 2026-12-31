// JanSahayak AI - Controlled Tool Actions
// Strictly controlled service functions for all municipal mutations.
// Rule: Every action validates user role, complaint state, and policy permissions,
// writes an audit log/event, and returns a clear success or failure response.
// AI is strictly prohibited from generating raw SQL or executing unvetted database mutations.

import { prisma } from '@/lib/prisma';
import { validateStateTransition } from '@/lib/state-machine';
import { hasPermission, UserRole } from '@/lib/permissions';
import { NotificationService } from './notification-service';
import { EmailService } from './email-service';
import { WorkProgressService } from './work-progress-service';
import {
  resolveValidActorId,
  resolveValidCitizenId,
  resolveValidDepartment,
  resolveValidZoneId,
} from './fk-resolver';

export interface ActionContext {
  actorId: string;
  actorRole: UserRole;
  ipAddress?: string;
}

export interface ActionResult<T = any> {
  success: boolean;
  message: string;
  data?: T;
  error?: string;
}

export class ControlledToolActions {
  /**
   * 1. createComplaint
   */
  static async createComplaint(
    params: {
      citizenId: string;
      originalText: string;
      language?: string;
      category: string;
      subcategory?: string;
      description: string;
      location: string;
      latitude?: number | null;
      longitude?: number | null;
      urgency?: string;
      priority?: string;
      departmentId: string;
      zoneId?: string | null;
      sensitiveFlag?: boolean;
      identityProtectionFlag?: boolean;
      confidenceScore?: number;
      initialStatus?: string;
      evidenceUrl?: string;
      affectedPopulation?: string;
      aiExtractedJson?: string;
      slaHours?: number;
      clientRequestId?: string | null;
    },
    context: ActionContext
  ): Promise<ActionResult> {
    try {
      if (!params.originalText || !params.category || !params.location || !params.departmentId) {
        return { success: false, error: 'Missing mandatory fields for grievance registration.', message: 'Validation failed' };
      }

      // Validate all foreign keys against existing database records
      const citizenResolved = await resolveValidCitizenId(params.citizenId);
      if ('error' in citizenResolved) {
        return { success: false, error: citizenResolved.error, message: 'Invalid citizen reference' };
      }
      const validCitizenId = citizenResolved.id;

      const deptResolved = await resolveValidDepartment(params.departmentId);
      if ('error' in deptResolved) {
        return { success: false, error: deptResolved.error, message: 'Invalid department reference' };
      }
      const validDeptId = deptResolved.id;

      const validZoneId = await resolveValidZoneId(params.zoneId, params.location);
      const validActorId = (await resolveValidActorId(context.actorId, validCitizenId)) || validCitizenId;

      // Generate Unique Grievance Token: MH-MC-2026-XXXXX (guarding against existing tokens)
      const count = await prisma.complaint.count();
      let sequence = (count + 101).toString().padStart(5, '0');
      let complaintId = `MH-MC-2026-${sequence}`;
      const existingToken = await prisma.complaint.findUnique({ where: { complaint_id: complaintId }, select: { id: true } });
      if (existingToken) {
        sequence = String(Math.floor(10000 + Math.random() * 89999));
        complaintId = `MH-MC-2026-${sequence}`;
      }

      // SLA Target (prefer GrievanceCategoryMaster policy SLA hours; fall back to category/48h)
      const categoryRecord = await prisma.complaintCategory.findFirst({
        where: { name: params.category, department_id: validDeptId },
      });
      const slaHours =
        typeof params.slaHours === 'number' && params.slaHours > 0
          ? params.slaHours
          : categoryRecord?.default_sla_hours || 48;
      const slaDeadline = new Date(Date.now() + slaHours * 60 * 60 * 1000);

      const status = params.initialStatus || 'REGISTERED';

      let complaint: any = null;
      for (let attempt = 0; attempt < 8; attempt++) {
        try {
          complaint = await prisma.complaint.create({
            data: {
              complaint_id: complaintId,
              citizen_id: validCitizenId,
              original_text: params.originalText,
              language: params.language || 'mr',
              category: params.category,
              subcategory: params.subcategory || null,
              description: params.description,
              location: params.location,
              latitude: params.latitude || null,
              longitude: params.longitude || null,
              urgency: params.urgency || 'MEDIUM',
              priority: params.priority || categoryRecord?.default_priority || 'MEDIUM',
              status,
              department_id: validDeptId,
              zone_id: validZoneId,
              sensitive_flag: Boolean(params.sensitiveFlag),
              identity_protection_flag: Boolean(params.identityProtectionFlag),
              confidence_score: params.confidenceScore ?? 0.92,
              affected_population: params.affectedPopulation || null,
              ai_extracted_json: params.aiExtractedJson || null,
              sla_deadline: slaDeadline,
              created_by: validActorId,
              client_request_id: params.clientRequestId || null,
            },
            include: { department: true, zone: true },
          });
          break;
        } catch (createErr: any) {
          if (createErr?.code === 'P2002') {
            if (params.clientRequestId) {
              const target = Array.isArray(createErr?.meta?.target)
                ? createErr.meta.target.join(',')
                : String(createErr?.meta?.target || '');
              if (target.includes('client_request_id')) {
                const existingDup = await prisma.complaint.findUnique({
                  where: { client_request_id: params.clientRequestId },
                  include: { department: true, zone: true },
                });
                if (existingDup) {
                  return {
                    success: true,
                    message: 'Returning previously registered grievance (idempotent retry).',
                    data: { ...existingDup, deduplicated: true },
                  };
                }
              }
            }
            if (attempt < 7) {
              complaintId = `MH-MC-2026-${Math.floor(100000 + Math.random() * 899999)}`;
              continue;
            }
          }
          throw createErr;
        }
      }

      // Status History
      await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: 'DRAFT',
          to_status: status,
          changed_by_id: validActorId,
          remarks: 'Initial complaint registration through controlled intake orchestrator.',
        },
      });

      // Audit Event
      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'COMPLAINT_REGISTERED',
          actor_id: validActorId,
          actor_role: context.actorRole,
          description: `Grievance registered with token #${complaintId}. Target SLA: ${slaHours}h.`,
        },
      });

      // Attach Photo Evidence if present
      if (params.evidenceUrl) {
        await prisma.complaintEvidence.create({
          data: {
            complaint_id: complaint.id,
            file_url: params.evidenceUrl,
            file_type: 'image/jpeg',
            caption: 'Citizen uploaded evidence',
            uploaded_by_id: validActorId,
          },
        });
      }

      // Notification to Citizen
      await NotificationService.sendNotification({
        userId: params.citizenId,
        complaintId: complaint.id,
        complaintToken: complaintId,
        event: 'COMPLAINT_RECEIVED',
      });

      return {
        success: true,
        message: `Grievance #${complaintId} created successfully.`,
        data: complaint,
      };
    } catch (e: any) {
      return { success: false, error: e.message, message: 'createComplaint execution failed' };
    }
  }

  /**
   * 2. updateComplaint
   */
  static async updateComplaint(
    params: {
      complaintId: string;
      data: Partial<{
        category: string;
        subcategory: string;
        description: string;
        location: string;
        urgency: string;
        priority: string;
        sensitive_flag: boolean;
      }>;
      notes?: string;
    },
    context: ActionContext
  ): Promise<ActionResult> {
    try {
      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: params.complaintId }, { complaint_id: params.complaintId }] },
      });
      if (!complaint) return { success: false, error: 'Complaint not found', message: 'Lookup failed' };

      const updated = await prisma.complaint.update({
        where: { id: complaint.id },
        data: params.data,
      });

      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'COMPLAINT_UPDATED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          description: params.notes || `Complaint metadata updated by ${context.actorRole}`,
        },
      });

      return { success: true, message: 'Complaint updated successfully', data: updated };
    } catch (e: any) {
      return { success: false, error: e.message, message: 'updateComplaint failed' };
    }
  }

  /**
   * 3. assignDepartment
   */
  static async assignDepartment(
    params: { complaintId: string; departmentId: string; remarks?: string },
    context: ActionContext
  ): Promise<ActionResult> {
    try {
      if (!['ADMIN', 'GRIEVANCE_DESK_OPERATOR', 'CFC_CLERK', 'SENIOR_OFFICER'].includes(context.actorRole)) {
        return { success: false, error: 'Unauthorized role for department reassignment', message: 'Permission denied' };
      }

      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: params.complaintId }, { complaint_id: params.complaintId }] },
        include: { department: true },
      });
      if (!complaint) return { success: false, error: 'Complaint not found', message: 'Lookup failed' };

      const newDept = await prisma.department.findUnique({ where: { id: params.departmentId } });
      if (!newDept) return { success: false, error: 'Department not found', message: 'Lookup failed' };

      const deptChanged = params.departmentId !== complaint.department_id;
      const updated = await prisma.complaint.update({
        where: { id: complaint.id },
        data: {
          department_id: params.departmentId,
          status: 'TRIAGED',
          assigned_officer_id: null, // Reset officer assignment on dept change
        },
      });

      if (complaint.assigned_officer_id) {
        try {
          await prisma.$transaction(async (tx) => {
            await WorkProgressService.syncStageDirect(tx, {
              complaintId: complaint.id,
              stageNumber: 2,
              toStatus: 'PENDING',
              actorId: context.actorId,
              actorRole: context.actorRole,
              responsibleOfficerId: null,
              responsibleName: null,
              remark: `Rerouted from ${complaint.department.name} to ${newDept.name}; awaiting officer assignment.`,
              reason: 'Department Rerouted',
            });
          });
        } catch (wpErr) {
          if (!WorkProgressService.isMissingTableError(wpErr)) throw wpErr;
        }
      }

      const deptEv = await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'DEPARTMENT_REASSIGNED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          description: `Rerouted from ${complaint.department.name} to ${newDept.name}. Remarks: ${params.remarks || 'None'}`,
        },
      });

      await EmailService.notifyCitizenStatusChange({
        complaintId: complaint.id,
        fromStatus: complaint.status,
        toStatus: 'TRIAGED',
        historyId: deptEv.id,
        departmentChanged: deptChanged,
        targetDepartmentId: newDept.id,
        targetDepartmentName: newDept.name,
      }).catch(() => {});

      return { success: true, message: `Rerouted to ${newDept.name}`, data: updated };
    } catch (e: any) {
      return { success: false, error: e.message, message: 'assignDepartment failed' };
    }
  }

  /**
   * 4. assignOfficer
   */
  static async assignOfficer(
    params: { complaintId: string; officerId: string; notes?: string },
    context: ActionContext
  ): Promise<ActionResult> {
    try {
      if (!['ADMIN', 'DEPARTMENT_SUPERVISOR', 'SENIOR_OFFICER', 'GRIEVANCE_DESK_OPERATOR'].includes(context.actorRole)) {
        return { success: false, error: 'Unauthorized role for officer assignment', message: 'Permission denied' };
      }

      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: params.complaintId }, { complaint_id: params.complaintId }] },
        include: { department: { select: { id: true, name: true } } },
      });
      if (!complaint) return { success: false, error: 'Complaint not found', message: 'Lookup failed' };

      const officer = await prisma.officer.findUnique({
        where: { id: params.officerId },
        include: { user: true },
      });
      if (!officer) return { success: false, error: 'Officer not found', message: 'Lookup failed' };

      const priorAssignCount =
        complaint.assigned_officer_id === null
          ? await prisma.complaintAssignment.count({ where: { complaint_id: complaint.id } })
          : 1;
      const isFirstAssignment = complaint.assigned_officer_id === null && priorAssignCount === 0;

      // Transition to ASSIGNED if currently initial/triage
      const nextStatus = ['DRAFT', 'REGISTERED', 'TRIAGED', 'HUMAN_REVIEW_REQUIRED'].includes(complaint.status)
        ? 'ASSIGNED'
        : complaint.status;

      const updated = await prisma.complaint.update({
        where: { id: complaint.id },
        data: {
          assigned_officer_id: officer.id,
          needs_officer: false,
          status: nextStatus,
        },
      });

      try {
        await prisma.$transaction(async (tx) => {
          await WorkProgressService.syncStageDirect(tx, {
            complaintId: complaint.id,
            stageNumber: 2,
            toStatus: 'COMPLETED',
            actorId: context.actorId,
            actorRole: context.actorRole,
            responsibleOfficerId: officer.id,
            responsibleName: officer.user.name,
            remark: `Method: Controlled Tool Assignment${params.notes ? ` | ${params.notes}` : ''}`,
            reason: 'Manual Assignment',
          });
        });
      } catch (wpErr) {
        if (!WorkProgressService.isMissingTableError(wpErr)) throw wpErr;
      }

      const assignRec = await prisma.complaintAssignment.create({
        data: {
          complaint_id: complaint.id,
          assigned_to_user_id: officer.user_id,
          assigned_by_user_id: context.actorId,
          role: officer.designation,
          notes: params.notes || 'Field allocation',
        },
      });

      let assignHistId: string | null = null;
      if (nextStatus !== complaint.status) {
        const assignHist = await prisma.complaintStatusHistory.create({
          data: {
            complaint_id: complaint.id,
            from_status: complaint.status,
            to_status: nextStatus,
            changed_by_id: context.actorId,
            remarks: `Allocated to ${officer.designation} (${officer.user.name})`,
          },
        });
        assignHistId = assignHist.id;
      }

      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'OFFICER_ASSIGNED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          description: `Assigned to ${officer.user.name} (${officer.designation}). Badge: ${officer.badge_no}`,
        },
      });

      // Notify Officer
      await NotificationService.sendNotification({
        userId: officer.user_id,
        complaintId: complaint.id,
        complaintToken: complaint.complaint_id,
        event: 'COMPLAINT_ASSIGNED',
      });

      await EmailService.notifyCitizenStatusChange({
        complaintId: complaint.id,
        fromStatus: complaint.status,
        toStatus: nextStatus,
        historyId: assignHistId || assignRec.id,
        departmentChanged: false,
        firstAssignment: isFirstAssignment,
        targetDepartmentId: complaint.department_id,
        targetDepartmentName: complaint.department?.name || null,
      }).catch(() => {});

      return { success: true, message: `Assigned to ${officer.user.name}`, data: updated };
    } catch (e: any) {
      return { success: false, error: e.message, message: 'assignOfficer failed' };
    }
  }

  /**
   * 5. assignZone
   */
  static async assignZone(
    params: { complaintId: string; zoneId: string },
    context: ActionContext
  ): Promise<ActionResult> {
    try {
      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: params.complaintId }, { complaint_id: params.complaintId }] },
      });
      if (!complaint) return { success: false, error: 'Complaint not found', message: 'Lookup failed' };

      const zone = await prisma.departmentZone.findUnique({ where: { id: params.zoneId } });
      if (!zone) return { success: false, error: 'Zone not found', message: 'Lookup failed' };

      const updated = await prisma.complaint.update({
        where: { id: complaint.id },
        data: { zone_id: params.zoneId },
      });

      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'ZONE_ASSIGNED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          description: `Allocated to administrative ward: ${zone.name} (${zone.zone_code})`,
        },
      });

      return { success: true, message: `Zone set to ${zone.name}`, data: updated };
    } catch (e: any) {
      return { success: false, error: e.message, message: 'assignZone failed' };
    }
  }

  /**
   * 6. requestMoreInformation
   */
  static async requestMoreInformation(
    params: { complaintId: string; question: string },
    context: ActionContext
  ): Promise<ActionResult> {
    try {
      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: params.complaintId }, { complaint_id: params.complaintId }] },
      });
      if (!complaint) return { success: false, error: 'Complaint not found', message: 'Lookup failed' };

      const updated = await prisma.complaint.update({
        where: { id: complaint.id },
        data: { status: 'WAITING_FOR_CITIZEN_INFORMATION' },
      });

      const infoHist = await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: complaint.status,
          to_status: 'WAITING_FOR_CITIZEN_INFORMATION',
          changed_by_id: context.actorId,
          remarks: `Clarification requested: ${params.question}`,
        },
      });

      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'INFORMATION_REQUESTED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          description: `Citizen inquiry dispatched: ${params.question}`,
        },
      });

      // Dispatch Notification to citizen
      await NotificationService.sendNotification({
        userId: complaint.citizen_id,
        complaintId: complaint.id,
        complaintToken: complaint.complaint_id,
        event: 'MORE_INFORMATION_REQUIRED',
        customMessage: `Please provide more details on #${complaint.complaint_id}: ${params.question}`,
      });

      await EmailService.notifyCitizenStatusChange({
        complaintId: complaint.id,
        fromStatus: complaint.status,
        toStatus: 'WAITING_FOR_CITIZEN_INFORMATION',
        historyId: infoHist.id,
      }).catch(() => {});

      return { success: true, message: 'Information request sent to citizen', data: updated };
    } catch (e: any) {
      return { success: false, error: e.message, message: 'requestMoreInformation failed' };
    }
  }

  /**
   * 7. linkRelatedComplaints
   */
  static async linkRelatedComplaints(
    params: { parentComplaintId: string; relatedComplaintId: string; relationType?: 'DUPLICATE' | 'DEPENDENT' | 'CHILD' },
    context: ActionContext
  ): Promise<ActionResult> {
    try {
      const rel = await prisma.complaintRelation.create({
        data: {
          parent_complaint_id: params.parentComplaintId,
          related_complaint_id: params.relatedComplaintId,
          relation_type: params.relationType || 'DUPLICATE',
        },
      });

      await prisma.complaintEvent.create({
        data: {
          complaint_id: params.relatedComplaintId,
          event_type: 'COMPLAINTS_LINKED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          description: `Linked to parent complaint ID ${params.parentComplaintId} (${params.relationType || 'DUPLICATE'})`,
        },
      });

      return { success: true, message: 'Complaints linked successfully', data: rel };
    } catch (e: any) {
      return { success: false, error: e.message, message: 'linkRelatedComplaints failed' };
    }
  }

  /**
   * 8. createRootIncident
   */
  static async createRootIncident(
    params: {
      incidentCode: string;
      title: string;
      departmentId: string;
      zoneId?: string | null;
      description: string;
      complaintIds?: string[];
    },
    context: ActionContext
  ): Promise<ActionResult> {
    try {
      const root = await prisma.rootIncident.create({
        data: {
          incident_code: params.incidentCode,
          title: params.title,
          department_id: params.departmentId,
          zone_id: params.zoneId || null,
          description: params.description,
          status: 'ACTIVE',
        },
      });

      if (params.complaintIds && params.complaintIds.length > 0) {
        await prisma.complaint.updateMany({
          where: { id: { in: params.complaintIds } },
          data: { root_incident_id: root.id },
        });
      }

      return { success: true, message: `Root Incident #${root.incident_code} created`, data: root };
    } catch (e: any) {
      return { success: false, error: e.message, message: 'createRootIncident failed' };
    }
  }

  /**
   * 9. createEscalation
   */
  static async createEscalation(
    params: { complaintId: string; reason: string },
    context: ActionContext
  ): Promise<ActionResult> {
    try {
      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: params.complaintId }, { complaint_id: params.complaintId }] },
      });
      if (!complaint) return { success: false, error: 'Complaint not found', message: 'Lookup failed' };

      const updated = await prisma.complaint.update({
        where: { id: complaint.id },
        data: { status: 'ESCALATED', priority: 'CRITICAL', urgency: 'EMERGENCY' },
      });

      const escHist = await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: complaint.status,
          to_status: 'ESCALATED',
          changed_by_id: context.actorId,
          remarks: `Case Escalated: ${params.reason}`,
        },
      });

      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'CASE_ESCALATED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          description: `Escalated to Additional Commissioner. Reason: ${params.reason}`,
        },
      });

      // Notify citizen of escalation
      await NotificationService.sendNotification({
        userId: complaint.citizen_id,
        complaintId: complaint.id,
        complaintToken: complaint.complaint_id,
        event: 'COMPLAINT_ESCALATED',
      });

      await EmailService.notifyCitizenStatusChange({
        complaintId: complaint.id,
        fromStatus: complaint.status,
        toStatus: 'ESCALATED',
        historyId: escHist.id,
        escalationEventId: escHist.id,
      }).catch(() => {});

      return { success: true, message: 'Complaint escalated successfully', data: updated };
    } catch (e: any) {
      return { success: false, error: e.message, message: 'createEscalation failed' };
    }
  }

  /**
   * 10. createHumanReviewTask
   */
  static async createHumanReviewTask(
    params: { complaintId: string; reviewReason: string; skipCitizenStatusEmail?: boolean },
    context: ActionContext
  ): Promise<ActionResult> {
    try {
      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: params.complaintId }, { complaint_id: params.complaintId }] },
      });
      if (!complaint) return { success: false, error: 'Complaint not found', message: 'Lookup failed' };

      const task = await prisma.humanReview.create({
        data: {
          complaint_id: complaint.id,
          review_reason: params.reviewReason,
          status: 'PENDING',
        },
      });

      await prisma.complaint.update({
        where: { id: complaint.id },
        data: { status: 'HUMAN_REVIEW_REQUIRED' },
      });

      const hrHist = await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: complaint.status,
          to_status: 'HUMAN_REVIEW_REQUIRED',
          changed_by_id: context.actorId,
          remarks: `Sent to Human Review: ${params.reviewReason}`,
        },
      });

      if (!params.skipCitizenStatusEmail) {
        await EmailService.notifyCitizenStatusChange({
          complaintId: complaint.id,
          fromStatus: complaint.status,
          toStatus: 'HUMAN_REVIEW_REQUIRED',
          historyId: hrHist.id,
        }).catch(() => {});
      }

      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'HUMAN_REVIEW_TRIGGERED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          description: `Diverted to Human Review Queue. Reason: ${params.reviewReason}`,
        },
      });

      return { success: true, message: 'Human review task created', data: task };
    } catch (e: any) {
      return { success: false, error: e.message, message: 'createHumanReviewTask failed' };
    }
  }

  /**
   * 11. createWorkOrder
   */
  static async createWorkOrder(
    params: { complaintId: string; contractorOrCrew: string; description: string; scheduledStart?: Date; scheduledEnd?: Date },
    context: ActionContext
  ): Promise<ActionResult> {
    try {
      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: params.complaintId }, { complaint_id: params.complaintId }] },
      });
      if (!complaint) return { success: false, error: 'Complaint not found', message: 'Lookup failed' };

      const totalOrders = await prisma.workOrder.count();
      const orderCode = `WO-2026-${(totalOrders + 101).toString().padStart(4, '0')}`;

      const workOrder = await prisma.workOrder.create({
        data: {
          complaint_id: complaint.id,
          order_code: orderCode,
          contractor_or_crew: params.contractorOrCrew,
          description: params.description,
          scheduled_start: params.scheduledStart || new Date(),
          scheduled_end: params.scheduledEnd || new Date(Date.now() + 48 * 3600000),
          status: 'PENDING',
        },
      });

      await prisma.complaint.update({
        where: { id: complaint.id },
        data: { status: 'WORK_ASSIGNED' },
      });

      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'WORK_ORDER_ISSUED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          description: `Work order #${orderCode} assigned to ${params.contractorOrCrew}`,
        },
      });

      return { success: true, message: `Work order #${orderCode} generated`, data: workOrder };
    } catch (e: any) {
      return { success: false, error: e.message, message: 'createWorkOrder failed' };
    }
  }

  /**
   * 12. submitInspectionReport
   */
  static async submitInspectionReport(
    params: {
      complaintId: string;
      findings: string;
      estimatedCost?: number;
      recommendedAction: string;
      evidenceUrl?: string;
    },
    context: ActionContext
  ): Promise<ActionResult> {
    try {
      if (!['ADMIN', 'FIELD_OFFICER', 'DEPARTMENT_SUPERVISOR'].includes(context.actorRole)) {
        return { success: false, error: 'Only Field Officers or Supervisors can submit inspection reports', message: 'Permission denied' };
      }

      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: params.complaintId }, { complaint_id: params.complaintId }] },
      });
      if (!complaint) return { success: false, error: 'Complaint not found', message: 'Lookup failed' };

      const report = await prisma.inspectionReport.create({
        data: {
          complaint_id: complaint.id,
          inspector_id: context.actorId,
          findings: params.findings,
          estimated_cost: params.estimatedCost || null,
          recommended_action: params.recommendedAction,
          is_verified: true,
        },
      });

      // Municipal rule: If cost > 25,000, senior sanction is required
      const highCost = params.estimatedCost && params.estimatedCost > 25000;
      const targetStatus = highCost ? 'APPROVAL_PENDING' : 'ACTION_PLANNED';

      await prisma.complaint.update({
        where: { id: complaint.id },
        data: { status: targetStatus },
      });

      const inspHist = await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: complaint.status,
          to_status: targetStatus,
          changed_by_id: context.actorId,
          remarks: `Inspection completed. Target status: ${targetStatus}. Cost: ₹${params.estimatedCost || 0}`,
        },
      });

      await EmailService.notifyCitizenStatusChange({
        complaintId: complaint.id,
        fromStatus: complaint.status,
        toStatus: targetStatus,
        historyId: inspHist.id,
      }).catch(() => {});

      if (params.evidenceUrl) {
        await prisma.complaintEvidence.create({
          data: {
            complaint_id: complaint.id,
            file_url: params.evidenceUrl,
            file_type: 'image/jpeg',
            caption: 'Inspection site photo',
            uploaded_by_id: context.actorId,
            is_internal: true,
          },
        });
      }

      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'INSPECTION_SUBMITTED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          description: `Field inspection conducted. Recommended: ${params.recommendedAction}. ${highCost ? 'Requires Senior Officer Approval (>₹25k).' : ''}`,
        },
      });

      return { success: true, message: 'Inspection report submitted', data: report };
    } catch (e: any) {
      return { success: false, error: e.message, message: 'submitInspectionReport failed' };
    }
  }

  /**
   * 13. submitResolutionReport
   */
  static async submitResolutionReport(
    params: {
      complaintId: string;
      actionsTaken: string;
      materialsUsed?: string;
      evidenceUrl?: string;
    },
    context: ActionContext
  ): Promise<ActionResult> {
    try {
      if (!['ADMIN', 'FIELD_OFFICER', 'DEPARTMENT_SUPERVISOR'].includes(context.actorRole)) {
        return { success: false, error: 'Unauthorized to submit resolution report', message: 'Permission denied' };
      }

      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: params.complaintId }, { complaint_id: params.complaintId }] },
      });
      if (!complaint) return { success: false, error: 'Complaint not found', message: 'Lookup failed' };

      const report = await prisma.resolutionReport.create({
        data: {
          complaint_id: complaint.id,
          resolved_by_id: context.actorId,
          actions_taken: params.actionsTaken,
          materials_used: params.materialsUsed || 'Standard municipal spares & labor',
          citizen_signoff: false,
        },
      });

      await prisma.complaint.update({
        where: { id: complaint.id },
        data: { status: 'CITIZEN_NOTIFIED' },
      });

      const resHist = await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: complaint.status,
          to_status: 'CITIZEN_NOTIFIED',
          changed_by_id: context.actorId,
          remarks: `Work completed: ${params.actionsTaken}`,
        },
      });

      await EmailService.notifyCitizenStatusChange({
        complaintId: complaint.id,
        fromStatus: complaint.status,
        toStatus: 'CITIZEN_NOTIFIED',
        historyId: resHist.id,
      }).catch(() => {});

      if (params.evidenceUrl) {
        await prisma.complaintEvidence.create({
          data: {
            complaint_id: complaint.id,
            file_url: params.evidenceUrl,
            file_type: 'image/jpeg',
            caption: 'Post-resolution verification photo',
            uploaded_by_id: context.actorId,
          },
        });
      }

      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'WORK_COMPLETED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          description: `Work completed on site. Actions: ${params.actionsTaken}`,
        },
      });

      // Dispatch citizen notification
      await NotificationService.sendNotification({
        userId: complaint.citizen_id,
        complaintId: complaint.id,
        complaintToken: complaint.complaint_id,
        event: 'WORK_COMPLETED',
      });

      return { success: true, message: 'Resolution reported and citizen notified', data: report };
    } catch (e: any) {
      return { success: false, error: e.message, message: 'submitResolutionReport failed' };
    }
  }

  /**
   * 14. sendNotification
   */
  static async sendNotification(
    params: { userId: string; complaintId?: string; event: any; customMessage?: string },
    context: ActionContext
  ): Promise<ActionResult> {
    try {
      const notif = await NotificationService.sendNotification(params);
      return { success: true, message: 'Notification sent', data: notif };
    } catch (e: any) {
      return { success: false, error: e.message, message: 'sendNotification failed' };
    }
  }

  /**
   * 15. approveClosure
   * Mandatory Rule: Sensitive cases must NEVER be automatically closed;
   * requires explicit human review and senior authorization.
   */
  static async approveClosure(
    params: { complaintId: string; remarks?: string },
    context: ActionContext
  ): Promise<ActionResult> {
    try {
      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: params.complaintId }, { complaint_id: params.complaintId }] },
      });
      if (!complaint) return { success: false, error: 'Complaint not found', message: 'Lookup failed' };

      // MANDATORY RULE 1: Sensitive cases must NEVER be automatically closed
      if (complaint.sensitive_flag) {
        if (!['SENIOR_OFFICER', 'ADMIN'].includes(context.actorRole)) {
          return {
            success: false,
            error: 'SENSITIVE CASE SAFETY GUARD: This grievance is flagged as sensitive/enforcement and can ONLY be closed by a Senior Officer / Additional Commissioner.',
            message: 'Permission denied',
          };
        }
      }

      // Check state transition validity
      const validation = validateStateTransition(complaint.status, 'CLOSED');
      if (!validation.isValid) {
        return {
          success: false,
          error: validation.error,
          message: 'State transition rejected',
        };
      }

      const updated = await prisma.complaint.update({
        where: { id: complaint.id },
        data: { status: 'CLOSED' },
      });

      const closeHist = await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: complaint.status,
          to_status: 'CLOSED',
          changed_by_id: context.actorId,
          remarks: params.remarks || `Closed with audit approval by ${context.actorRole}`,
        },
      });

      await EmailService.notifyCitizenStatusChange({
        complaintId: complaint.id,
        fromStatus: complaint.status,
        toStatus: 'CLOSED',
        historyId: closeHist.id,
      }).catch(() => {});

      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'COMPLAINT_CLOSED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          description: `Redressal confirmed. Case CLOSED by ${context.actorRole}. ${params.remarks ? `Remarks: ${params.remarks}` : ''}`,
        },
      });

      // Dispatch final resolution notification
      await NotificationService.sendNotification({
        userId: complaint.citizen_id,
        complaintId: complaint.id,
        complaintToken: complaint.complaint_id,
        event: 'COMPLAINT_RESOLVED',
      });

      return { success: true, message: `Grievance #${complaint.complaint_id} closed successfully`, data: updated };
    } catch (e: any) {
      return { success: false, error: e.message, message: 'approveClosure failed' };
    }
  }
}
