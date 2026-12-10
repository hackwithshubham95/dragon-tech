// JanSahayak AI - Real Email Notification Delivery & Management Service (Phase 3 & 5)
// Supports Resend HTTPS API (fetch) with honest SIMULATED fallback when disabled/unconfigured,
// bounded retry logic, idempotency protection, strict email validation, and non-blocking safety.

import { prisma } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';
import {
  EmailNotificationType,
  renderOfficerAssignmentEmail,
  renderRegistrationConfirmationEmail,
  renderResolutionNotificationEmail,
  renderStatusUpdateEmail,
  stripHtmlToText,
} from './email-templates';

const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const NON_ROUTABLE_SYNTHETIC_DOMAINS = ['.invalid', '.local', '.test', '.example'];

export interface EmailProviderStatus {
  enabled: boolean;
  provider: 'resend' | 'simulated';
  configured: boolean;
  fromAddress: string;
  baseUrl: string;
  reason?: string;
}

export interface EmailSendResult {
  success: boolean;
  status: 'SENT' | 'FAILED' | 'SIMULATED' | 'PENDING';
  deduplicated?: boolean;
  logId?: string;
  provider: string;
  providerMessageId?: string | null;
  error?: string;
}

export function isValidEmailAddress(email?: string | null): boolean {
  if (!email) return false;
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  if (/[\r\n]/.test(trimmed)) return false;
  return EMAIL_REGEX.test(trimmed);
}

export function isSyntheticNonRoutableEmail(email: string): boolean {
  const lower = email.trim().toLowerCase();
  if (NON_ROUTABLE_SYNTHETIC_DOMAINS.some((suffix) => lower.endsWith(suffix))) return true;
  if (lower.endsWith('@jansahayak.gov.in')) return true;
  return false;
}

