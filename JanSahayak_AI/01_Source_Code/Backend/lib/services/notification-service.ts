// JanSahayak AI - Notification Service & Channel Adapters
// Dispatches structured civic notifications across In-App, simulated SMS, and Email channels.
// Keeps an immutable record of every sent notification with recipient, complaint ID, channel, and delivery status.

import { prisma } from '@/lib/prisma';

export type NotificationTriggerEvent =
  | 'COMPLAINT_RECEIVED'
  | 'COMPLAINT_ASSIGNED'
  | 'MORE_INFORMATION_REQUIRED'
  | 'HUMAN_REVIEW_REQUIRED'
  | 'COMPLAINT_ESCALATED'
  | 'WORK_COMPLETED'
  | 'COMPLAINT_RESOLVED'
  | 'COMPLAINT_REOPENED';

export interface DispatchNotificationParams {
  userId: string;
  complaintId?: string;
  complaintToken?: string;
  event: NotificationTriggerEvent;
  customMessage?: string;
  channel?: 'IN_APP' | 'SMS' | 'EMAIL';
  phone?: string | null;
}

export class NotificationService {
  /**
   * Generates standard bilingual message content for civic notification events.
   */
  private static getEventMessage(
    event: NotificationTriggerEvent,
    token: string,
    customMessage?: string
  ): { title: string; message: string } {
    if (customMessage) {
      return {
        title: `Grievance #${token} Notification`,
        message: customMessage,
      };
    }

    switch (event) {
      case 'COMPLAINT_RECEIVED':
        return {
          title: `Grievance #${token} Registered • तक्रार नोंदवली`,
          message: `Your municipal grievance #${token} has been successfully registered under Maharashtra Citizen Charter. Real-time tracking is now active.`,
        };
      case 'COMPLAINT_ASSIGNED':
        return {
          title: `Officer Assigned • अधिकारी नियुक्त #${token}`,
          message: `A municipal field engineer / sanitary inspector has been allocated to inspect and resolve grievance #${token}.`,
        };
      case 'MORE_INFORMATION_REQUIRED':
        return {
          title: `Additional Information Needed • अधिक माहिती आवश्यक #${token}`,
          message: `The municipal desk operator requires additional landmark or photo clarification to progress grievance #${token}.`,
        };
      case 'HUMAN_REVIEW_REQUIRED':
        return {
          title: `Under Administrative Review • कक्ष पुनरावलोकन #${token}`,
          message: `Grievance #${token} has been placed in the Human Review Queue for policy and boundary verification.`,
        };
      case 'COMPLAINT_ESCALATED':
        return {
          title: `Case Escalated (High Priority) • प्रकरण वरिष्ठांकडे वर्ग #${token}`,
          message: `Grievance #${token} has been escalated to the Additional Municipal Commissioner due to SLA criticality or public hazard.`,
        };
      case 'WORK_COMPLETED':
        return {
          title: `Field Work Completed • प्रत्यक्ष काम पूर्ण #${token}`,
          message: `Ground rectification work for grievance #${token} has been executed by the municipal crew. Inspection verification pending.`,
        };
      case 'COMPLAINT_RESOLVED':
        return {
          title: `Grievance Redressed & Closed • तक्रार निवारित #${token}`,
          message: `Grievance #${token} has been verified and successfully redressed. Thank you for partnering with JanSahayak AI.`,
        };
      case 'COMPLAINT_REOPENED':
        return {
          title: `Grievance Reopened • तक्रार पुन्हा सुरू #${token}`,
          message: `Grievance #${token} has been reopened for secondary remediation following citizen dissatisfaction feedback.`,
        };
      default:
        return {
          title: `Update on Grievance #${token}`,
          message: `A status update has occurred on your grievance #${token}.`,
        };
    }
  }

  /**
   * Dispatches a notification, saves to database with delivery status, and logs simulated SMS/Email.
   */
  static async sendNotification(params: DispatchNotificationParams) {
    const {
      userId,
      complaintId,
      complaintToken = 'MH-MC-2026',
      event,
      customMessage,
      channel = 'IN_APP',
      phone,
    } = params;

    const { title, message } = this.getEventMessage(event, complaintToken, customMessage);

    // Save In-App / System Notification
    const record = await prisma.notification.create({
      data: {
        user_id: userId,
        complaint_id: complaintId || null,
        channel,
        title,
        message,
        is_read: false,
        delivery_status: 'DELIVERED',
      },
    });

    // If channel is SMS or user has phone, simulate SMS dispatch
    if (channel === 'SMS' || phone) {
      // Mock SMS gateway logging for simulated Maharashtra Nagarpalika
      console.log(
        `[MOCK SMS GATEWAY] Dispatched SMS to ${phone || 'Citizen'}: "[JanSahayak AI] ${title} - ${message.slice(0, 80)}..." (Status: DELIVERED)`
      );
    }

    return record;
  }

  /**
   * Dispatches a synthetic non-operational mock department webhook.
   * STRICT SAFETY RULE: All contacts and webhook IDs are synthetic and non-operational.
   * NEVER sends real external requests. Records mock assignment and webhook audit logs only.
   */
  static async triggerMockDepartmentWebhook(params: {
    departmentId: string;
    complaintId: string;
    complaintToken?: string;
    eventType: string;
    payload?: Record<string, any>;
  }) {
    const { departmentId, complaintId, complaintToken, eventType, payload = {} } = params;

    try {
      // Lookup department directory to retrieve synthetic webhook ID
      const dept = await prisma.departmentDirectory.findUnique({
        where: { department_id: departmentId },
      });

      const webhookId = dept?.mock_webhook_id || `MOCK-WEBHOOK-${departmentId}`;
      const contactEmail = dept?.contact_email_demo || `demo-${departmentId.toLowerCase()}@example.invalid`;

      // Log mock dispatch strictly in database audit trail without external network calls
      const auditPayload = {
        department_id: departmentId,
        department_name: dept?.department_name || 'Municipal Department',
        mock_webhook_id: webhookId,
        contact_email_demo: contactEmail,
        event_type: eventType,
        simulated_response: { status: 200, statusText: 'MOCK_ACK_OK', delivered_at: new Date().toISOString() },
        data_origin: 'SYNTHETIC_DEMO',
        is_operational: false,
        note: 'All contacts and webhook IDs are synthetic. No external network request was emitted.',
        ...payload,
      };

      if (complaintId) {
        await prisma.complaintEvent.create({
          data: {
            complaint_id: complaintId,
            event_type: 'MOCK_WEBHOOK_DISPATCHED',
            actor_role: 'MOCK_INTEGRATION_GATEWAY',
            payload_json: JSON.stringify(auditPayload),
            description: `[SYNTHETIC DEMO] Dispatched non-operational mock webhook ${webhookId} for ${dept?.department_name || departmentId}. (Zero external network calls).`,
          },
        });
      }

      console.log(
        `[MOCK WEBHOOK GATEWAY] Simulated dispatch to ${webhookId} (${contactEmail}) for Grievance ${complaintToken || complaintId}. No external request sent.`
      );

      return {
        success: true,
        webhook_id: webhookId,
        simulated: true,
        data_origin: 'SYNTHETIC_DEMO',
      };
    } catch (err) {
      console.warn('Failed to record mock webhook dispatch:', err);
      return {
        success: false,
        error: String(err),
      };
    }
  }
}
