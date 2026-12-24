// JanSahayak AI - Automatic Admin & Verified-Officer Email Notification Service
// Hard rules enforced:
// - EMAIL_MODE defaults to "simulated" (never opens a network connection unless EMAIL_MODE === "real")
// - Recipients are ONLY: (a) configured ADMIN_NOTIFICATION_EMAIL and (b) admin-configured + VERIFIED officer/department emails
// - Never emails citizens, dataset directory emails, or unverified seeded officer addresses
// - Never blocks or fails complaint registration or assignment actions
// - Safe transactional retry: a SENT notification can never be sent twice even under concurrent requests

import nodemailer from 'nodemailer';
import { prisma } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';
import {
  EmailNotificationType,
  renderAssignmentEmail,
  renderNewComplaintAdminEmail,
  renderOfficerVerificationEmail,
  stripHtmlToText,
} from './email-templates';

const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const NON_ROUTABLE_SYNTHETIC_DOMAINS = ['.invalid', '.local', '.test', '.example'];

export interface SmtpSendParams {
  from: string;
  to: string;
  cc?: string;
  subject: string;
  html: string;
  text: string;
}

export type SmtpTransportHandler = (
  params: SmtpSendParams
) => Promise<{ ok: boolean; messageId?: string; error?: string }>;

export interface EmailProviderStatus {
  mode: 'real' | 'simulated';
  enabled: boolean;
  provider: 'smtp' | 'simulated';
  configured: boolean;
  smtpConfigured: boolean;
  adminEmailConfigured: boolean;
  fromAddress: string;
  baseUrl: string;
  reason?: string;
}

export interface EmailSendResult {
  success: boolean;
  status: 'SENT' | 'FAILED' | 'SIMULATED' | 'PENDING' | 'SKIPPED_NO_OFFICER';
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
  let str = String(raw || 'Unknown email provider error');
  const secretsToScrub = [
    process.env.SMTP_PASS,
    process.env.RESEND_API_KEY,
    process.env.SESSION_SECRET,
  ];
  for (const secret of secretsToScrub) {
    const val = (secret || '').trim();
    if (val && val.length >= 4) {
      str = str.split(val).join('[REDACTED_SECRET]');
    }
  }
  str = str
    .replace(/\bre_[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/(password|pass|auth|secret|token)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]');
  return SecurityGuard.redactPiiText(str).slice(0, 400);
}

export function getAdminNotificationEmail(): string {
  return (process.env.ADMIN_NOTIFICATION_EMAIL || '').trim();
}

export function getAppBaseUrl(): string {
  return (
    process.env.APP_BASE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    'http://localhost:3000'
  )
    .trim()
    .replace(/\/$/, '');
}

export function getEmailProviderStatus(): EmailProviderStatus {
  const mode =
    (process.env.EMAIL_MODE || 'simulated').trim().toLowerCase() === 'real' ? 'real' : 'simulated';
  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpPort = Number((process.env.SMTP_PORT || '587').trim());
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').trim();
  const fromAddress = (process.env.EMAIL_FROM || smtpUser || 'JanSahayak AI <noreply@localhost>').trim();
  const baseUrl = getAppBaseUrl();
  const adminEmail = getAdminNotificationEmail();

  const smtpConfigured = Boolean(smtpHost && Number.isFinite(smtpPort) && smtpPort > 0 && smtpUser && smtpPass);
  const adminEmailConfigured = isValidEmailAddress(adminEmail);

  if (mode !== 'real') {
    return {
      mode: 'simulated',
      enabled: false,
      provider: 'simulated',
      configured: false,
      smtpConfigured,
      adminEmailConfigured,
      fromAddress,
      baseUrl,
      reason: 'EMAIL_MODE is simulated (default); no network connection is opened.',
    };
  }

  if (!smtpConfigured && !EmailService.hasTransportOverride()) {
    return {
      mode: 'real',
      enabled: true,
      provider: 'smtp',
      configured: false,
      smtpConfigured: false,
      adminEmailConfigured,
      fromAddress,
      baseUrl,
      reason: 'EMAIL_MODE=real requires SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS.',
    };
  }

  return {
    mode: 'real',
    enabled: true,
    provider: 'smtp',
    configured: true,
    smtpConfigured,
    adminEmailConfigured,
    fromAddress,
    baseUrl,
  };
}

let customTransportOverride: SmtpTransportHandler | null = null;

export class EmailService {
  /** Injects a fake transport for isolated automated tests (never use real SMTP in tests). */
  static setSmtpTransportOverride(handler: SmtpTransportHandler | null) {
    customTransportOverride = handler;
  }