export function sanitizeEmailError(raw: unknown): string {
  const str = String(raw || 'Unknown email provider error')
    .replace(/\bre_[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  return SecurityGuard.redactPiiText(str).slice(0, 400);
}

export function getEmailProviderStatus(): EmailProviderStatus {
  const rawEnabled = (process.env.EMAIL_ENABLED || '').trim().toLowerCase();
  const providerPref = (process.env.EMAIL_PROVIDER || 'resend').trim().toLowerCase();
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const fromAddress = (process.env.EMAIL_FROM || 'JanSahayak AI <onboarding@resend.dev>').trim();
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || 'http://localhost:3000')
    .trim()
    .replace(/\/$/, '');

  const enabled = rawEnabled === 'true';
  const configured = enabled && providerPref === 'resend' && Boolean(apiKey) && apiKey !== 'mock';

  if (!enabled) {
    return {
      enabled: false,
      provider: 'simulated',
      configured: false,
      fromAddress,
      baseUrl,
      reason: 'EMAIL_ENABLED is not true; recording honest SIMULATED status.',
    };
  }
  if (!apiKey || apiKey === 'mock') {
    return {
      enabled: true,
      provider: 'simulated',
      configured: false,
      fromAddress,
      baseUrl,
      reason: 'RESEND_API_KEY is missing; recording honest SIMULATED status.',
    };
  }
  return {
    enabled: true,
    provider: 'resend',
    configured: true,
    fromAddress,
    baseUrl,
  };
}

export class EmailService {
  private static async deliverViaResend(params: {
    apiKey: string;
    from: string;
    to: string;
    subject: string;
    html: string;
  }): Promise<{ ok: boolean; messageId?: string; retryable: boolean; error?: string }> {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.apiKey}`,
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          from: params.from,
          to: [params.to],
          subject: params.subject,
          html: params.html,
          text: stripHtmlToText(params.html),
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (res.ok && payload?.id) {
        return { ok: true, messageId: String(payload.id), retryable: false };
      }
      const errMsg = payload?.message || payload?.error || `HTTP ${res.status}`;
      return {
        ok: false,
        retryable: res.status >= 500 || res.status === 429,
        error: sanitizeEmailError(errMsg),
      };
    } catch (err: any) {
      return {
        ok: false,
        retryable: true,
        error: sanitizeEmailError(err?.name === 'AbortError' ? 'Resend API request timed out (8s)' : err?.message || err),
      };
    } finally {
      clearTimeout(tid);
    }
  }

  /**
   * Core idempotent email sender with validation, retries, and DB delivery tracking.
   * Never marks SIMULATED as SENT, never leaks credentials, and never throws to break caller workflows.
   */
  static async sendTransactionalEmail(params: {
    complaintId?: string | null;
    complaintToken?: string | null;
    recipientUserId?: string | null;
    recipientEmail?: string | null;
    recipientRole?: string | null;
    notificationType: EmailNotificationType;
    subject: string;
    html: string;
    idempotencyKey: string;
    maxAttempts?: number;
  }): Promise<EmailSendResult> {
    const {
      complaintId = null,
      complaintToken = null,
      recipientUserId = null,
      recipientEmail = '',
      recipientRole = null,
      notificationType,
      subject,
      html,
      idempotencyKey,
      maxAttempts = 2,
    } = params;

    const cleanEmail = (recipientEmail || '').trim();
    const providerStatus = getEmailProviderStatus();

    try {
      // 1. Idempotency / duplicate email prevention
      const existing = await prisma.emailNotificationLog.findUnique({
        where: { idempotency_key: idempotencyKey },
      });
      if (existing && (existing.status === 'SENT' || existing.status === 'SIMULATED')) {
        return {
          success: true,
          status: existing.status as EmailSendResult['status'],
          deduplicated: true,
          logId: existing.id,
          provider: existing.provider,
          providerMessageId: existing.provider_message_id,
        };
      }

      // 2. Validate recipient email strictly before attempting delivery
      if (!isValidEmailAddress(cleanEmail)) {
        const errMsg = `Invalid recipient email address`;
        const log = existing
          ? await prisma.emailNotificationLog.update({
              where: { id: existing.id },
              data: {
                status: 'FAILED',
                error_message: errMsg,
                attempt_count: existing.attempt_count + 1,
              },
            })
          : await prisma.emailNotificationLog.create({
              data: {
                complaint_id: complaintId,
                complaint_token: complaintToken,
                recipient_user_id: recipientUserId,
                recipient_email: SecurityGuard.redactPiiText(cleanEmail || '(missing)').slice(0, 120),
                recipient_role: recipientRole,
                notification_type: notificationType,
                subject: subject.slice(0, 200),
                html_preview: html.slice(0, 2000),
                provider: providerStatus.provider,
                status: 'FAILED',
                idempotency_key: idempotencyKey,
                attempt_count: 1,
                error_message: errMsg,
              },
            });
        return {
          success: false,
          status: 'FAILED',
          logId: log.id,
          provider: providerStatus.provider,
          error: errMsg,
        };
      }

      // 3. Synthetic non-routable demo address or unconfigured/disabled provider -> SIMULATED (honest)
      const isSynthetic = isSyntheticNonRoutableEmail(cleanEmail);
      if (!providerStatus.configured || isSynthetic) {
        const simMsg = isSynthetic
          ? 'Synthetic demo recipient skipped external delivery [SIMULATED].'
          : providerStatus.reason || 'Email delivery simulated (provider disabled/unconfigured).';

        const log = existing
          ? await prisma.emailNotificationLog.update({
              where: { id: existing.id },
              data: {
                provider: 'simulated',
                status: 'SIMULATED',
                error_message: null,
                html_preview: html.slice(0, 2000),
                sent_at: new Date(),
                attempt_count: existing.attempt_count + 1,
              },
            })
          : await prisma.emailNotificationLog.create({
              data: {
                complaint_id: complaintId,
                complaint_token: complaintToken,
                recipient_user_id: recipientUserId,
                recipient_email: cleanEmail,
                recipient_role: recipientRole,
                notification_type: notificationType,
                subject: subject.slice(0, 200),
                html_preview: html.slice(0, 2000),
                provider: 'simulated',
                status: 'SIMULATED',
                idempotency_key: idempotencyKey,
                attempt_count: 1,
                error_message: simMsg,
                sent_at: new Date(),
              },
            });

        if (recipientUserId) {
          await prisma.notification
            .create({
              data: {
                user_id: recipientUserId,
                complaint_id: complaintId,
                channel: 'EMAIL',
                title: `[SIMULATED] ${subject.slice(0, 140)}`,
                message: stripHtmlToText(html).slice(0, 320),
                delivery_status: 'SIMULATED',
                is_read: false,
              },
            })
            .catch(() => {});
        }

        return {
          success: true,
          status: 'SIMULATED',
          logId: log.id,
          provider: 'simulated',
        };
      }

      // 4. Create or transition log record to PENDING before real provider call
      const pendingLog = existing
        ? await prisma.emailNotificationLog.update({
            where: { id: existing.id },
            data: {
              status: 'PENDING',
              provider: 'resend',
              subject: subject.slice(0, 200),
              html_preview: html.slice(0, 2000),
              attempt_count: existing.attempt_count + 1,
            },
          })
        : await prisma.emailNotificationLog.create({
            data: {
              complaint_id: complaintId,
              complaint_token: complaintToken,
              recipient_user_id: recipientUserId,
              recipient_email: cleanEmail,
              recipient_role: recipientRole,
              notification_type: notificationType,
              subject: subject.slice(0, 200),
              html_preview: html.slice(0, 2000),
              provider: 'resend',
              status: 'PENDING',
              idempotency_key: idempotencyKey,
              attempt_count: 1,
            },
          });

      const apiKey = (process.env.RESEND_API_KEY || '').trim();
      let lastErr = 'Delivery failed';
      let attemptsUsed = pendingLog.attempt_count;

      for (let i = 1; i <= maxAttempts; i++) {
        if (i > 1) {
          attemptsUsed++;
          await new Promise((r) => setTimeout(r, 250));
        }

        const delivery = await this.deliverViaResend({
          apiKey,
          from: providerStatus.fromAddress,
          to: cleanEmail,
          subject,
          html,
        });

        if (delivery.ok && delivery.messageId) {
          await prisma.emailNotificationLog.update({
            where: { id: pendingLog.id },
            data: {
              status: 'SENT',
              provider: 'resend',
              provider_message_id: delivery.messageId,
              attempt_count: attemptsUsed,
              error_message: null,
              sent_at: new Date(),
            },
          });

          if (recipientUserId) {
            await prisma.notification
              .create({
                data: {
                  user_id: recipientUserId,
                  complaint_id: complaintId,
                  channel: 'EMAIL',
                  title: subject.slice(0, 140),
                  message: stripHtmlToText(html).slice(0, 320),
                  delivery_status: 'DELIVERED',
                  is_read: false,
                },
              })
              .catch(() => {});
          }

          return {
            success: true,
            status: 'SENT',
            logId: pendingLog.id,
            provider: 'resend',
            providerMessageId: delivery.messageId,
          };
        }

        lastErr = delivery.error || 'Provider rejected email';
        if (!delivery.retryable) break;
      }

      await prisma.emailNotificationLog.update({
        where: { id: pendingLog.id },
        data: {
          status: 'FAILED',
          attempt_count: attemptsUsed,
          error_message: lastErr,
        },
      });

      if (recipientUserId) {
        await prisma.notification
          .create({
            data: {
              user_id: recipientUserId,
              complaint_id: complaintId,
              channel: 'EMAIL',
              title: `[EMAIL FAILED] ${subject.slice(0, 120)}`,
              message: `Delivery failed (${lastErr}). Please view updates inside the portal.`,
              delivery_status: 'FAILED',
              is_read: false,
            },
          })
          .catch(() => {});
      }

      return {
        success: false,
        status: 'FAILED',
        logId: pendingLog.id,
        provider: 'resend',
        error: lastErr,
      };
    } catch (err: any) {
      const safeErr = sanitizeEmailError(err?.message || err);
      console.warn(`[EMAIL_SERVICE] Non-blocking email error (${notificationType}): ${safeErr}`);
      return {
        success: false,
        status: 'FAILED',
        provider: providerStatus.provider,
        error: safeErr,
      };
    }
  }

  /**
   * Retries a FAILED email log entry using its stored idempotency_key (never creates duplicate rows).
   */
  static async retryEmailByLogId(logId: string): Promise<EmailSendResult & { notFound?: boolean }> {
    const log = await prisma.emailNotificationLog.findUnique({ where: { id: logId } });
    if (!log) {
      return { success: false, status: 'FAILED', provider: 'resend', notFound: true, error: 'Email log not found' };
    }
    if (log.status === 'SENT') {
      return {
        success: true,
        status: 'SENT',
        deduplicated: true,
        logId: log.id,
        provider: log.provider,
        providerMessageId: log.provider_message_id,
      };
    }
    return this.sendTransactionalEmail({
      complaintId: log.complaint_id,
      complaintToken: log.complaint_token,
      recipientUserId: log.recipient_user_id,
      recipientEmail: log.recipient_email,
      recipientRole: log.recipient_role,
      notificationType: (log.notification_type as EmailNotificationType) || 'STATUS_UPDATE',
      subject: log.subject,
      html: log.html_preview || `<p>${stripHtmlToText(log.subject)}</p>`,
      idempotencyKey: log.idempotency_key,
    });
  }

  // ---------------------------------------------------------------------------
  // 4 Required High-Level Domain Email Helpers
  // ---------------------------------------------------------------------------

  static async sendRegistrationConfirmation(complaintId: string): Promise<EmailSendResult> {
    try {
      const c = await prisma.complaint.findUnique({
        where: { id: complaintId },
        include: { citizen: { select: { id: true, name: true, email: true, role: true } } },
      });
      if (!c || !c.citizen) {
        return { success: false, status: 'FAILED', provider: 'simulated', error: 'Complaint or citizen not found' };
      }
      const { baseUrl } = getEmailProviderStatus();
      const tpl = renderRegistrationConfirmationEmail({
        citizenName: c.citizen.name,
        complaintId: c.id,
        complaintToken: c.complaint_id,
        category: c.category,
        submittedAt: c.created_at.toISOString(),
        status: c.status,
        trackUrl: `${baseUrl}/track?token=${encodeURIComponent(c.complaint_id)}`,
        sensitive: Boolean(c.sensitive_flag || c.identity_protection_flag),
      });
      return await this.sendTransactionalEmail({
        complaintId: c.id,
        complaintToken: c.complaint_id,
        recipientUserId: c.citizen.id,
        recipientEmail: c.citizen.email,
        recipientRole: c.citizen.role,
        notificationType: 'REGISTRATION_CONFIRMATION',
        subject: tpl.subject,
        html: tpl.html,
        idempotencyKey: `EMAIL:${c.id}:REGISTRATION_CONFIRMATION`,
      });
    } catch (err) {
      return { success: false, status: 'FAILED', provider: 'simulated', error: sanitizeEmailError(err) };
    }
  }

  static async sendStatusUpdate(params: {
    complaintId: string;
    previousStatus: string;
    updatedStatus: string;
    explanation: string;
    eventSuffix?: string;
  }): Promise<EmailSendResult> {
    try {
      if (params.previousStatus === params.updatedStatus) {
        return { success: true, status: 'SIMULATED', deduplicated: true, provider: 'simulated' };
      }
      const c = await prisma.complaint.findUnique({
        where: { id: params.complaintId },
        include: { citizen: { select: { id: true, name: true, email: true, role: true } } },
      });
      if (!c || !c.citizen) {
        return { success: false, status: 'FAILED', provider: 'simulated', error: 'Complaint or citizen not found' };
      }
      const { baseUrl } = getEmailProviderStatus();
      const tpl = renderStatusUpdateEmail({
        citizenName: c.citizen.name,
        complaintToken: c.complaint_id,
        previousStatus: params.previousStatus,
        updatedStatus: params.updatedStatus,
        explanation: params.explanation,
        trackUrl: `${baseUrl}/g/${encodeURIComponent(c.id)}`,
        sensitive: Boolean(c.sensitive_flag || c.identity_protection_flag),
      });
      const suffix = params.eventSuffix ? `:${params.eventSuffix}` : '';
      return await this.sendTransactionalEmail({
        complaintId: c.id,
        complaintToken: c.complaint_id,
        recipientUserId: c.citizen.id,
        recipientEmail: c.citizen.email,
        recipientRole: c.citizen.role,
        notificationType: 'STATUS_UPDATE',
        subject: tpl.subject,
        html: tpl.html,
        idempotencyKey: `EMAIL:${c.id}:STATUS_UPDATE:${params.previousStatus}->${params.updatedStatus}${suffix}`,
      });
    } catch (err) {
      return { success: false, status: 'FAILED', provider: 'simulated', error: sanitizeEmailError(err) };
    }
  }

  static async sendOfficerAssignment(params: {
    complaintId: string;
    officerId?: string;
  }): Promise<EmailSendResult> {
    try {
      const c = await prisma.complaint.findUnique({
        where: { id: params.complaintId },
        include: {
          department: { select: { name: true } },
          assigned_officer: { include: { user: { select: { id: true, name: true, email: true, role: true } } } },
        },
      });
      if (!c) {
        return { success: false, status: 'FAILED', provider: 'simulated', error: 'Complaint not found' };
      }
      let officerUser = c.assigned_officer?.user;
      let targetOfficerId = c.assigned_officer_id || params.officerId || '';
      if (!officerUser && params.officerId) {
        const off = await prisma.officer.findUnique({
          where: { id: params.officerId },
          include: { user: { select: { id: true, name: true, email: true, role: true } } },
        });
        officerUser = off?.user;
        targetOfficerId = off?.id || targetOfficerId;
      }
      if (!officerUser) {
        return { success: false, status: 'FAILED', provider: 'simulated', error: 'Assigned officer not found' };
      }

      const { baseUrl } = getEmailProviderStatus();
      const tpl = renderOfficerAssignmentEmail({
        officerName: officerUser.name,
        complaintToken: c.complaint_id,
        category: c.category,
        priority: c.priority,
        departmentName: c.department?.name || 'Municipal Department',
        caseUrl: `${baseUrl}/admin/case/${encodeURIComponent(c.id)}`,
        sensitive: Boolean(c.sensitive_flag || c.identity_protection_flag),
      });

      return await this.sendTransactionalEmail({
        complaintId: c.id,
        complaintToken: c.complaint_id,
        recipientUserId: officerUser.id,
        recipientEmail: officerUser.email,
        recipientRole: officerUser.role,
        notificationType: 'OFFICER_ASSIGNMENT',
        subject: tpl.subject,
        html: tpl.html,
        idempotencyKey: `EMAIL:${c.id}:OFFICER_ASSIGNMENT:${targetOfficerId || officerUser.id}`,
      });
    } catch (err) {
      return { success: false, status: 'FAILED', provider: 'simulated', error: sanitizeEmailError(err) };
    }
  }

  static async sendResolutionNotification(params: {
    complaintId: string;
    resolutionSummary: string;
    resolvedAt?: Date | string;
    isVerified?: boolean;
    reportId?: string;
  }): Promise<EmailSendResult> {
    try {
      const c = await prisma.complaint.findUnique({
        where: { id: params.complaintId },
        include: { citizen: { select: { id: true, name: true, email: true, role: true } } },
      });
      if (!c || !c.citizen) {
        return { success: false, status: 'FAILED', provider: 'simulated', error: 'Complaint or citizen not found' };
      }
      const { baseUrl } = getEmailProviderStatus();
      const resolvedStr = params.resolvedAt
        ? new Date(params.resolvedAt).toISOString()
        : new Date().toISOString();

      const tpl = renderResolutionNotificationEmail({
        citizenName: c.citizen.name,
        complaintToken: c.complaint_id,
        resolutionSummary: params.resolutionSummary,
        resolvedAt: resolvedStr,
        disputeOrConfirmUrl: `${baseUrl}/g/${encodeURIComponent(c.id)}`,
        isVerified: params.isVerified,
        sensitive: Boolean(c.sensitive_flag || c.identity_protection_flag),
      });

      return await this.sendTransactionalEmail({
        complaintId: c.id,
        complaintToken: c.complaint_id,
        recipientUserId: c.citizen.id,
        recipientEmail: c.citizen.email,
        recipientRole: c.citizen.role,
        notificationType: 'RESOLUTION_NOTIFICATION',
        subject: tpl.subject,
        html: tpl.html,
        idempotencyKey: `EMAIL:${c.id}:RESOLUTION_NOTIFICATION:${params.reportId || 'latest'}`,
      });
    } catch (err) {
      return { success: false, status: 'FAILED', provider: 'simulated', error: sanitizeEmailError(err) };
    }
  }
}
