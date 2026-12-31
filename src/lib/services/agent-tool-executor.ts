// JanSahayak AI - Agent 06: Real-World Action & Autonomous Backend Execution
// Executes authorized backend actions through 4 structured tools:
// 1. toolUpdateDatabaseState (tool_update_database_state)
// 2. toolAutonomousAssignment (tool_autonomous_assignment)
// 3. toolDispatchWebhook (tool_dispatch_webhook)
// 4. toolSendMultichannelNotification (tool_send_multichannel_notification)
// Persists every execution to AgentToolExecutionLog in SQLite (no volatile memory-only logs).

import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { validateStateTransition } from '@/lib/state-machine';
import { hasPermission, UserRole } from '@/lib/permissions';
import { SecurityGuard } from '@/lib/security';
import { DETERMINISTIC_RULES_MODEL, recordAiSystemAudit } from './ai-audit';
import { EmailService } from './email-service';
import { WorkProgressService } from './work-progress-service';

export type AgentToolName =
  | 'tool_update_database_state'
  | 'tool_autonomous_assignment'
  | 'tool_dispatch_webhook'
  | 'tool_send_multichannel_notification';

export interface ToolExecutionLog {
  id: string;
  toolName: AgentToolName;
  status: 'SUCCESS' | 'FAILED' | 'SIMULATED' | 'PENDING';
  inputPayload: Record<string, any>;
  outputPayload: Record<string, any>;
  timestamp: string;
  executionTimeMs: number;
  description: string;
  complaintToken?: string;
  rootIncidentId?: string | null;
  channel?: string;
  isSimulated?: boolean;
  errorMessage?: string | null;
}

export type LifecycleNotificationEvent =
  | 'COMPLAINT_REGISTRATION'
  | 'COMPLAINT_ASSIGNMENT'
  | 'OFFICER_ASSIGNMENT'
  | 'INSPECTION_UPDATE'
  | 'APPROVAL_DECISION'
  | 'SLA_RISK_ALERT'
  | 'ESCALATION'
  | 'RESOLUTION_REPORT'
  | 'COMPLAINT_REOPENING'
  | 'FINAL_CLOSURE';

const ALLOWED_AGENT_MUTATION_ROLES: string[] = [
  'ADMIN',
  'SENIOR_OFFICER',
  'DEPARTMENT_SUPERVISOR',
  'GRIEVANCE_DESK_OPERATOR',
  'FIELD_OFFICER',
  'CFC_CLERK',
  'AGENTIC_CONTROLLER',
];

async function persistToolLog(params: {
  toolName: AgentToolName;
  actionType?: string;
  complaintId?: string | null;
  complaintToken?: string | null;
  rootIncidentId?: string | null;
  actorId?: string | null;
  actorRole?: string | null;
  status: 'SUCCESS' | 'FAILED' | 'SIMULATED' | 'PENDING';
  idempotencyKey?: string | null;
  inputPayload: Record<string, any>;
  outputPayload: Record<string, any>;
  errorMessage?: string | null;
  executionTimeMs: number;
  isSimulated?: boolean;
  description: string;
}) {
  try {
    const row = await prisma.agentToolExecutionLog.create({
      data: {
        tool_name: params.toolName,
        action_type: params.actionType || 'AUTONOMOUS',
        complaint_id: params.complaintId || null,
        complaint_token: params.complaintToken || null,
        root_incident_id: params.rootIncidentId || null,
        actor_id: params.actorId || null,
        actor_role: params.actorRole || 'AGENTIC_CONTROLLER',
        status: params.status,
        idempotency_key: params.idempotencyKey || null,
        input_payload: JSON.stringify(params.inputPayload),
        output_payload: JSON.stringify(params.outputPayload),
        error_message: params.errorMessage || null,
        execution_time_ms: params.executionTimeMs,
        is_simulated: Boolean(params.isSimulated),
      },
    });
    return row;
  } catch (err: any) {
    // Handle idempotency unique key silently if duplicate
    if (err?.code === 'P2002' && params.idempotencyKey) {
      return await prisma.agentToolExecutionLog.findUnique({
        where: { idempotency_key: params.idempotencyKey },
      });
    }
    console.warn('Could not persist tool log:', err?.message || err);
    return null;
  }
}

function redactWebhookUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return 'configured-webhook-endpoint';
  }
}

export class AgentToolExecutor {
  /**
   * Retrieves persistent tool execution logs from SQLite.
   */
  static async getRecentLogs(limit = 40, filters?: { toolName?: string; status?: string }): Promise<ToolExecutionLog[]> {
    const where: any = {};
    if (filters?.toolName && filters.toolName !== 'ALL') where.tool_name = filters.toolName;
    if (filters?.status && filters.status !== 'ALL') where.status = filters.status;

    const rows = await prisma.agentToolExecutionLog.findMany({
      where,
      orderBy: { created_at: 'desc' },
      take: limit,
    });

    return rows.map((r) => {
      let inputPayload: any = {};
      let outputPayload: any = {};
      try {
        if (r.input_payload) inputPayload = JSON.parse(r.input_payload);
      } catch {}
      try {
        if (r.output_payload) outputPayload = JSON.parse(r.output_payload);
      } catch {}

      return {
        id: r.id,
        toolName: r.tool_name as AgentToolName,
        status: r.status as ToolExecutionLog['status'],
        inputPayload,
        outputPayload,
        timestamp: r.created_at.toISOString(),
        executionTimeMs: r.execution_time_ms,
        description:
          outputPayload?.summary ||
          r.error_message ||
          `${r.tool_name} (${r.status})`,
        complaintToken: r.complaint_token || undefined,
        rootIncidentId: r.root_incident_id,
        channel: outputPayload?.channels ? Object.keys(outputPayload.channels).join(', ') : undefined,
        isSimulated: r.is_simulated,
        errorMessage: r.error_message,
      };
    });
  }