  static hasTransportOverride(): boolean {
    return Boolean(customTransportOverride);
  }

  private static async deliverViaSmtp(params: SmtpSendParams): Promise<{
    ok: boolean;
    messageId?: string;
    error?: string;
  }> {
    if (customTransportOverride) {
      try {
        return await customTransportOverride(params);
      } catch (err: any) {
        return { ok: false, error: sanitizeEmailError(err?.message || err) };
      }
    }

    const host = (process.env.SMTP_HOST || '').trim();
    const port = Number((process.env.SMTP_PORT || '587').trim());
    const user = (process.env.SMTP_USER || '').trim();
    const pass = (process.env.SMTP_PASS || '').trim();

    if (!host || !user || !pass || !Number.isFinite(port) || port <= 0) {
      return {
        ok: false,
        error: 'SMTP configuration incomplete (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS required).',
      };
    }

    try {
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 10000,
      });

      const info = await transporter.sendMail({
        from: params.from,
        to: params.to,
        ...(params.cc ? { cc: params.cc } : {}),
        subject: params.subject,
        html: params.html,
        text: params.text,
      });

      return {
        ok: true,
        messageId: info?.messageId ? String(info.messageId) : `smtp-${Date.now()}`,
      };
    } catch (err: any) {
      return {
        ok: false,
        error: sanitizeEmailError(err?.message || err),
      };
    }
  }

  private static async isComplaintRestricted(complaint: {
    sensitive_flag: boolean;
    identity_protection_flag: boolean;
    category: string;
  }): Promise<boolean> {
    if (complaint.sensitive_flag || complaint.identity_protection_flag) {
      return true;
    }
    const master = await prisma.grievanceCategoryMaster
      .findFirst({
        where: { category: complaint.category },
        select: { sensitive: true, identity_hiding: true },
      })
      .catch(() => null);
    return Boolean(master?.sensitive || master?.identity_hiding);
  }

  /**
   * Core idempotent email dispatcher with simulation support, secret-safe error storage,
   * and safe retry/dedup protection. Never throws to caller workflows.
   */
  static async sendTransactionalEmail(params: {
    complaintId?: string | null;
    complaintToken?: string | null;
    recipientUserId?: string | null;
    recipientEmail?: string | null;
    ccEmail?: string | null;
    recipientRole?: string | null;
    notificationType: EmailNotificationType;
    subject: string;
    html: string;
    idempotencyKey: string;
    existingLogId?: string;
  }): Promise<EmailSendResult> {
    const {
      complaintId = null,
      complaintToken = null,
      recipientUserId = null,
      recipientEmail = '',
      ccEmail = null,
      recipientRole = null,
      notificationType,
      subject,
      html,
      idempotencyKey,
      existingLogId,
    } = params;

    const cleanEmail = (recipientEmail || '').trim();
    const cleanCc = ccEmail && isValidEmailAddress(ccEmail) && ccEmail.trim().toLowerCase() !== cleanEmail.toLowerCase()
      ? ccEmail.trim()
      : null;

    const providerStatus = getEmailProviderStatus();

    try {
      // 1. Duplicate/idempotency check unless retrying an explicitly claimed row
      const existing = existingLogId
        ? await prisma.emailNotificationLog.findUnique({ where: { id: existingLogId } })
        : await prisma.emailNotificationLog.findUnique({ where: { idempotency_key: idempotencyKey } });

      if (!existingLogId && existing && (existing.status === 'SENT' || existing.status === 'SIMULATED')) {
        return {
          success: true,
          status: existing.status as EmailSendResult['status'],
          deduplicated: true,
          logId: existing.id,
          provider: existing.provider,
          providerMessageId: existing.provider_message_id,
        };
      }

      // 2. Hard Rule 2 check: never send externally to synthetic/seeded demo domains
      if (!isValidEmailAddress(cleanEmail)) {
        const errMsg = sanitizeEmailError('Invalid or missing recipient email address.');
        const log = existing
          ? await prisma.emailNotificationLog.update({
              where: { id: existing.id },
              data: {
                status: 'FAILED',
                error_message: errMsg,
                attempt_count: existingLogId ? existing.attempt_count : existing.attempt_count + 1,
              },
            })
          : await prisma.emailNotificationLog.create({
              data: {
                complaint_id: complaintId,
                complaint_token: complaintToken,
                recipient_user_id: recipientUserId,
                recipient_email: cleanEmail ? SecurityGuard.redactPiiText(cleanEmail).slice(0, 120) : '(missing)',
                cc: cleanCc,
                recipient_role: recipientRole,
                notification_type: notificationType,
                subject: subject.slice(0, 200),
                html_preview: html.slice(0, 12000),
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

      // 3. Enforce Simulated Mode (default) — NEVER open any network connection!
      const isSynthetic = isSyntheticNonRoutableEmail(cleanEmail);
      if (providerStatus.mode !== 'real' || isSynthetic) {
        const simMsg = isSynthetic
          ? 'Synthetic demo recipient blocked from external SMTP [SIMULATED].'
          : providerStatus.reason || 'Simulated email recorded (EMAIL_MODE=simulated).';

        const log = existing
          ? await prisma.emailNotificationLog.update({
              where: { id: existing.id },
              data: {
                provider: 'simulated',
                status: 'SIMULATED',
                cc: cleanCc,
                error_message: simMsg,
                html_preview: html.slice(0, 12000),
                sent_at: new Date(),
                attempt_count: existingLogId ? existing.attempt_count : existing.attempt_count + 1,
              },
            })
          : await prisma.emailNotificationLog.create({
              data: {
                complaint_id: complaintId,
                complaint_token: complaintToken,
                recipient_user_id: recipientUserId,
                recipient_email: cleanEmail,
                cc: cleanCc,
                recipient_role: recipientRole,
                notification_type: notificationType,
                subject: subject.slice(0, 200),
                html_preview: html.slice(0, 12000),
                provider: 'simulated',
                status: 'SIMULATED',
                idempotency_key: idempotencyKey,
                attempt_count: 1,
                error_message: simMsg,
                sent_at: new Date(),
              },
            });

        return {
          success: true,
          status: 'SIMULATED',
          logId: log.id,
          provider: 'simulated',
        };
      }

      // 4. Real mode without valid SMTP configuration fails transparently without calling network
      if (!providerStatus.configured) {
        const errMsg = sanitizeEmailError(providerStatus.reason || 'SMTP configuration missing in real mode.');
        const log = existing
          ? await prisma.emailNotificationLog.update({
              where: { id: existing.id },
              data: {
                provider: 'smtp',
                status: 'FAILED',
                error_message: errMsg,
                attempt_count: existingLogId ? existing.attempt_count : existing.attempt_count + 1,
              },
            })
          : await prisma.emailNotificationLog.create({
              data: {
                complaint_id: complaintId,
                complaint_token: complaintToken,
                recipient_user_id: recipientUserId,
                recipient_email: cleanEmail,
                cc: cleanCc,
                recipient_role: recipientRole,
                notification_type: notificationType,
                subject: subject.slice(0, 200),
                html_preview: html.slice(0, 12000),
                provider: 'smtp',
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
          provider: 'smtp',
          error: errMsg,
        };
      }

      // 5. Claim / create PENDING log before real SMTP delivery
      const pendingLog = existing
        ? await prisma.emailNotificationLog.update({
            where: { id: existing.id },
            data: {
              status: 'PENDING',
              provider: 'smtp',
              cc: cleanCc,
              subject: subject.slice(0, 200),
              html_preview: html.slice(0, 12000),
              attempt_count: existingLogId ? existing.attempt_count : existing.attempt_count + 1,
            },
          })
        : await prisma.emailNotificationLog.create({
            data: {
              complaint_id: complaintId,
              complaint_token: complaintToken,
              recipient_user_id: recipientUserId,
              recipient_email: cleanEmail,
              cc: cleanCc,
              recipient_role: recipientRole,
              notification_type: notificationType,
              subject: subject.slice(0, 200),
              html_preview: html.slice(0, 12000),
              provider: 'smtp',
              status: 'PENDING',
              idempotency_key: idempotencyKey,
              attempt_count: 1,
            },
          });

      const effectiveCc = cleanCc && !isSyntheticNonRoutableEmail(cleanCc) ? cleanCc : undefined;
      const delivery = await this.deliverViaSmtp({
        from: providerStatus.fromAddress,
        to: cleanEmail,
        cc: effectiveCc,
        subject,
        html,
        text: stripHtmlToText(html),
      });

      if (delivery.ok && delivery.messageId) {
        await prisma.emailNotificationLog.update({
          where: { id: pendingLog.id },
          data: {
            status: 'SENT',
            provider: 'smtp',
            provider_message_id: delivery.messageId,
            error_message: null,
            sent_at: new Date(),
          },
        });
        return {
          success: true,
          status: 'SENT',
          logId: pendingLog.id,
          provider: 'smtp',
          providerMessageId: delivery.messageId,
        };
      }

      const safeErr = sanitizeEmailError(delivery.error || 'SMTP delivery failed');
      await prisma.emailNotificationLog.update({
        where: { id: pendingLog.id },
        data: {
          status: 'FAILED',
          provider: 'smtp',
          error_message: safeErr,
        },
      });
      return {
        success: false,
        status: 'FAILED',
        logId: pendingLog.id,
        provider: 'smtp',
        error: safeErr,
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
   * Transactional, race-safe Retry for FAILED email rows only.
   * Re-uses exact stored idempotency_key so a SENT row can NEVER be sent twice even on concurrent clicks.
   */
  static async retryEmailByLogId(logId: string): Promise<EmailSendResult & { notFound?: boolean }> {
    let claimedLog: {
      id: string;
      complaint_id: string | null;
      complaint_token: string | null;
      recipient_user_id: string | null;
      recipient_email: string;
      cc: string | null;
      recipient_role: string | null;
      notification_type: string;
      subject: string;
      html_preview: string | null;
      idempotency_key: string;
      status: string;
      provider: string;
      provider_message_id: string | null;
    } | null = null;

    const txOutcome = await prisma.$transaction(async (tx) => {
      const current = await tx.emailNotificationLog.findUnique({ where: { id: logId } });
      if (!current) {
        return { kind: 'NOT_FOUND' as const };
      }
      if (current.status !== 'FAILED') {
        return {
          kind: 'ALREADY_HANDLED' as const,
          status: current.status,
          provider: current.provider,
          providerMessageId: current.provider_message_id,
          id: current.id,
        };
      }

      const claimed = await tx.emailNotificationLog.updateMany({
        where: { id: logId, status: 'FAILED' },
        data: { status: 'PENDING', attempt_count: { increment: 1 } },
      });

      if (claimed.count === 0) {
        const refreshed = await tx.emailNotificationLog.findUnique({ where: { id: logId } });
        return {
          kind: 'ALREADY_HANDLED' as const,
          status: refreshed?.status || 'PENDING',
          provider: refreshed?.provider || current.provider,
          providerMessageId: refreshed?.provider_message_id || null,
          id: current.id,
        };
      }

      return { kind: 'CLAIMED' as const, row: current };
    });

    if (txOutcome.kind === 'NOT_FOUND') {
      return { success: false, status: 'FAILED', provider: 'smtp', notFound: true, error: 'Email log not found' };
    }
    if (txOutcome.kind === 'ALREADY_HANDLED') {
      return {
        success: txOutcome.status === 'SENT' || txOutcome.status === 'SIMULATED',
        status: txOutcome.status as EmailSendResult['status'],
        deduplicated: true,
        logId: txOutcome.id,
        provider: txOutcome.provider,
        providerMessageId: txOutcome.providerMessageId,
      };
    }

    claimedLog = txOutcome.row;
    return this.sendTransactionalEmail({
      complaintId: claimedLog.complaint_id,
      complaintToken: claimedLog.complaint_token,
      recipientUserId: claimedLog.recipient_user_id,
      recipientEmail: claimedLog.recipient_email,
      ccEmail: claimedLog.cc,
      recipientRole: claimedLog.recipient_role,
      notificationType: (claimedLog.notification_type as EmailNotificationType) || 'NEW_COMPLAINT',
      subject: claimedLog.subject,
      html: claimedLog.html_preview || `<p>${stripHtmlToText(claimedLog.subject)}</p>`,
      idempotencyKey: claimedLog.idempotency_key,
      existingLogId: claimedLog.id,
    });
  }

  // ---------------------------------------------------------------------------
  // FEATURE 1: New Complaint Notification -> ADMIN_NOTIFICATION_EMAIL only
  // ---------------------------------------------------------------------------
  static async notifyNewComplaint(complaintId: string): Promise<EmailSendResult> {
    const providerStatus = getEmailProviderStatus();
    try {
      const c = await prisma.complaint.findUnique({
        where: { id: complaintId },
        include: { department: { select: { name: true, code: true } } },
      });
      if (!c) {
        return { success: false, status: 'FAILED', provider: providerStatus.provider, error: 'Complaint not found' };
      }

      const adminEmail = getAdminNotificationEmail();
      if (!isValidEmailAddress(adminEmail)) {
        const key = `NEW_COMPLAINT:${c.id}:ADMIN_UNCONFIGURED`;
        const errMsg = 'ADMIN_NOTIFICATION_EMAIL is not configured in environment.';
        const existing = await prisma.emailNotificationLog.findUnique({ where: { idempotency_key: key } });
        if (!existing) {
          await prisma.emailNotificationLog.create({
            data: {
              complaint_id: c.id,
              complaint_token: c.complaint_id,
              recipient_email: '(admin-email-not-configured)',
              recipient_role: 'ADMIN',
              notification_type: 'NEW_COMPLAINT',
              subject: `[JanSahayak AI] New Complaint #${c.complaint_id} (${c.priority})`,
              provider: providerStatus.provider,
              status: 'FAILED',
              idempotency_key: key,
              attempt_count: 1,
              error_message: errMsg,
            },
          });
        }
        return { success: false, status: 'FAILED', provider: providerStatus.provider, error: errMsg };
      }

      const restricted = await this.isComplaintRestricted(c);
      const tpl = renderNewComplaintAdminEmail({
        complaintToken: c.complaint_id,
        category: c.category,
        description: c.description || c.original_text,
        priority: c.priority,
        dashboardUrl: `${getAppBaseUrl()}/admin/case/${encodeURIComponent(c.id)}`,
        sensitive: restricted,
        simulated: providerStatus.mode !== 'real',
      });

      return await this.sendTransactionalEmail({
        complaintId: c.id,
        complaintToken: c.complaint_id,
        recipientEmail: adminEmail,
        recipientRole: 'ADMIN',
        notificationType: 'NEW_COMPLAINT',
        subject: tpl.subject,
        html: tpl.html,
        idempotencyKey: `NEW_COMPLAINT:${c.id}:${adminEmail.toLowerCase()}`,
      });
    } catch (err) {
      return { success: false, status: 'FAILED', provider: providerStatus.provider, error: sanitizeEmailError(err) };
    }
  }

  // ---------------------------------------------------------------------------
  // FEATURE 2: One-Time Officer Email Verification Notification
  // ---------------------------------------------------------------------------
  static async sendOfficerVerificationEmail(params: {
    targetType: 'department' | 'officer';
    targetId: string;
    targetLabel: string;
    recipientName?: string | null;
    recipientEmail: string;
    rawToken: string;
    tokenHashPrefix: string;
  }): Promise<EmailSendResult> {
    const providerStatus = getEmailProviderStatus();
    const verifyUrl = `${getAppBaseUrl()}/api/officer-contacts/verify?token=${encodeURIComponent(
      params.rawToken
    )}&type=${encodeURIComponent(params.targetType)}&id=${encodeURIComponent(params.targetId)}`;

    const tpl = renderOfficerVerificationEmail({
      targetLabel: params.targetLabel,
      recipientName: params.recipientName,
      verifyUrl,
      expiresHours: 24,
      simulated: providerStatus.mode !== 'real',
    });

    return await this.sendTransactionalEmail({
      recipientEmail: params.recipientEmail,
      recipientRole: params.targetType === 'department' ? 'DEPARTMENT_OFFICER' : 'FIELD_OFFICER',
      notificationType: 'OFFICER_VERIFY',
      subject: tpl.subject,
      html: tpl.html,
      idempotencyKey: `OFFICER_VERIFY:${params.targetType}:${params.targetId}:${params.tokenHashPrefix}:${params.recipientEmail.trim().toLowerCase()}`,
    });
  }

  // ---------------------------------------------------------------------------
  // FEATURE 3: Unified Assignment Notification Helper
  // - Only emails verified admin-configured officer/department email; CCs ADMIN_NOTIFICATION_EMAIL
  // - If missing/unverified -> logs SKIPPED_NO_OFFICER & sets Complaint.needs_officer = true
  // ---------------------------------------------------------------------------
  static async notifyAssignment(params: {
    complaintId: string;
    departmentId?: string | null;
    officerId?: string | null;
    assignmentId?: string | null;
    mode: 'ASSIGN_DEPARTMENT' | 'ASSIGN_OFFICER';
    manualSendNow?: boolean;
  }): Promise<EmailSendResult> {
    const providerStatus = getEmailProviderStatus();
    const adminEmail = getAdminNotificationEmail();
    const ccEmail = isValidEmailAddress(adminEmail) ? adminEmail : null;

    try {
      const c = await prisma.complaint.findUnique({
        where: { id: params.complaintId },
        include: {
          department: true,
          assigned_officer: { include: { user: { select: { name: true } } } },
        },
      });
      if (!c) {
        return { success: false, status: 'FAILED', provider: providerStatus.provider, error: 'Complaint not found' };
      }

      const targetDept =
        params.departmentId && params.departmentId !== c.department_id
          ? await prisma.department.findUnique({ where: { id: params.departmentId } })
          : c.department;

      const targetOfficerId = params.officerId || c.assigned_officer_id || null;
      const targetOfficer = targetOfficerId
        ? await prisma.officer.findUnique({
            where: { id: targetOfficerId },
            include: { user: { select: { name: true } } },
          })
        : null;

      // Resolve verified officer address ONLY from admin-configured + verified fields
      // Never trust seeded Department.contact_email or Officer.user.email!
      let verifiedEmail: string | null = null;
      let officerDisplayName: string | null = null;

      if (params.mode === 'ASSIGN_OFFICER') {
        if (
          targetOfficer?.configured_email &&
          targetOfficer.verified_at &&
          isValidEmailAddress(targetOfficer.configured_email)
        ) {
          verifiedEmail = targetOfficer.configured_email.trim();
          officerDisplayName = targetOfficer.user?.name || targetDept?.officer_name || null;
        } else if (
          targetDept?.officer_email &&
          targetDept.verified_at &&
          isValidEmailAddress(targetDept.officer_email)
        ) {
          verifiedEmail = targetDept.officer_email.trim();
          officerDisplayName = targetDept.officer_name || targetOfficer?.user?.name || null;
        }
      } else {
        if (
          targetDept?.officer_email &&
          targetDept.verified_at &&
          isValidEmailAddress(targetDept.officer_email)
        ) {
          verifiedEmail = targetDept.officer_email.trim();
          officerDisplayName = targetDept.officer_name || null;
        } else if (
          targetOfficer?.configured_email &&
          targetOfficer.verified_at &&
          isValidEmailAddress(targetOfficer.configured_email)
        ) {
          verifiedEmail = targetOfficer.configured_email.trim();
          officerDisplayName = targetOfficer.user?.name || null;
        }
      }

      const assignKey = params.assignmentId || targetOfficerId || targetDept?.id || 'dept';

      if (!verifiedEmail) {
        await prisma.complaint
          .update({ where: { id: c.id }, data: { needs_officer: true } })
          .catch(() => {});

        const skipKey = `${params.mode}:${c.id}:${assignKey}:SKIPPED_NO_OFFICER`;
        const existingSkip = await prisma.emailNotificationLog.findUnique({
          where: { idempotency_key: skipKey },
        });
        if (!existingSkip) {
          const skipLog = await prisma.emailNotificationLog.create({
            data: {
              complaint_id: c.id,
              complaint_token: c.complaint_id,
              recipient_email: '(unverified-or-missing-officer)',
              cc: ccEmail,
              recipient_role: params.mode === 'ASSIGN_OFFICER' ? 'FIELD_OFFICER' : 'DEPARTMENT_OFFICER',
              notification_type: params.mode,
              subject: `[JanSahayak AI] Needs Officer Assignment #${c.complaint_id} (${c.priority})`,
              provider: providerStatus.provider,
              status: 'SKIPPED_NO_OFFICER',
              idempotency_key: skipKey,
              attempt_count: 1,
              error_message: `No verified officer email configured for ${targetDept?.name || 'department'}; flagged Needs officer.`,
            },
          });
          return {
            success: true,
            status: 'SKIPPED_NO_OFFICER',
            logId: skipLog.id,
            provider: providerStatus.provider,
          };
        }
        return {
          success: true,
          status: 'SKIPPED_NO_OFFICER',
          deduplicated: true,
          logId: existingSkip.id,
          provider: existingSkip.provider,
        };
      }

      // Verified officer email exists -> send assignment email & clear Needs officer flag
      const restricted = await this.isComplaintRestricted(c);
      const tpl = renderAssignmentEmail({
        eventType: params.mode,
        recipientName: officerDisplayName,
        departmentName: targetDept?.name || null,
        complaintToken: c.complaint_id,
        category: c.category,
        description: c.description || c.original_text,
        priority: c.priority,
        dashboardUrl: `${getAppBaseUrl()}/admin/case/${encodeURIComponent(c.id)}`,
        sensitive: restricted,
        simulated: providerStatus.mode !== 'real',
      });

      const idempotencyKey = params.manualSendNow
        ? `${params.mode}:${c.id}:SEND_NOW:${Date.now()}:${verifiedEmail.toLowerCase()}`
        : `${params.mode}:${c.id}:${assignKey}:${verifiedEmail.toLowerCase()}`;

      const result = await this.sendTransactionalEmail({
        complaintId: c.id,
        complaintToken: c.complaint_id,
        recipientEmail: verifiedEmail,
        ccEmail,
        recipientRole: params.mode === 'ASSIGN_OFFICER' ? 'FIELD_OFFICER' : 'DEPARTMENT_OFFICER',
        notificationType: params.mode,
        subject: tpl.subject,
        html: tpl.html,
        idempotencyKey,
      });

      if (result.status === 'SENT' || result.status === 'SIMULATED') {
        await prisma.complaint
          .update({ where: { id: c.id }, data: { needs_officer: false } })
          .catch(() => {});
      }

      return result;
    } catch (err) {
      return { success: false, status: 'FAILED', provider: providerStatus.provider, error: sanitizeEmailError(err) };
    }
  }
}
