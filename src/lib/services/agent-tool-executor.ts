// JanSahayak AI - Agentic Tools (Autonomous Backend Execution Engine)
// Fulfills Card 06: "Real-world Action (Tool Use)"
// Executes autonomous backend actions:
// 1. State changes directly in database (SQLite)
// 2. Autonomous assignment to designated department assignees
// 3. Webhook dispatches to external workflows (Mock / n8n / Zapier)
// 4. Real-time status updates via simulated channels (WhatsApp, Email, In-App)

import { prisma } from '@/lib/prisma';
import { validateStateTransition } from '@/lib/state-machine';
import { UserRole } from '@/lib/permissions';

export interface ToolExecutionLog {
  id: string;
  toolName: 'tool_update_database_state' | 'tool_autonomous_assignment' | 'tool_dispatch_webhook' | 'tool_send_multichannel_notification';
  status: 'SUCCESS' | 'FAILED' | 'PENDING';
  inputPayload: Record<string, any>;
  outputPayload: Record<string, any>;
  timestamp: string;
  executionTimeMs: number;
  description: string;
  complaintToken?: string;
  channel?: string;
}

// In-memory ring buffer of the most recent autonomous tool executions for the UI Console
const RECENT_TOOL_LOGS: ToolExecutionLog[] = [];
const MAX_LOGS = 100;

function recordToolLog(log: ToolExecutionLog) {
  RECENT_TOOL_LOGS.unshift(log);
  if (RECENT_TOOL_LOGS.length > MAX_LOGS) {
    RECENT_TOOL_LOGS.pop();
  }
}

export class AgentToolExecutor {
  /**
   * Retrieves all recent autonomous tool execution logs.
   */
  static getRecentLogs(limit = 30): ToolExecutionLog[] {
    return RECENT_TOOL_LOGS.slice(0, limit);
  }