  /**
   * TOOL 1: tool_update_database_state
   * Validates complaint ID, current state, transition rules, and authorization,
   * updates DB transactionally, and writes StatusHistory + ComplaintEvent + AuditLog.
   */
  static async toolUpdateDatabaseState(params: {
    complaintId: string;
    toStatus: string;
    remarks?: string;
    actorId?: string | null;
    actorRole?: string;
    skipCitizenStatusEmail?: boolean;
  }): Promise<{ success: boolean; data?: any; error?: string }> {
    const start = Date.now();
    const {
      complaintId,
      toStatus,
      remarks,
      actorId = null,
      actorRole = 'AGENTIC_CONTROLLER',
      skipCitizenStatusEmail = false,
    } = params;

    try {
      // 1. Authorization check
      if (!ALLOWED_AGENT_MUTATION_ROLES.includes(actorRole)) {
        throw new Error(`Unauthorized role '${actorRole}' for state update.`);
      }

      if (actorRole !== 'AGENTIC_CONTROLLER' && toStatus === 'CLOSED' && !['SENIOR_OFFICER', 'ADMIN', 'DEPARTMENT_SUPERVISOR'].includes(actorRole)) {
        throw new Error(`Role '${actorRole}' is not permitted to close complaints.`);
      }

      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: complaintId }, { complaint_id: complaintId }] },
      });

      if (!complaint) {
        throw new Error(`Complaint #${complaintId} not found in database.`);
      }

      // 2. Statutory Sensitive Guard: Never auto-close sensitive cases
      if (toStatus === 'CLOSED' && complaint.sensitive_flag && !['SENIOR_OFFICER', 'ADMIN'].includes(actorRole)) {
        throw new Error('SENSITIVE CASE SAFETY GUARD: Sensitive complaints can only be closed by Senior Officer / Admin.');
      }

      // 3. Do not bypass HUMAN_REVIEW_REQUIRED via autonomous controller
      if (complaint.status === 'HUMAN_REVIEW_REQUIRED' && actorRole === 'AGENTIC_CONTROLLER') {
        throw new Error('HUMAN REVIEW GUARD: Complaints in HUMAN_REVIEW_REQUIRED require authorized human operator review.');
      }

      const fromStatus = complaint.status;
      const transitionValidation = validateStateTransition(fromStatus, toStatus);
      if (!transitionValidation.isValid) {
        throw new Error(transitionValidation.error || `Invalid transition from ${fromStatus} to ${toStatus}`);
      }

      // Verify actorId exists in users table if provided (avoid FK errors)
      let validActorId: string | null = null;
      if (actorId) {
        const userExists = await prisma.user.findUnique({ where: { id: actorId }, select: { id: true } });
        validActorId = userExists?.id || null;
      }

      const { comp: updated, historyId } = await prisma.$transaction(async (tx) => {
        const comp = await tx.complaint.update({
          where: { id: complaint.id },
          data: { status: toStatus, updated_at: new Date() },
        });

        const hist = await tx.complaintStatusHistory.create({
          data: {
            complaint_id: complaint.id,
            from_status: fromStatus,
            to_status: toStatus,
            changed_by_id: validActorId,
            remarks: remarks || `State transition via Agent 06 (${actorRole}): ${fromStatus} -> ${toStatus}`,
          },
        });

        await tx.complaintEvent.create({
          data: {
            complaint_id: complaint.id,
            event_type: 'TOOL_DATABASE_MUTATION',
            actor_id: validActorId,
            actor_role: actorRole,
            payload_json: JSON.stringify({ fromStatus, toStatus, remarks }),
            description: `[AGENTIC TOOL: tool_update_database_state] Transitioned #${complaint.complaint_id} from ${fromStatus} to ${toStatus}.`,
          },
        });

        if (actorRole === 'AGENTIC_CONTROLLER') {
          await recordAiSystemAudit({
            action: 'TOOL_UPDATE_DATABASE_STATE',
            agent: 'TOOL_STATE_UPDATE',
            model: DETERMINISTIC_RULES_MODEL,
            deterministic: true,
            confidence: 1,
            complaintId: complaint.id,
            complaintToken: complaint.complaint_id,
            reasoning: `Autonomous DB state transition: ${fromStatus} -> ${toStatus}. ${remarks || ''}`.trim(),
            metadata: { fromStatus, toStatus, actorRole },
            tx,
          });
        } else {
          await tx.auditLog.create({
            data: {
              user_id: validActorId,
              action: 'TOOL_UPDATE_DATABASE_STATE',
              entity_type: 'Complaint',
              entity_id: complaint.id,
              old_values: JSON.stringify({ status: fromStatus }),
              new_values: JSON.stringify({ status: toStatus, remarks, actorRole }),
            },
          });
        }

        return { comp, historyId: hist.id };
      });

      if (!skipCitizenStatusEmail) {
        await EmailService.notifyCitizenStatusChange({
          complaintId: complaint.id,
          fromStatus,
          toStatus,
          historyId,
        }).catch(() => {});
      }

      const summary = `State changed directly in DB: ${fromStatus} -> ${toStatus}`;
      await persistToolLog({
        toolName: 'tool_update_database_state',
        complaintId: complaint.id,
        complaintToken: complaint.complaint_id,
        rootIncidentId: complaint.root_incident_id,
        actorId: validActorId,
        actorRole,
        status: 'SUCCESS',
        inputPayload: { complaintId: complaint.complaint_id, fromStatus, toStatus, remarks },
        outputPayload: { updatedId: updated.id, newStatus: updated.status, verified: true, summary },
        executionTimeMs: Date.now() - start,
        isSimulated: false,
        description: summary,
      });

      return { success: true, data: updated };
    } catch (err: any) {
      await persistToolLog({
        toolName: 'tool_update_database_state',
        complaintToken: complaintId,
        actorRole,
        status: 'FAILED',
        inputPayload: { complaintId, toStatus, remarks },
        outputPayload: { error: err.message, summary: `Failed DB update: ${err.message}` },
        errorMessage: err.message,
        executionTimeMs: Date.now() - start,
        isSimulated: false,
        description: `Failed DB state update: ${err.message}`,
      });
      return { success: false, error: err.message };
    }
  }

  /**
   * TOOL 2: tool_autonomous_assignment
   * Identifies responsible department, finds eligible available officers with lowest caseload,
   * prevents unauthorized or concurrent double-assignments, never invents officers.
   */
  static async toolAutonomousAssignment(params: {
    complaintId: string;
    targetDepartmentId?: string;
    targetOfficerId?: string;
    actorId?: string | null;
    actorRole?: string;
    reassign?: boolean;
    skipCitizenStatusEmail?: boolean;
    deferAssignmentEmail?: boolean;
  }): Promise<{
    success: boolean;
    data?: any;
    error?: string;
    pendingEmail?: {
      complaintId: string;
      departmentId: string;
      officerId?: string;
      assignmentId: string;
      mode: 'ASSIGN_OFFICER' | 'ASSIGN_DEPARTMENT';
      dedupeIfNewComplaintNotified: boolean;
    };
  }> {
    const start = Date.now();
    const {
      complaintId,
      targetDepartmentId,
      targetOfficerId,
      actorId = null,
      actorRole = 'AGENTIC_CONTROLLER',
      reassign = false,
      skipCitizenStatusEmail = false,
      deferAssignmentEmail = false,
    } = params;

    try {
      if (!ALLOWED_AGENT_MUTATION_ROLES.includes(actorRole)) {
        throw new Error(`Unauthorized role '${actorRole}' for officer assignment.`);
      }
      if (
        actorRole !== 'AGENTIC_CONTROLLER' &&
        !hasPermission(actorRole, 'COMPLAINT_ASSIGN')
      ) {
        throw new Error(`Role '${actorRole}' lacks COMPLAINT_ASSIGN permission.`);
      }

      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: complaintId }, { complaint_id: complaintId }] },
        include: { department: true },
      });
      if (!complaint) {
        throw new Error(`Complaint #${complaintId} not found.`);
      }

      if (['CLOSED', 'CANCELLED_WITH_REASON'].includes(complaint.status)) {
        throw new Error(`Cannot assign officer to terminal complaint in status '${complaint.status}'.`);
      }

      if (complaint.assigned_officer_id && !reassign) {
        const existingOfficer = await prisma.officer.findUnique({
          where: { id: complaint.assigned_officer_id },
          include: { user: true },
        });
        if (existingOfficer) {
          throw new Error(
            `Complaint #${complaint.complaint_id} is already assigned to ${existingOfficer.user.name} (${existingOfficer.designation}).`
          );
        }
      }

      const deptId = targetDepartmentId || complaint.department_id;
      const deptExists = await prisma.department.findUnique({ where: { id: deptId } });
      if (!deptExists || !deptExists.is_active) {
        throw new Error(`Department '${deptId}' is missing or inactive.`);
      }

      let selectedOfficer = null;
      if (targetOfficerId) {
        const cand = await prisma.officer.findUnique({
          where: { id: targetOfficerId },
          include: { user: true },
        });
        if (!cand || !cand.is_available) {
          throw new Error(`Requested officer '${targetOfficerId}' is unavailable or inactive.`);
        }
        selectedOfficer = cand;
      } else {
        const departmentOfficers = await prisma.officer.findMany({
          where: { department_id: deptId, is_available: true },
          include: {
            user: true,
            _count: {
              select: {
                complaints: { where: { status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON'] } } },
              },
            },
          },
          orderBy: { created_at: 'asc' },
        });

        const primaryEmail = (deptExists.officer_email || '').trim().toLowerCase();
        const deptEmailConfigured = Boolean(primaryEmail);

        // Eligible officer for AI Automatic Assignment:
        // Always assigns an active department officer automatically so Stage 2 proceeds without manual blocking.
        // Sensitive / identity-protected cases prefer Supervisor / Senior Officer first (keeping status HUMAN_REVIEW_REQUIRED).
        const isSensitiveCase = Boolean(complaint.sensitive_flag || complaint.identity_protection_flag);
        const seniorOrSupervisor = departmentOfficers.filter(
          (o) => o.user && ['DEPARTMENT_SUPERVISOR', 'SENIOR_OFFICER'].includes(o.user.role)
        );
        const fieldOrSupervisor = departmentOfficers.filter(
          (o) => o.user && ['FIELD_OFFICER', 'DEPARTMENT_SUPERVISOR'].includes(o.user.role)
        );
        const configuredMatches = fieldOrSupervisor.filter((o) => {
          const offEmail = (o.configured_email || o.user?.email || '').trim().toLowerCase();
          return (deptEmailConfigured && offEmail === primaryEmail) || Boolean(o.configured_email?.trim());
        });
        const seniorFallback = departmentOfficers.filter((o) => o.user && o.user.role === 'SENIOR_OFFICER');
        const eligibleOfficers = isSensitiveCase
          ? seniorOrSupervisor.length > 0
            ? seniorOrSupervisor
            : fieldOrSupervisor.length > 0
            ? fieldOrSupervisor
            : departmentOfficers
          : configuredMatches.length > 0
          ? configuredMatches
          : fieldOrSupervisor.length > 0
          ? fieldOrSupervisor
          : seniorFallback.length > 0
          ? seniorFallback
          : departmentOfficers;

        if (eligibleOfficers.length === 0 && deptEmailConfigured) {
          // Department has an admin-configured officer email (e.g. ELE, SWM, GENERAL) even without a matching Officer row.
          // Assign directly at the department-officer level, pass Stage 2 immediately, and send the department email.
          let deptAssignerId: string | null = null;
          if (actorId) {
            const u = await prisma.user.findUnique({ where: { id: actorId }, select: { id: true } });
            deptAssignerId = u?.id || null;
          }
          if (!deptAssignerId) {
            const fallbackAdmin = await prisma.user.findFirst({
              where: { role: { in: ['DEPARTMENT_SUPERVISOR', 'ADMIN'] } },
              select: { id: true },
            });
            deptAssignerId = fallbackAdmin?.id || null;
          }

          const deptOfficerLabel = deptExists.officer_name?.trim() || deptExists.officer_email!.trim();
          const deptNextStatus =
            ['REGISTERED', 'TRIAGED'].includes(complaint.status) ||
            (!complaint.sensitive_flag && complaint.status === 'HUMAN_REVIEW_REQUIRED')
              ? 'ASSIGNED'
              : complaint.status;
          const deptChanged = deptId !== complaint.department_id;
          const priorAssignCount =
            !deptChanged && complaint.assigned_officer_id === null
              ? await prisma.complaintAssignment.count({ where: { complaint_id: complaint.id } })
              : 0;
          const isFirstDeptAssign = !deptChanged && complaint.assigned_officer_id === null && priorAssignCount === 0;
          const deptAssignKey = `DEPT_${deptId}_${complaint.id}`;

          const deptUpdated = await prisma.$transaction(async (tx) => {
            if (!reassign) {
              const claimed = await tx.complaint.updateMany({
                where: { id: complaint.id, assigned_officer_id: null },
                data: {
                  department_id: deptId,
                  needs_officer: false,
                  status: deptNextStatus,
                  updated_at: new Date(),
                },
              });
              if (claimed.count === 0) {
                throw new Error(
                  `Concurrent assignment conflict: Complaint #${complaint.complaint_id} was already assigned.`
                );
              }
            } else {
              await tx.complaint.update({
                where: { id: complaint.id },
                data: {
                  department_id: deptId,
                  needs_officer: false,
                  status: deptNextStatus,
                  updated_at: new Date(),
                },
              });
            }

            let assignHistId: string | null = null;
            if (deptNextStatus !== complaint.status) {
              const histRow = await tx.complaintStatusHistory.create({
                data: {
                  complaint_id: complaint.id,
                  from_status: complaint.status,
                  to_status: deptNextStatus,
                  changed_by_id: deptAssignerId,
                  remarks: `Autonomously assigned to ${deptExists.name} Officer (${deptOfficerLabel})`,
                },
              });
              assignHistId = histRow.id;
            }

            await WorkProgressService.syncStageDirect(tx, {
              complaintId: complaint.id,
              stageNumber: 2,
              toStatus: 'COMPLETED',
              actorId: deptAssignerId,
              actorName: 'JanSahayak AI',
              actorRole,
              responsibleOfficerId: null,
              responsibleName: deptOfficerLabel,
              remark: `Department: ${deptExists.name} (${deptExists.code}) | Method: AI Automatic (Department Officer Email)`,
              reason: 'AI Automatic (Department Officer)',
            });

            await tx.complaintEvent.create({
              data: {
                complaint_id: complaint.id,
                event_type: 'TOOL_AUTONOMOUS_ASSIGNMENT',
                actor_id: deptAssignerId,
                actor_role: actorRole,
                payload_json: JSON.stringify({
                  departmentId: deptId,
                  departmentCode: deptExists.code,
                  officerName: deptOfficerLabel,
                  assignmentLevel: 'DEPARTMENT_OFFICER_EMAIL',
                }),
                description: `[AGENTIC TOOL: tool_autonomous_assignment] Assigned directly to ${deptExists.name} officer (${deptOfficerLabel}).`,
              },
            });

            await recordAiSystemAudit({
              action: 'TOOL_AUTONOMOUS_ASSIGNMENT',
              agent: 'TOOL_ASSIGNMENT',
              model: DETERMINISTIC_RULES_MODEL,
              deterministic: true,
              confidence: 1,
              complaintId: complaint.id,
              complaintToken: complaint.complaint_id,
              reasoning: `Direct department-officer assignment in '${deptExists.name}' (${deptExists.code}) via admin-configured department email; nextStatus=${deptNextStatus}.`,
              metadata: {
                department_code: deptExists.code,
                assignment_level: 'DEPARTMENT_OFFICER_EMAIL',
                status: deptNextStatus,
              },
              tx,
            });

            const latestComp = await tx.complaint.findUnique({
              where: { id: complaint.id },
              include: { department: true, assigned_officer: { include: { user: true } } },
            });
            return { complaint: latestComp, assignHistId };
          });

          const deptSummary = `Assigned directly to ${deptExists.name} (${deptOfficerLabel})`;
          await persistToolLog({
            toolName: 'tool_autonomous_assignment',
            complaintId: complaint.id,
            complaintToken: complaint.complaint_id,
            rootIncidentId: complaint.root_incident_id,
            actorId: deptAssignerId,
            actorRole,
            status: 'SUCCESS',
            inputPayload: { complaintId: complaint.complaint_id, deptId },
            outputPayload: {
              officerName: deptOfficerLabel,
              department: deptExists.name,
              assignmentLevel: 'DEPARTMENT_OFFICER_EMAIL',
              newStatus: deptNextStatus,
              summary: deptSummary,
            },
            executionTimeMs: Date.now() - start,
            isSimulated: false,
            description: deptSummary,
          });

          const deptEmailParams = {
            complaintId: complaint.id,
            departmentId: deptId,
            assignmentId: deptAssignKey,
            mode: 'ASSIGN_DEPARTMENT' as const,
            dedupeIfNewComplaintNotified: !reassign,
          };

          if (!deferAssignmentEmail) {
            await EmailService.notifyAssignment(deptEmailParams).catch(() => {});
          }

          await EmailService.notifyCitizenStatusChange({
            complaintId: complaint.id,
            fromStatus: complaint.status,
            toStatus: deptNextStatus,
            historyId: deptUpdated.assignHistId || deptAssignKey,
            departmentChanged: deptChanged,
            firstAssignment: isFirstDeptAssign,
            targetDepartmentId: deptId,
            targetDepartmentName: deptExists.name,
            skipDuringCreation: skipCitizenStatusEmail,
          }).catch(() => {});

          return {
            success: true,
            data: deptUpdated.complaint,
            ...(deferAssignmentEmail ? { pendingEmail: deptEmailParams } : {}),
          };
        }

        if (eligibleOfficers.length === 0) {
          // Keep unassigned ("Pending Assignment"), flag needs_officer, and notify Admin
          await prisma.$transaction(async (tx) => {
            await tx.complaint.update({
              where: { id: complaint.id },
              data: { needs_officer: true },
            });
            const adminUsers = await tx.user.findMany({
              where: { role: 'ADMIN' },
              select: { id: true },
              take: 5,
            });
            if (adminUsers.length > 0) {
              await tx.notification.createMany({
                data: adminUsers.map((a) => ({
                  user_id: a.id,
                  complaint_id: complaint.id,
                  channel: 'IN_APP',
                  title: `Pending Assignment: #${complaint.complaint_id}`,
                  message: `No active officer is configured for ${deptExists.name} (${deptExists.code}). Please assign an officer manually.`,
                })),
              });
            }
            await tx.complaintEvent.create({
              data: {
                complaint_id: complaint.id,
                event_type: 'PENDING_OFFICER_ASSIGNMENT',
                actor_role: 'AI_SYSTEM',
                description: `No active officer available for ${deptExists.name} (${deptExists.code}); kept as Pending Assignment.`,
              },
            });
          });
          throw new Error(
            `No active officer configured for '${deptExists.name}' (${deptExists.code}). Kept as Pending Assignment.`
          );
        }

        eligibleOfficers.sort((a, b) => a._count.complaints - b._count.complaints);
        const primaryOfficer = deptEmailConfigured
          ? eligibleOfficers.find(
              (o) => (o.configured_email || o.user?.email || '').trim().toLowerCase() === primaryEmail
            )
          : null;
        selectedOfficer = primaryOfficer || eligibleOfficers[0];
      }

      // Resolve valid assigner User ID (prefer actorId, else department supervisor, else senior officer)
      let assignerUserId: string | null = null;
      if (actorId) {
        const u = await prisma.user.findUnique({ where: { id: actorId }, select: { id: true } });
        assignerUserId = u?.id || null;
      }
      if (!assignerUserId) {
        const candidates = await prisma.user.findMany({
          where: { role: { in: ['DEPARTMENT_SUPERVISOR', 'ADMIN'] } },
          select: { id: true, role: true, department_id: true },
        });
        const sup =
          candidates.find((u) => u.role === 'DEPARTMENT_SUPERVISOR' && u.department_id === deptId) ||
          candidates.find((u) => u.role === 'DEPARTMENT_SUPERVISOR') ||
          candidates.find((u) => u.role === 'ADMIN');
        assignerUserId = sup?.id || selectedOfficer.user_id;
      }

      const nextStatus =
        ['REGISTERED', 'TRIAGED'].includes(complaint.status) ||
        (!complaint.sensitive_flag && complaint.status === 'HUMAN_REVIEW_REQUIRED')
          ? 'ASSIGNED'
          : complaint.status;

      const deptChanged = deptId !== complaint.department_id;
      const priorAssignCount =
        !deptChanged && complaint.assigned_officer_id === null
          ? await prisma.complaintAssignment.count({ where: { complaint_id: complaint.id } })
          : 0;
      const isFirstAssignment = !deptChanged && complaint.assigned_officer_id === null && priorAssignCount === 0;

      const updated = await prisma.$transaction(async (tx) => {
        // Atomic guard against concurrent assignment race when !reassign
        if (!reassign) {
          const claimed = await tx.complaint.updateMany({
            where: { id: complaint.id, assigned_officer_id: null },
            data: {
              department_id: deptId,
              assigned_officer_id: selectedOfficer!.id,
              needs_officer: false,
              status: nextStatus,
              updated_at: new Date(),
            },
          });
          if (claimed.count === 0) {
            throw new Error(`Concurrent assignment conflict: Complaint #${complaint.complaint_id} was already assigned.`);
          }
        } else {
          await tx.complaint.update({
            where: { id: complaint.id },
            data: {
              department_id: deptId,
              assigned_officer_id: selectedOfficer!.id,
              needs_officer: false,
              status: nextStatus,
              updated_at: new Date(),
            },
          });
        }

        const createdAssignment = await tx.complaintAssignment.create({
          data: {
            complaint_id: complaint.id,
            assigned_to_user_id: selectedOfficer!.user_id,
            assigned_by_user_id: assignerUserId!,
            role: selectedOfficer!.designation,
            notes: `Autonomous workload-balanced assignment (${actorRole}): ${selectedOfficer!.user.name}`,
          },
        });

        let assignHistId: string | null = null;
        if (nextStatus !== complaint.status) {
          const histRow = await tx.complaintStatusHistory.create({
            data: {
              complaint_id: complaint.id,
              from_status: complaint.status,
              to_status: nextStatus,
              changed_by_id: assignerUserId,
              remarks: `Autonomously assigned to ${selectedOfficer!.user.name} (${selectedOfficer!.designation})`,
            },
          });
          assignHistId = histRow.id;
        }

        await WorkProgressService.syncStageDirect(tx, {
          complaintId: complaint.id,
          stageNumber: 2,
          toStatus: 'COMPLETED',
          actorId: assignerUserId,
          actorName: 'JanSahayak AI',
          actorRole,
          responsibleOfficerId: selectedOfficer!.id,
          responsibleName: selectedOfficer!.user.name,
          remark: `Department: ${deptExists.name} (${deptExists.code}) | Method: AI Automatic`,
          reason: 'AI Automatic',
        });

        await tx.complaintEvent.create({
          data: {
            complaint_id: complaint.id,
            event_type: 'TOOL_AUTONOMOUS_ASSIGNMENT',
            actor_id: assignerUserId,
            actor_role: actorRole,
            payload_json: JSON.stringify({
              departmentId: deptId,
              officerId: selectedOfficer!.id,
              officerName: selectedOfficer!.user.name,
              designation: selectedOfficer!.designation,
            }),
            description: `[AGENTIC TOOL: tool_autonomous_assignment] Allocated to ${selectedOfficer!.user.name} (${selectedOfficer!.designation}).`,
          },
        });

        await recordAiSystemAudit({
          action: 'TOOL_AUTONOMOUS_ASSIGNMENT',
          agent: 'TOOL_ASSIGNMENT',
          model: DETERMINISTIC_RULES_MODEL,
          deterministic: true,
          confidence: 1,
          complaintId: complaint.id,
          complaintToken: complaint.complaint_id,
          reasoning: `Lowest-caseload assignment in '${deptExists.name}' (${deptExists.code}): role=${selectedOfficer!.designation}, badge=${selectedOfficer!.badge_no}, nextStatus=${nextStatus}.`,
          metadata: {
            officer_id: selectedOfficer!.id,
            department_code: deptExists.code,
            status: nextStatus,
          },
          tx,
        });

        const latestComp = await tx.complaint.findUnique({
          where: { id: complaint.id },
          include: { department: true, assigned_officer: { include: { user: true } } },
        });
        return { complaint: latestComp, assignmentId: createdAssignment.id, assignHistId };
      });

      const summary = `Assigned to ${selectedOfficer.user.name} (${selectedOfficer.designation})`;
      await persistToolLog({
        toolName: 'tool_autonomous_assignment',
        complaintId: complaint.id,
        complaintToken: complaint.complaint_id,
        rootIncidentId: complaint.root_incident_id,
        actorId: assignerUserId,
        actorRole,
        status: 'SUCCESS',
        inputPayload: { complaintId: complaint.complaint_id, deptId },
        outputPayload: {
          officerName: selectedOfficer.user.name,
          designation: selectedOfficer.designation,
          badge: selectedOfficer.badge_no,
          employeeId: selectedOfficer.employee_id,
          department: deptExists.name,
          newStatus: nextStatus,
          summary,
        },
        executionTimeMs: Date.now() - start,
        isSimulated: false,
        description: summary,
      });

      const assignmentEmailParams = {
        complaintId: complaint.id,
        departmentId: deptId,
        officerId: selectedOfficer.id,
        assignmentId: updated.assignmentId,
        mode: 'ASSIGN_OFFICER' as const,
        dedupeIfNewComplaintNotified: !reassign,
      };

      if (!deferAssignmentEmail) {
        await EmailService.notifyAssignment(assignmentEmailParams).catch(() => {});
      }

      await EmailService.notifyCitizenStatusChange({
        complaintId: complaint.id,
        fromStatus: complaint.status,
        toStatus: nextStatus,
        historyId: updated.assignHistId || updated.assignmentId,
        departmentChanged: deptChanged,
        firstAssignment: isFirstAssignment,
        targetDepartmentId: deptId,
        targetDepartmentName: deptExists.name,
        skipDuringCreation: skipCitizenStatusEmail,
      }).catch(() => {});

      return {
        success: true,
        data: updated.complaint,
        ...(deferAssignmentEmail ? { pendingEmail: assignmentEmailParams } : {}),
      };
    } catch (err: any) {
      await persistToolLog({
        toolName: 'tool_autonomous_assignment',
        complaintToken: complaintId,
        actorRole,
        status: 'FAILED',
        inputPayload: { complaintId, targetDepartmentId, targetOfficerId },
        outputPayload: { error: err.message, summary: `Assignment failed: ${err.message}` },
        errorMessage: err.message,
        executionTimeMs: Date.now() - start,
        isSimulated: false,
        description: `Failed autonomous assignment: ${err.message}`,
      });
      return { success: false, error: err.message };
    }
  }

  /**
   * TOOL 3: tool_dispatch_webhook
   * Dispatches structured JSON payload to n8n / Zapier / Mock webhook.
   * Implements retries, timeout, secret protection, idempotency, and honest simulated status.
   */
  static async toolDispatchWebhook(params: {
    complaintId: string;
    eventType?: string;
    webhookTarget?: 'mock' | 'n8n' | 'zapier';
    idempotencyKey?: string;
    simulateFailure?: boolean;
    customPayload?: Record<string, any>;
  }): Promise<{ success: boolean; simulated?: boolean; data?: any; error?: string }> {
    const start = Date.now();
    const {
      complaintId,
      eventType = 'GRIEVANCE_AUTOMATION_TRIGGER',
      webhookTarget = 'mock',
      idempotencyKey,
      simulateFailure = false,
      customPayload = {},
    } = params;

    try {
      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: complaintId }, { complaint_id: complaintId }] },
        include: {
          department: true,
          root_incident: true,
          assigned_officer: { include: { user: true } },
        },
      });

      if (!complaint) {
        throw new Error(`Complaint #${complaintId} not found.`);
      }

      const effectiveKey =
        idempotencyKey || `WH:${complaint.id}:${eventType}:${webhookTarget}`;

      // Prevent duplicate webhook dispatch for the same idempotency key
      const existingDup = await prisma.agentToolExecutionLog.findUnique({
        where: { idempotency_key: effectiveKey },
      });
      if (existingDup && existingDup.status !== 'FAILED') {
        let parsedOut = {};
        try {
          parsedOut = existingDup.output_payload ? JSON.parse(existingDup.output_payload) : {};
        } catch {}
        return {
          success: true,
          simulated: existingDup.is_simulated,
          data: { deduplicated: true, ...parsedOut },
        };
      }

      const deptCodeToDirId: Record<string, string> = {
        PWD: 'D001',
        WTR: 'D002',
        SAN: 'D003',
        SWM: 'D003',
        ELE: 'D005',
      };
      const dirId = deptCodeToDirId[complaint.department.code || ''] || 'D020';
      const [directDeptDir, mappedDeptDir, catMaster] = await Promise.all([
        prisma.departmentDirectory.findUnique({ where: { department_id: complaint.department_id } }),
        prisma.departmentDirectory.findUnique({ where: { department_id: dirId } }),
        prisma.grievanceCategoryMaster.findFirst({
          where: { responsible_department_id: dirId },
        }),
      ]);
      const deptDir = directDeptDir || mappedDeptDir;

      const webhookId = deptDir?.mock_webhook_id || `MOCK-WEBHOOK-${complaint.department.code || 'DEPT'}`;
      const eventRefId = `EVT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

      // Check real external webhook URL in env without ever exposing secrets
      const externalUrl =
        webhookTarget === 'n8n'
          ? process.env.N8N_WEBHOOK_URL
          : webhookTarget === 'zapier'
          ? process.env.ZAPIER_WEBHOOK_URL
          : undefined;

      const isExternalConfigured = Boolean(externalUrl && /^https?:\/\//i.test(externalUrl) && !simulateFailure);

      const payload = {
        event_reference_id: eventRefId,
        webhook_id: webhookId,
        event: eventType,
        target_platform: webhookTarget.toUpperCase(),
        timestamp: new Date().toISOString(),
        data: {
          complaint_id: complaint.complaint_id,
          root_incident_id: complaint.root_incident_id,
          root_incident_code: complaint.root_incident?.incident_code || null,
          category: complaint.category,
          subcategory: complaint.subcategory,
          location: complaint.location,
          urgency: complaint.urgency,
          priority: complaint.priority,
          status: complaint.status,
          department: complaint.department.name,
          assigned_officer: complaint.assigned_officer?.user?.name || 'Pending Allocation',
          sla_deadline: complaint.sla_deadline,
        },
        metadata: {
          is_synthetic_demo: true,
          datasheet_department_id: deptDir?.department_id || dirId,
          datasheet_department_name: deptDir?.department_name || complaint.department.name,
          datasheet_contact_email_demo: deptDir?.contact_email_demo || 'demo-grievance@example.invalid',
          datasheet_default_assignee: catMaster?.default_assignee || 'Duty Officer (Demo)',
          security_rule: 'Non-operational mock payload recorded safely for workflow evaluation.',
        },
        ...customPayload,
      };

      if (simulateFailure) {
        throw new Error(`Simulated webhook endpoint timeout for ${webhookTarget.toUpperCase()} (${webhookId}).`);
      }

      let isSimulated = true;
      let statusCode = 200;
      let statusText = 'SIMULATED_MOCK_ACK';
      let endpointDisplay = `mock://internal/${webhookId}`;

      if (isExternalConfigured && externalUrl) {
        endpointDisplay = redactWebhookUrl(externalUrl);
        let delivered = false;
        let lastErr = '';
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (process.env.WEBHOOK_SECRET) {
          headers['X-JanSahayak-Signature'] = crypto
            .createHmac('sha256', process.env.WEBHOOK_SECRET)
            .update(JSON.stringify(payload))
            .digest('hex');
        }

        // Up to 2 attempts with 5s timeout
        for (let attempt = 1; attempt <= 2; attempt++) {
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 5000);
            const res = await fetch(externalUrl, {
              method: 'POST',
              headers,
              body: JSON.stringify(payload),
              signal: controller.signal,
            });
            clearTimeout(timer);
            statusCode = res.status;
            statusText = res.statusText || `HTTP_${res.status}`;
            if (res.ok) {
              delivered = true;
              isSimulated = false;
              break;
            }
            lastErr = `External endpoint responded HTTP ${res.status}`;
          } catch (fetchErr: any) {
            lastErr = fetchErr?.message || 'Network error';
          }
          if (attempt < 2) await new Promise((r) => setTimeout(r, 300));
        }

        if (!delivered) {
          throw new Error(`External ${webhookTarget.toUpperCase()} webhook failed: ${lastErr}`);
        }
      }

      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: isSimulated ? 'MOCK_WEBHOOK_DISPATCHED' : 'EXTERNAL_WEBHOOK_DISPATCHED',
          actor_role: 'WEBHOOK_AUTOMATION_GATEWAY',
          payload_json: JSON.stringify({
            event_reference_id: eventRefId,
            event: eventType,
            idempotency_key: effectiveKey,
            webhook_id: webhookId,
            target_platform: webhookTarget.toUpperCase(),
            simulated: isSimulated,
            status_code: statusCode,
          }),
          description: isSimulated
            ? `[SIMULATED WEBHOOK] Recorded non-operational ${eventType} via ${webhookTarget.toUpperCase()} (${webhookId}, ref ${eventRefId}).`
            : `[EXTERNAL WEBHOOK] Delivered ${eventType} to ${webhookTarget.toUpperCase()} (${endpointDisplay}, ref ${eventRefId}).`,
        },
      });

      const summary = isSimulated
        ? `Simulated ${webhookTarget.toUpperCase()} webhook for ${eventType} (${webhookId}) [MOCK]`
        : `Delivered to external ${webhookTarget.toUpperCase()} webhook for ${eventType} (${endpointDisplay})`;

      const outputPayload = {
        eventReferenceId: eventRefId,
        eventType,
        idempotencyKey: effectiveKey,
        webhookId,
        endpoint: endpointDisplay,
        statusCode,
        statusText,
        simulated: isSimulated,
        payloadSnippet: payload.data,
        summary,
      };

      await persistToolLog({
        toolName: 'tool_dispatch_webhook',
        complaintId: complaint.id,
        complaintToken: complaint.complaint_id,
        rootIncidentId: complaint.root_incident_id,
        status: isSimulated ? 'SIMULATED' : 'SUCCESS',
        idempotencyKey: effectiveKey,
        inputPayload: { complaintToken: complaint.complaint_id, webhookTarget, eventType, webhookId },
        outputPayload,
        executionTimeMs: Date.now() - start,
        isSimulated,
        description: summary,
      });

      await recordAiSystemAudit({
        action: 'TOOL_DISPATCH_WEBHOOK',
        agent: 'TOOL_WEBHOOK',
        model: DETERMINISTIC_RULES_MODEL,
        deterministic: true,
        confidence: 1,
        complaintId: complaint.id,
        complaintToken: complaint.complaint_id,
        reasoning: `${isSimulated ? '[SIMULATED]' : '[EXTERNAL]'} Webhook dispatched for event '${eventType}' via ${webhookTarget.toUpperCase()} (${webhookId}, ref=${eventRefId}).`,
        metadata: { eventType, webhookTarget, webhookId, simulated: isSimulated, statusCode },
      });

      return { success: true, simulated: isSimulated, data: { webhookId, eventRefId, payload, simulated: isSimulated } };
    } catch (err: any) {
      await persistToolLog({
        toolName: 'tool_dispatch_webhook',
        complaintToken: complaintId,
        status: 'FAILED',
        inputPayload: { complaintId, eventType, webhookTarget },
        outputPayload: { error: err.message, summary: `Webhook failed: ${err.message}` },
        errorMessage: err.message,
        executionTimeMs: Date.now() - start,
        isSimulated: true,
        description: `Failed webhook dispatch: ${err.message}`,
      });
      return { success: false, error: err.message };
    }
  }

  /**
   * Builds localized notification templates in English, Marathi, and Hindi.
   */
  private static renderNotificationTemplate(params: {
    eventType: LifecycleNotificationEvent;
    token: string;
    status: string;
    deptName: string;
    location: string;
    language: string;
    sensitive: boolean;
    customMessage?: string;
  }): { title: string; message: string } {
    const { eventType, token, status, deptName, location, language, sensitive, customMessage } = params;
    const safeLocation = sensitive ? 'Protected Location (Masked)' : location;

    if (customMessage) {
      return { title: `Grievance #${token} Update`, message: customMessage };
    }

    const lang = ['en', 'hi', 'mr'].includes(language) ? language : 'mr';
    const eventLabels: Record<LifecycleNotificationEvent, { en: string; mr: string; hi: string }> = {
      COMPLAINT_REGISTRATION: {
        en: 'Registered',
        mr: 'नोंदणीकृत',
        hi: 'पंजीकृत',
      },
      COMPLAINT_ASSIGNMENT: {
        en: 'Department Assigned',
        mr: 'विभाग नियुक्त',
        hi: 'विभाग आवंटित',
      },
      OFFICER_ASSIGNMENT: {
        en: 'Officer Assigned',
        mr: 'अधिकारी नियुक्त',
        hi: 'अधिकारी नियुक्त',
      },
      INSPECTION_UPDATE: {
        en: 'Field Inspection Update',
        mr: 'स्थळ पाहणी अद्यतन',
        hi: 'स्थल निरीक्षण अपडेट',
      },
      APPROVAL_DECISION: {
        en: 'Sanction Approval Decision',
        mr: 'मंजुरी निर्णय',
        hi: 'स्वीकृति निर्णय',
      },
      SLA_RISK_ALERT: {
        en: 'SLA Risk Alert',
        mr: 'SLA जोखीम सूचना',
        hi: 'SLA जोखिम चेतावनी',
      },
      ESCALATION: {
        en: 'Escalated to Senior Officer',
        mr: 'वरिष्ठांकडे वर्ग',
        hi: 'वरिष्ठ अधिकारी को अग्रेषित',
      },
      RESOLUTION_REPORT: {
        en: 'Resolution Reported',
        mr: 'निवारण अहवाल सादर',
        hi: 'निवारण रिपोर्ट प्रस्तुत',
      },
      COMPLAINT_REOPENING: {
        en: 'Complaint Reopened',
        mr: 'तक्रार पुन्हा सुरू',
        hi: 'शिकायत पुनः खोली गई',
      },
      FINAL_CLOSURE: {
        en: 'Final Closure Confirmed',
        mr: 'अंतिम बंद',
        hi: 'अंतिम समापन',
      },
    };

    const label = eventLabels[eventType]?.[lang as 'en' | 'mr' | 'hi'] || eventType;

    if (lang === 'hi') {
      return {
        title: `#${token} • ${label}`,
        message: `जनसहाय्यक AI सूचना: आपकी शिकायत #${token} (${deptName}, ${safeLocation}) की स्थिति अब '${status}' है।`,
      };
    }
    if (lang === 'en') {
      return {
        title: `#${token} • ${label}`,
        message: `JanSahayak AI Update: Your grievance #${token} (${deptName}, ${safeLocation}) is now in status '${status}'.`,
      };
    }
    return {
      title: `#${token} • ${label}`,
      message: `जनसहाय्यक AI सूचना: आपली तक्रार #${token} (${deptName}, ${safeLocation}) सद्यस्थिती: '${status}'.`,
    };
  }

  /**
   * TOOL 4: tool_send_multichannel_notification
   * Dispatches Email / WhatsApp / SMS notifications with PII protection,
   * duplicate prevention, multilingual templates, and failure handling.
   */
  static async toolSendMultichannelNotification(params: {
    complaintId: string;
    channels?: Array<'WHATSAPP' | 'EMAIL' | 'SMS' | 'IN_APP'>;
    eventType?: LifecycleNotificationEvent;
    language?: string;
    customMessage?: string;
    idempotencyKey?: string;
    simulateFailure?: boolean;
  }): Promise<{ success: boolean; simulated?: boolean; data?: any; error?: string }> {
    const start = Date.now();
    const {
      complaintId,
      channels = ['WHATSAPP', 'EMAIL'],
      eventType = 'COMPLAINT_REGISTRATION',
      language,
      customMessage,
      idempotencyKey,
      simulateFailure = false,
    } = params;

    try {
      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: complaintId }, { complaint_id: complaintId }] },
        include: { citizen: true, department: true },
      });

      if (!complaint) {
        throw new Error(`Complaint #${complaintId} not found.`);
      }

      const effectiveKey =
        idempotencyKey || `NOTIF:${complaint.id}:${eventType}:${channels.slice().sort().join('+')}`;

      const existingDup = await prisma.agentToolExecutionLog.findUnique({
        where: { idempotency_key: effectiveKey },
      });
      if (existingDup && existingDup.status !== 'FAILED') {
        let parsedOut = {};
        try {
          parsedOut = existingDup.output_payload ? JSON.parse(existingDup.output_payload) : {};
        } catch {}
        return { success: true, simulated: existingDup.is_simulated, data: { deduplicated: true, ...parsedOut } };
      }

      const maskedPii = SecurityGuard.maskPii({
        name: complaint.citizen?.name,
        phone: complaint.citizen?.phone,
        email: complaint.citizen?.email,
      });

      const template = this.renderNotificationTemplate({
        eventType,
        token: complaint.complaint_id,
        status: complaint.status,
        deptName: complaint.department.name,
        location: complaint.location,
        language: language || complaint.language || 'mr',
        sensitive: complaint.sensitive_flag || complaint.identity_protection_flag,
        customMessage,
      });

      const dispatchedChannels: Record<string, any> = {};

      for (const ch of channels) {
        if (simulateFailure) {
          await prisma.notification.create({
            data: {
              user_id: complaint.citizen_id,
              complaint_id: complaint.id,
              title: `[${ch}] ${template.title}`,
              message: template.message,
              channel: ch,
              delivery_status: 'FAILED',
            },
          });
          throw new Error(`Simulated ${ch} gateway delivery failure.`);
        }

        const notif = await prisma.notification.create({
          data: {
            user_id: complaint.citizen_id,
            complaint_id: complaint.id,
            title: `[${ch}] ${template.title}`,
            message: template.message,
            channel: ch,
            delivery_status: ch === 'IN_APP' ? 'DELIVERED' : 'DELIVERED', // Explicitly flagged simulated in metadata
          },
        });

        dispatchedChannels[ch] = {
          recipient_masked:
            ch === 'EMAIL' ? maskedPii.maskedEmail : maskedPii.maskedPhone,
          deliveryStatus: ch === 'IN_APP' ? 'DELIVERED' : 'SIMULATED_DELIVERED',
          isSimulated: ch !== 'IN_APP',
          messageId: notif.id,
          sentAt: new Date().toISOString(),
          contentPreview: template.message.slice(0, 100),
        };
      }

      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'MULTICHANNEL_NOTIFICATION_DISPATCHED',
          actor_role: 'NOTIFICATION_DISPATCHER',
          payload_json: JSON.stringify({ eventType, channels: dispatchedChannels }),
          description: `[AGENTIC TOOL: tool_send_multichannel_notification] Dispatched simulated ${channels.join(' & ')} alerts for ${eventType}.`,
        },
      });

      const summary = `Delivered simulated ${channels.join(' & ')} notification (${eventType})`;
      await persistToolLog({
        toolName: 'tool_send_multichannel_notification',
        complaintId: complaint.id,
        complaintToken: complaint.complaint_id,
        rootIncidentId: complaint.root_incident_id,
        status: 'SIMULATED',
        idempotencyKey: effectiveKey,
        inputPayload: { complaintToken: complaint.complaint_id, channels, eventType },
        outputPayload: { channels: dispatchedChannels, summary },
        executionTimeMs: Date.now() - start,
        isSimulated: true,
        description: summary,
      });

      await recordAiSystemAudit({
        action: 'TOOL_SEND_NOTIFICATION',
        agent: 'TOOL_NOTIFICATION',
        model: DETERMINISTIC_RULES_MODEL,
        deterministic: true,
        confidence: 1,
        complaintId: complaint.id,
        complaintToken: complaint.complaint_id,
        reasoning: `[SIMULATED] Dispatched notification across [${channels.join(', ')}] for lifecycle event '${eventType}' on #${complaint.complaint_id}.`,
        metadata: { eventType, channels, simulated: true },
      });

      return { success: true, simulated: true, data: dispatchedChannels };
    } catch (err: any) {
      await persistToolLog({
        toolName: 'tool_send_multichannel_notification',
        complaintToken: complaintId,
        status: 'FAILED',
        inputPayload: { complaintId, channels, eventType },
        outputPayload: { error: err.message, summary: `Notification failed: ${err.message}` },
        errorMessage: err.message,
        executionTimeMs: Date.now() - start,
        isSimulated: true,
        description: `Failed notification dispatch: ${err.message}`,
      });
      return { success: false, error: err.message };
    }
  }

  /**
   * MASTER PIPELINE: Executes all 4 agentic tools autonomously in sequence
   * while respecting Human Review & state-machine rules.
   */
  static async executeAutonomousBackendPipeline(
    complaintId: string,
    opts?: { skipCitizenStatusEmail?: boolean; deferAssignmentEmail?: boolean }
  ): Promise<{
    stateChange: any;
    assignment: any;
    webhook: any;
    notification: any;
  }> {
    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id: complaintId }, { complaint_id: complaintId }] },
    });

    let stateResult: any = { success: false, skipped: false };
    let assignmentResult: any = { success: false, skipped: false };

    if (complaint?.sensitive_flag || complaint?.identity_protection_flag) {
      if (complaint && complaint.status !== 'HUMAN_REVIEW_REQUIRED') {
        await this.toolUpdateDatabaseState({
          complaintId: complaint.id,
          toStatus: 'HUMAN_REVIEW_REQUIRED',
          remarks: 'Sensitive / identity-protected grievance flagged for Admin/Human Review while proceeding with automatic officer assignment.',
          skipCitizenStatusEmail: true,
        }).catch(() => {});
      }
      if (complaint) {
        const admins = await prisma.user.findMany({ where: { role: 'ADMIN' }, select: { id: true }, take: 5 });
        if (admins.length > 0) {
          await prisma.notification.createMany({
            data: admins.map((a) => ({
              user_id: a.id,
              complaint_id: complaint.id,
              channel: 'IN_APP',
              title: `Admin Review Required: #${complaint.complaint_id}`,
              message: 'Sensitive / identity-protected grievance auto-assigned at Stage 2; Human Review remains required before closure.',
            })),
          }).catch(() => {});
        }
      }
      // Proceed automatically with Stage 2 officer assignment (keeps status HUMAN_REVIEW_REQUIRED & PII masking active!)
      assignmentResult = await this.toolAutonomousAssignment({
        complaintId,
        skipCitizenStatusEmail: true,
        deferAssignmentEmail: opts?.deferAssignmentEmail,
      });
      stateResult = {
        success: true,
        skipped: true,
        reason: 'Sensitive Human Review Guard active (auto-assigned at Stage 2, closure remains gated)',
      };
    } else {
      if (complaint?.status === 'REGISTERED') {
        stateResult = await this.toolUpdateDatabaseState({
          complaintId,
          toStatus: 'TRIAGED',
          remarks: 'Autonomous triage executed via Agent 06 pipeline.',
          skipCitizenStatusEmail: true,
        });
      } else {
        stateResult = { success: true, skipped: true, currentStatus: complaint?.status };
      }

      assignmentResult = await this.toolAutonomousAssignment({
        complaintId,
        skipCitizenStatusEmail: opts?.skipCitizenStatusEmail,
        deferAssignmentEmail: opts?.deferAssignmentEmail,
      });

      if (
        !opts?.skipCitizenStatusEmail &&
        !assignmentResult?.success &&
        complaint?.status === 'REGISTERED' &&
        stateResult?.success
      ) {
        await EmailService.notifyCitizenStatusChange({
          complaintId: complaint.id,
          fromStatus: 'REGISTERED',
          toStatus: 'TRIAGED',
          historyId: `PIPELINE_TRIAGE_${complaint.id}`,
        }).catch(() => {});
      }
    }

    const [webhookResult, notificationResult] = await Promise.all([
      this.toolDispatchWebhook({
        complaintId,
        eventType:
          complaint?.status === 'HUMAN_REVIEW_REQUIRED'
            ? 'HUMAN_REVIEW_REQUIRED'
            : 'GRIEVANCE_TRIAGED_AND_ASSIGNED',
        webhookTarget: 'n8n',
      }),
      this.toolSendMultichannelNotification({
        complaintId,
        channels: ['WHATSAPP', 'EMAIL'],
        eventType: assignmentResult?.success ? 'OFFICER_ASSIGNMENT' : 'COMPLAINT_REGISTRATION',
      }),
    ]);

    return {
      stateChange: stateResult,
      assignment: assignmentResult,
      webhook: webhookResult,
      notification: notificationResult,
    };
  }
}