  /**
   * TOOL 1: Executes State Changes directly in the database/backend
   */
  static async toolUpdateDatabaseState(params: {
    complaintId: string;
    toStatus: string;
    remarks?: string;
    actorId?: string;
    actorRole?: string;
  }): Promise<{ success: boolean; data?: any; error?: string }> {
    const start = Date.now();
    const { complaintId, toStatus, remarks, actorId = 'system-agent', actorRole = 'AGENTIC_CONTROLLER' } = params;

    try {
      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: complaintId }, { complaint_id: complaintId }] },
      });

      if (!complaint) {
        throw new Error(`Complaint #${complaintId} not found in database.`);
      }

      const fromStatus = complaint.status;

      // Validate transition via state-machine
      const transitionValidation = validateStateTransition(fromStatus, toStatus);
      if (!transitionValidation.isValid) {
        throw new Error(transitionValidation.error || `Invalid transition from ${fromStatus} to ${toStatus}`);
      }

      // Update Database Record
      const updated = await prisma.complaint.update({
        where: { id: complaint.id },
        data: {
          status: toStatus,
          updated_at: new Date(),
        },
      });

      // Write Status History
      await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: complaint.id,
          from_status: fromStatus,
          to_status: toStatus,
          changed_by_id: actorId,
          remarks: remarks || `Autonomous state transition executed by Agentic Tool: ${fromStatus} -> ${toStatus}`,
        },
      });

      // Record Audit Event
      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'TOOL_DATABASE_MUTATION',
          actor_role: actorRole,
          payload_json: JSON.stringify({ fromStatus, toStatus, remarks }),
          description: `[AGENTIC TOOL: tool_update_database_state] Transitioned #${complaint.complaint_id} to ${toStatus}.`,
        },
      });

      const log: ToolExecutionLog = {
        id: `tool-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        toolName: 'tool_update_database_state',
        status: 'SUCCESS',
        inputPayload: { complaintId, fromStatus, toStatus, remarks },
        outputPayload: { updatedId: updated.id, newStatus: updated.status, verified: true },
        timestamp: new Date().toISOString(),
        executionTimeMs: Date.now() - start,
        description: `State changed directly in SQLite DB: ${fromStatus} ➔ ${toStatus}`,
        complaintToken: complaint.complaint_id,
      };
      recordToolLog(log);

      return { success: true, data: updated };
    } catch (err: any) {
      const log: ToolExecutionLog = {
        id: `tool-err-${Date.now()}`,
        toolName: 'tool_update_database_state',
        status: 'FAILED',
        inputPayload: params,
        outputPayload: { error: err.message },
        timestamp: new Date().toISOString(),
        executionTimeMs: Date.now() - start,
        description: `Failed database state update: ${err.message}`,
      };
      recordToolLog(log);
      return { success: false, error: err.message };
    }
  }

  /**
   * TOOL 2: Autonomous Assignment to Designated Department & Assignee
   */
  static async toolAutonomousAssignment(params: {
    complaintId: string;
    targetDepartmentId?: string;
    targetOfficerId?: string;
  }): Promise<{ success: boolean; data?: any; error?: string }> {
    const start = Date.now();
    try {
      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: params.complaintId }, { complaint_id: params.complaintId }] },
        include: { department: true },
      });

      if (!complaint) {
        throw new Error(`Complaint #${params.complaintId} not found.`);
      }

      let deptId = params.targetDepartmentId || complaint.department_id;
      let selectedOfficer = null;

      // Find an available officer in this department
      if (params.targetOfficerId) {
        selectedOfficer = await prisma.officer.findUnique({
          where: { id: params.targetOfficerId },
          include: { user: true },
        });
      } else {
        // Query available officers in department with lowest active load
        const departmentOfficers = await prisma.officer.findMany({
          where: { department_id: deptId, is_available: true },
          include: {
            user: true,
            _count: { select: { complaints: { where: { status: { notIn: ['CLOSED'] } } } } },
          },
          orderBy: { created_at: 'asc' },
        });

        if (departmentOfficers.length > 0) {
          // Select officer with minimum active caseload
          departmentOfficers.sort((a, b) => a._count.complaints - b._count.complaints);
          selectedOfficer = departmentOfficers[0];
        } else {
          // Fallback to any active officer in system
          selectedOfficer = await prisma.officer.findFirst({
            include: { user: true },
          });
        }
      }

      if (!selectedOfficer) {
        throw new Error('No municipal officer available for autonomous assignment.');
      }

      // Execute assignment in database
      const updated = await prisma.complaint.update({
        where: { id: complaint.id },
        data: {
          department_id: deptId,
          assigned_officer_id: selectedOfficer.id,
          status: complaint.status === 'REGISTERED' ? 'TRIAGED' : complaint.status,
          updated_at: new Date(),
        },
        include: { department: true, assigned_officer: { include: { user: true } } },
      });

      // Create official assignment record
      await prisma.complaintAssignment.create({
        data: {
          complaint_id: complaint.id,
          assigned_to_user_id: selectedOfficer.user_id,
          assigned_by_user_id: selectedOfficer.user_id,
          role: 'AUTONOMOUS_WORKLOAD_BALANCER',
          notes: `Autonomous assignment by Agentic Tools: ${selectedOfficer.user.name} (${selectedOfficer.designation})`,
        },
      });

      // Write audit event
      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'TOOL_AUTONOMOUS_ASSIGNMENT',
          actor_role: 'AGENTIC_CONTROLLER',
          payload_json: JSON.stringify({
            departmentId: deptId,
            officerId: selectedOfficer.id,
            officerName: selectedOfficer.user.name,
            designation: selectedOfficer.designation,
          }),
          description: `[AGENTIC TOOL: tool_autonomous_assignment] Allocated to ${selectedOfficer.user.name} (${selectedOfficer.designation}).`,
        },
      });

      const log: ToolExecutionLog = {
        id: `tool-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        toolName: 'tool_autonomous_assignment',
        status: 'SUCCESS',
        inputPayload: { complaintId: complaint.complaint_id, deptId },
        outputPayload: {
          officerName: selectedOfficer.user.name,
          designation: selectedOfficer.designation,
          badge: selectedOfficer.badge_no,
          employeeId: selectedOfficer.employee_id,
          department: updated.department.name,
        },
        timestamp: new Date().toISOString(),
        executionTimeMs: Date.now() - start,
        description: `Autonomous assignment to ${selectedOfficer.user.name} (${selectedOfficer.designation})`,
        complaintToken: complaint.complaint_id,
      };
      recordToolLog(log);

      return { success: true, data: updated };
    } catch (err: any) {
      const log: ToolExecutionLog = {
        id: `tool-err-${Date.now()}`,
        toolName: 'tool_autonomous_assignment',
        status: 'FAILED',
        inputPayload: params,
        outputPayload: { error: err.message },
        timestamp: new Date().toISOString(),
        executionTimeMs: Date.now() - start,
        description: `Failed autonomous assignment: ${err.message}`,
      };
      recordToolLog(log);
      return { success: false, error: err.message };
    }
  }

  /**
   * TOOL 3: Dispatches Webhooks to trigger external workflows (mock / n8n / Zapier)
   */
  static async toolDispatchWebhook(params: {
    complaintId: string;
    eventType?: string;
    webhookTarget?: 'mock' | 'n8n' | 'zapier';
    customPayload?: Record<string, any>;
  }): Promise<{ success: boolean; data?: any; error?: string }> {
    const start = Date.now();
    const { complaintId, eventType = 'GRIEVANCE_AUTOMATION_TRIGGER', webhookTarget = 'mock', customPayload = {} } = params;

    try {
      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: complaintId }, { complaint_id: complaintId }] },
        include: { department: true, assigned_officer: { include: { user: true } } },
      });

      if (!complaint) {
        throw new Error(`Complaint #${complaintId} not found.`);
      }

      // Resolve DepartmentDirectory & GrievanceCategoryMaster from uploaded datasheet
      const deptCodeToDirId: Record<string, string> = {
        PWD: 'D001',
        WTR: 'D002',
        SAN: 'D003',
        SWM: 'D003',
        ELE: 'D005',
      };
      const dirId = deptCodeToDirId[complaint.department.code || ''] || 'D020';
      const [deptDir, catMaster] = await Promise.all([
        prisma.departmentDirectory.findUnique({ where: { department_id: dirId } }),
        prisma.grievanceCategoryMaster.findFirst({
          where: { responsible_department_id: dirId },
        }),
      ]);

      const webhookId = deptDir?.mock_webhook_id || `MOCK-WEBHOOK-${complaint.department.code || 'DEPT'}`;
      const webhookUrl =
        webhookTarget === 'n8n'
          ? `https://automation.nagarpalika.gov.in/webhook/n8n/${webhookId}`
          : webhookTarget === 'zapier'
          ? `https://hooks.zapier.com/hooks/catch/jansahayak/${webhookId}`
          : `https://mock-gateway.internal/webhooks/${webhookId}`;

      const payload = {
        webhook_id: webhookId,
        event: eventType,
        target_platform: webhookTarget.toUpperCase(),
        target_url: webhookUrl,
        timestamp: new Date().toISOString(),
        data: {
          complaint_id: complaint.complaint_id,
          category: complaint.category,
          subcategory: complaint.subcategory,
          description: complaint.description,
          location: complaint.location,
          urgency: complaint.urgency,
          priority: complaint.priority,
          status: complaint.status,
          department: complaint.department.name,
          assigned_officer: complaint.assigned_officer?.user?.name || 'Pending Allocation',
          sla_deadline: complaint.sla_deadline,
          live_track_url: `http://localhost:3000/citizen/complaints/${complaint.complaint_id}`,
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

      // Record in complaint events
      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'MOCK_WEBHOOK_DISPATCHED',
          actor_role: 'WEBHOOK_AUTOMATION_GATEWAY',
          payload_json: JSON.stringify(payload),
          description: `[AGENTIC TOOL: tool_dispatch_webhook] Dispatched workflow trigger to ${webhookTarget.toUpperCase()} Gateway (${webhookId}).`,
        },
      });

      const log: ToolExecutionLog = {
        id: `tool-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        toolName: 'tool_dispatch_webhook',
        status: 'SUCCESS',
        inputPayload: { complaintToken: complaint.complaint_id, webhookTarget, webhookId },
        outputPayload: {
          webhookUrl,
          statusCode: 200,
          statusText: 'MOCK_DELIVERED_ACK',
          payloadSnippet: payload.data,
        },
        timestamp: new Date().toISOString(),
        executionTimeMs: Date.now() - start,
        description: `Dispatched webhook trigger to ${webhookTarget.toUpperCase()} gateway (${webhookId})`,
        complaintToken: complaint.complaint_id,
      };
      recordToolLog(log);

      return { success: true, data: { webhookId, webhookUrl, payload } };
    } catch (err: any) {
      const log: ToolExecutionLog = {
        id: `tool-err-${Date.now()}`,
        toolName: 'tool_dispatch_webhook',
        status: 'FAILED',
        inputPayload: params,
        outputPayload: { error: err.message },
        timestamp: new Date().toISOString(),
        executionTimeMs: Date.now() - start,
        description: `Failed webhook dispatch: ${err.message}`,
      };
      recordToolLog(log);
      return { success: false, error: err.message };
    }
  }

  /**
   * TOOL 4: Delivers real-time status updates via simulated channels (WhatsApp, Email)
   */
  static async toolSendMultichannelNotification(params: {
    complaintId: string;
    channels?: Array<'WHATSAPP' | 'EMAIL' | 'SMS'>;
    customMessage?: string;
  }): Promise<{ success: boolean; data?: any; error?: string }> {
    const start = Date.now();
    const { complaintId, channels = ['WHATSAPP', 'EMAIL'], customMessage } = params;

    try {
      const complaint = await prisma.complaint.findFirst({
        where: { OR: [{ id: complaintId }, { complaint_id: complaintId }] },
        include: { citizen: true, department: true },
      });

      if (!complaint) {
        throw new Error(`Complaint #${complaintId} not found.`);
      }

      const recipientPhone = complaint.citizen?.phone || '+91 98220 11001';
      const recipientEmail = complaint.citizen?.email || 'citizen@jansahayak.gov.in';
      const token = complaint.complaint_id;

      const dispatchedChannels: Record<string, any> = {};

      for (const ch of channels) {
        let content = customMessage;
        if (!content) {
          if (ch === 'WHATSAPP') {
            content =
              `🏛️ *महाराष्ट्र शासन • JanSahayak AI*\n\n` +
              `नमस्ते! आपली तक्रार क्रमांक *#${token}* सिस्टीममध्ये दाखल झाली आहे.\n` +
              `• विभाग: *${complaint.department.name}*\n` +
              `• स्थिती: *${complaint.status}*\n` +
              `• स्थळ: ${complaint.location}\n\n` +
              `लाइव्ह ट्रॅक करा: http://localhost:3000/citizen/complaints/${token}`;
          } else {
            content =
              `Official Grievance Redressal Notice: Complaint #${token} is currently marked as ${complaint.status}. ` +
              `Department: ${complaint.department.name}. Location: ${complaint.location}.`;
          }
        }

        // Save notification in database
        const notif = await prisma.notification.create({
          data: {
            user_id: complaint.citizen_id,
            complaint_id: complaint.id,
            title: `[${ch}] Update on Grievance #${token}`,
            message: content,
            channel: ch,
            delivery_status: 'DELIVERED',
          },
        });

        dispatchedChannels[ch] = {
          recipient: ch === 'WHATSAPP' || ch === 'SMS' ? recipientPhone : recipientEmail,
          deliveryStatus: 'DELIVERED (SIMULATED)',
          messageId: notif.id,
          sentAt: new Date().toISOString(),
          contentPreview: content.slice(0, 80) + '...',
        };
      }

      // Write complaint event
      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'MULTICHANNEL_NOTIFICATION_DISPATCHED',
          actor_role: 'NOTIFICATION_DISPATCHER',
          payload_json: JSON.stringify(dispatchedChannels),
          description: `[AGENTIC TOOL: tool_send_multichannel_notification] Dispatched alerts to ${channels.join(' & ')}.`,
        },
      });

      const log: ToolExecutionLog = {
        id: `tool-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        toolName: 'tool_send_multichannel_notification',
        status: 'SUCCESS',
        inputPayload: { complaintToken: token, channels },
        outputPayload: dispatchedChannels,
        timestamp: new Date().toISOString(),
        executionTimeMs: Date.now() - start,
        description: `Delivered real-time status updates via simulated ${channels.join(' & ')}`,
        complaintToken: token,
        channel: channels.join(', '),
      };
      recordToolLog(log);

      return { success: true, data: dispatchedChannels };
    } catch (err: any) {
      const log: ToolExecutionLog = {
        id: `tool-err-${Date.now()}`,
        toolName: 'tool_send_multichannel_notification',
        status: 'FAILED',
        inputPayload: params,
        outputPayload: { error: err.message },
        timestamp: new Date().toISOString(),
        executionTimeMs: Date.now() - start,
        description: `Failed notification dispatch: ${err.message}`,
      };
      recordToolLog(log);
      return { success: false, error: err.message };
    }
  }

  /**
   * MASTER PIPELINE: Executes all 4 agentic tools autonomously in sequence.
   * Called automatically when a grievance is confirmed or transitioned.
   */
  static async executeAutonomousBackendPipeline(complaintId: string): Promise<{
    stateChange: any;
    assignment: any;
    webhook: any;
    notification: any;
  }> {
    // Step 1: Autonomous Assignment
    const assignmentResult = await this.toolAutonomousAssignment({ complaintId });

    // Step 2: Database State Update to TRIAGED
    const stateResult = await this.toolUpdateDatabaseState({
      complaintId,
      toStatus: 'TRIAGED',
      remarks: 'Autonomous triage executed via Agentic Tool pipeline.',
    });

    // Step 3: Dispatch External Webhook (mock/n8n/Zapier)
    const webhookResult = await this.toolDispatchWebhook({
      complaintId,
      eventType: 'GRIEVANCE_TRIAGED_AND_ASSIGNED',
      webhookTarget: 'n8n',
    });

    // Step 4: Multichannel Notification (WhatsApp + Email)
    const notificationResult = await this.toolSendMultichannelNotification({
      complaintId,
      channels: ['WHATSAPP', 'EMAIL'],
    });

    return {
      stateChange: stateResult,
      assignment: assignmentResult,
      webhook: webhookResult,
      notification: notificationResult,
    };
  }
}
