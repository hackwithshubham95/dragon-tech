// JanSahayak AI - Automatic Admin & Verified-Officer Email Notification Service
// Hard rules enforced:
// - EMAIL_MODE defaults to "simulated" (never opens a network connection unless EMAIL_MODE === "real")
// - Recipients are ONLY: (a) configured ADMIN_NOTIFICATION_EMAIL and (b) admin-configured + VERIFIED officer/department emails
// - Never emails citizens, dataset directory emails, or unverified seeded officer addresses
// - Never blocks or fails complaint registration or assignment actions
// - Safe transactional retry: a SENT notification can never be sent twice even under concurrent requests

import dns from 'node:dns';
import net from 'node:net';
import nodemailer from 'nodemailer';
import { prisma } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';
import {
  BacklogComplaintItem,
  CitizenVisibleStatusBucket,
  EmailNotificationType,
  renderAssignmentEmail,
  renderCitizenComplaintReceivedEmail,
  renderCitizenFeedbackReminderEmail,
  renderCitizenFeedbackRequestEmail,
  renderCitizenRegistrationEmail,
  renderCitizenStatusChangeEmail,
  renderLoginOtpEmail,
  renderNewComplaintAdminEmail,
  renderNewComplaintOfficerEmail,
  renderOfficerVerificationEmail,
  renderSeniorOfficerReviewAlertEmail,
  renderVerifiedOfficerBacklogEmail,
  renderWorkUpdateReportEmail,
  stripHeaderNewlines,
  stripHtmlToText,
} from './email-templates';

const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const NON_ROUTABLE_SYNTHETIC_DOMAINS = ['.invalid', '.local', '.test', '.example'];
const ADMIN_UNCONFIGURED_PLACEHOLDER = '(admin-email-not-configured)';

const CITIZEN_EVENT_PRIORITY: Record<CitizenVisibleStatusBucket, number> = {
  ESCALATED: 1,
  INFO_REQUESTED: 2,
  RESOLVED: 3,
  CLOSED: 3,
  REOPENED: 3,
  CANCELLED: 3,
  ASSIGNED_DEPARTMENT: 4,
  IN_PROGRESS: 5,
};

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

export type EmailCapClass = 'REGISTRATION' | 'CITIZEN' | 'STAFF';

export interface EmailSendCapsConfig {
  dailyMax: number;
  citizenDailyMax: number;
  citizenHourlyMax: number;
  registrationHourlyMax: number;
}

export interface EmailSendCapUsage {
  capsApply: boolean;
  limits: EmailSendCapsConfig;
  counts: {
    dailySent: number;
    citizenDailySent: number;
    citizenHourlySent: number;
    registrationHourlySent: number;
  };
}

export interface EmailSendResult {
  success: boolean;
  status: 'SENT' | 'FAILED' | 'SIMULATED' | 'PENDING' | 'SKIPPED_NO_OFFICER' | 'SKIPPED_NO_RECIPIENT' | 'SKIPPED_INTERNAL';
  eventKind?: CitizenVisibleStatusBucket;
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

function normalizeBaseUrl(raw?: string | null): string {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function isLocalhostUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

export function getAppBaseUrl(): string {
  const explicit = [
    process.env.APP_BASE_URL,
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.APP_URL,
  ]
    .map(normalizeBaseUrl)
    .filter(Boolean);

  const vercel = [
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_URL,
  ]
    .map(normalizeBaseUrl)
    .filter(Boolean);

  const explicitNonLocal = explicit.find((u) => !isLocalhostUrl(u));
  if (explicitNonLocal) return explicitNonLocal;
  if (vercel.length > 0) return vercel[0];
  if (explicit.length > 0) return explicit[0];
  return 'http://localhost:3000';
}

function normalizeSmtpPassword(host: string, rawPass: string): string {
  const trimmed = (rawPass || '').trim();
  const h = (host || '').trim().toLowerCase();
  if (h === 'smtp.gmail.com' || h === 'smtp.googlemail.com') {
    return trimmed.replace(/\s+/g, '');
  }
  return trimmed;
}

function resolveSmtpFromAddress(host: string, rawFrom: string, smtpUser: string): string {
  const unquoted = (rawFrom || '').trim().replace(/^["']+|["']+$/g, '').trim();
  const trimmedUser = (smtpUser || '').trim().replace(/^["']+|["']+$/g, '').trim();
  const h = (host || '').trim().toLowerCase();
  const isGmail = h === 'smtp.gmail.com' || h === 'smtp.googlemail.com';
  if (isGmail && trimmedUser && (!unquoted || unquoted.toLowerCase().includes('resend.dev'))) {
    return `JanSahayak AI <${trimmedUser}>`;
  }
  return (unquoted || trimmedUser || 'JanSahayak AI <noreply@localhost>').trim();
}

export function getEmailProviderStatus(): EmailProviderStatus {
  const mode =
    (process.env.EMAIL_MODE || 'simulated').trim().toLowerCase() === 'real' ? 'real' : 'simulated';
  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpPort = Number((process.env.SMTP_PORT || '587').trim());
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = normalizeSmtpPassword(smtpHost, process.env.SMTP_PASS || '');
  const fromAddress = resolveSmtpFromAddress(smtpHost, process.env.EMAIL_FROM || '', smtpUser);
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

function parseCapEnv(envKey: string, defaultValue: number): number {
  const raw = (process.env[envKey] || '').trim();
  if (!raw) return defaultValue;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return defaultValue;
  return Math.floor(parsed);
}

export function getEmailSendCapsConfig(): EmailSendCapsConfig {
  return {
    dailyMax: parseCapEnv('EMAIL_MAX_PER_DAY', 400),
    citizenDailyMax: parseCapEnv('EMAIL_MAX_CITIZEN_PER_DAY', 250),
    citizenHourlyMax: parseCapEnv('EMAIL_MAX_CITIZEN_PER_HOUR', 60),
    registrationHourlyMax: parseCapEnv('EMAIL_MAX_REGISTRATION_PER_HOUR', 10),
  };
}

export function classifyEmailNotification(notificationType: EmailNotificationType): EmailCapClass {
  if (notificationType === 'REGISTRATION_CITIZEN') return 'REGISTRATION';
  if (
    notificationType === 'COMPLAINT_RECEIVED_CITIZEN' ||
    notificationType === 'COMPLAINT_STATUS_CITIZEN'
  ) {
    return 'CITIZEN';
  }
  return 'STAFF';
}

let customTransportOverride: SmtpTransportHandler | null = null;
let capReserveQueue: Promise<void> = Promise.resolve();

function runWithCapLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = capReserveQueue.then(fn, fn);
  capReserveQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export class EmailService {
  /** Injects a fake transport for isolated automated tests (never use real SMTP in tests). */
  static setSmtpTransportOverride(handler: SmtpTransportHandler | null) {
    customTransportOverride = handler;
  }

  static hasTransportOverride(): boolean {
    return Boolean(customTransportOverride);
  }

  static buildSmtpTransportOptions(config?: {
    host?: string;
    port?: number;
    user?: string;
    pass?: string;
  }) {
    const host = (config?.host ?? process.env.SMTP_HOST ?? '').trim();
    const port = config?.port ?? Number((process.env.SMTP_PORT || '587').trim());
    const user = (config?.user ?? process.env.SMTP_USER ?? '').trim();
    const pass = normalizeSmtpPassword(host, config?.pass ?? process.env.SMTP_PASS ?? '');
    return {
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000,
    };
  }

  static async getSendCapUsage(now: Date = new Date(), excludeLogId?: string): Promise<EmailSendCapUsage> {
    const limits = getEmailSendCapsConfig();
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const pendingCutoff = new Date(now.getTime() - 2 * 60 * 1000);
    const mode =
      (process.env.EMAIL_MODE || 'simulated').trim().toLowerCase() === 'real' ? 'real' : 'simulated';

    const buildWhere = (since: Date, typeFilter?: object) => ({
      ...(excludeLogId ? { id: { not: excludeLogId } } : {}),
      ...(typeFilter || {}),
      OR: [
        { status: 'SENT', sent_at: { gte: since } },
        { status: 'PENDING', created_at: { gte: pendingCutoff } },
      ],
    });

    const [dailySent, citizenDailySent, citizenHourlySent, registrationHourlySent] = await Promise.all([
      prisma.emailNotificationLog.count({
        where: buildWhere(dayAgo),
      }),
      prisma.emailNotificationLog.count({
        where: buildWhere(dayAgo, {
          notification_type: {
            in: ['REGISTRATION_CITIZEN', 'COMPLAINT_RECEIVED_CITIZEN', 'COMPLAINT_STATUS_CITIZEN'],
          },
        }),
      }),
      prisma.emailNotificationLog.count({
        where: buildWhere(hourAgo, {
          notification_type: { in: ['COMPLAINT_RECEIVED_CITIZEN', 'COMPLAINT_STATUS_CITIZEN'] },
        }),
      }),
      prisma.emailNotificationLog.count({
        where: buildWhere(hourAgo, {
          notification_type: 'REGISTRATION_CITIZEN',
        }),
      }),
    ]);

    return {
      capsApply: mode === 'real',
      limits,
      counts: {
        dailySent,
        citizenDailySent,
        citizenHourlySent,
        registrationHourlySent,
      },
    };
  }

  private static async checkRealSendCap(
    notificationType: EmailNotificationType,
    excludeLogId?: string
  ): Promise<string | null> {
    const usage = await this.getSendCapUsage(new Date(), excludeLogId);
    const cls = classifyEmailNotification(notificationType);
    const { limits, counts } = usage;

    if (cls === 'REGISTRATION' && counts.registrationHourlySent >= limits.registrationHourlyMax) {
      return `Send cap reached (hourly registration). Limit ${limits.registrationHourlyMax}/hr reached.`;
    }
    if (cls === 'CITIZEN' && counts.citizenHourlySent >= limits.citizenHourlyMax) {
      return `Send cap reached (hourly citizen). Limit ${limits.citizenHourlyMax}/hr reached.`;
    }
    if ((cls === 'REGISTRATION' || cls === 'CITIZEN') && counts.citizenDailySent >= limits.citizenDailyMax) {
      return `Send cap reached (daily citizen & registration). Limit ${limits.citizenDailyMax}/day reached.`;
    }
    if (counts.dailySent >= limits.dailyMax) {
      return `Send cap reached (daily total). Limit ${limits.dailyMax}/day reached.`;
    }
    return null;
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

    const transportOpts = this.buildSmtpTransportOptions();
    if (
      !transportOpts.host ||
      !transportOpts.auth.user ||
      !transportOpts.auth.pass ||
      !Number.isFinite(transportOpts.port) ||
      transportOpts.port <= 0
    ) {
      return {
        ok: false,
        error: 'SMTP configuration incomplete (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS required).',
      };
    }

    try {
      const originalHost = transportOpts.host;
      let resolvedHost = originalHost;
      if (net.isIP(originalHost) === 0) {
        try {
          const lookupRes = await dns.promises.lookup(originalHost, { family: 4 });
          if (lookupRes?.address) resolvedHost = lookupRes.address;
        } catch {
          // Fallback cleanly to hostname on IPv6-only networks
          resolvedHost = originalHost;
        }
      }

      const transporter = nodemailer.createTransport({
        ...transportOpts,
        host: resolvedHost,
        ...(resolvedHost !== originalHost ? { tls: { servername: originalHost } } : {}),
      });

      const info = await transporter.sendMail({
        from: stripHeaderNewlines(params.from),
        to: stripHeaderNewlines(params.to),
        ...(params.cc ? { cc: stripHeaderNewlines(params.cc) } : {}),
        subject: stripHeaderNewlines(params.subject),
        html: params.html,
        text: params.text,
      });

      return {
        ok: true,
        messageId: info?.messageId ? String(info.messageId) : `smtp-${Date.now()}`,
      };
    } catch (err: any) {
      const safeErr = sanitizeEmailError(err?.message || err);
      console.warn(`[EMAIL_SERVICE] SMTP delivery failed: ${safeErr}`);
      return {
        ok: false,
        error: safeErr,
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

    const cleanEmail = stripHeaderNewlines(recipientEmail || '');
    const cleanCc =
      ccEmail && isValidEmailAddress(ccEmail) && ccEmail.trim().toLowerCase() !== cleanEmail.toLowerCase()
        ? stripHeaderNewlines(ccEmail)
        : null;
    const safeSubject = stripHeaderNewlines(subject);

    const providerStatus = getEmailProviderStatus();

    try {
      // 1. Duplicate/idempotency check unless retrying an explicitly claimed row
      const existing = existingLogId
        ? await prisma.emailNotificationLog.findUnique({ where: { id: existingLogId } })
        : await prisma.emailNotificationLog.findUnique({ where: { idempotency_key: idempotencyKey } });

      if (!existingLogId && existing && ['SENT', 'SIMULATED', 'PENDING'].includes(existing.status)) {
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
                subject: safeSubject.slice(0, 200),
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
                recipient_email: cleanEmail,
                provider: 'simulated',
                status: 'SIMULATED',
                cc: cleanCc,
                subject: safeSubject.slice(0, 200),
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
                subject: safeSubject.slice(0, 200),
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
                recipient_email: cleanEmail,
                provider: 'smtp',
                status: 'FAILED',
                subject: safeSubject.slice(0, 200),
                html_preview: html.slice(0, 12000),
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
                subject: safeSubject.slice(0, 200),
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

      // 4b + 5. Atomically check send caps (counting SENT + fresh <2m PENDING) and reserve PENDING slot
      // before launching concurrent SMTP delivery outside the lock.
      const reservation = await runWithCapLock(async () => {
        const latestExisting = existingLogId
          ? await prisma.emailNotificationLog.findUnique({ where: { id: existingLogId } })
          : await prisma.emailNotificationLog.findUnique({ where: { idempotency_key: idempotencyKey } });

        if (!existingLogId && latestExisting && ['SENT', 'SIMULATED', 'PENDING'].includes(latestExisting.status)) {
          return {
            kind: 'EARLY' as const,
            result: {
              success: true,
              status: latestExisting.status as EmailSendResult['status'],
              deduplicated: true,
              logId: latestExisting.id,
              provider: latestExisting.provider,
              providerMessageId: latestExisting.provider_message_id,
            } satisfies EmailSendResult,
          };
        }

        const capReason = await this.checkRealSendCap(notificationType, existingLogId);
        if (capReason) {
          const safeCapErr = sanitizeEmailError(capReason);
          const log = latestExisting
            ? await prisma.emailNotificationLog.update({
                where: { id: latestExisting.id },
                data: {
                  recipient_email: cleanEmail,
                  cc: cleanCc,
                  provider: 'smtp',
                  status: 'FAILED',
                  subject: safeSubject.slice(0, 200),
                  html_preview: html.slice(0, 12000),
                  error_message: safeCapErr,
                  attempt_count: existingLogId ? latestExisting.attempt_count : latestExisting.attempt_count + 1,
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
                  subject: safeSubject.slice(0, 200),
                  html_preview: html.slice(0, 12000),
                  provider: 'smtp',
                  status: 'FAILED',
                  idempotency_key: idempotencyKey,
                  attempt_count: 1,
                  error_message: safeCapErr,
                },
              });
          return {
            kind: 'EARLY' as const,
            result: {
              success: false,
              status: 'FAILED' as const,
              logId: log.id,
              provider: 'smtp',
              error: safeCapErr,
            } satisfies EmailSendResult,
          };
        }

        const reserved = latestExisting
          ? await prisma.emailNotificationLog.update({
              where: { id: latestExisting.id },
              data: {
                recipient_email: cleanEmail,
                status: 'PENDING',
                provider: 'smtp',
                cc: cleanCc,
                subject: safeSubject.slice(0, 200),
                html_preview: html.slice(0, 12000),
                attempt_count: existingLogId ? latestExisting.attempt_count : latestExisting.attempt_count + 1,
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
                subject: safeSubject.slice(0, 200),
                html_preview: html.slice(0, 12000),
                provider: 'smtp',
                status: 'PENDING',
                idempotency_key: idempotencyKey,
                attempt_count: 1,
              },
            });
        return { kind: 'RESERVED' as const, pendingLog: reserved };
      });

      if (reservation.kind === 'EARLY') {
        return reservation.result;
      }
      const pendingLog = reservation.pendingLog;

      const effectiveCc = cleanCc && !isSyntheticNonRoutableEmail(cleanCc) ? cleanCc : undefined;
      const delivery = await this.deliverViaSmtp({
        from: providerStatus.fromAddress,
        to: cleanEmail,
        cc: effectiveCc,
        subject: safeSubject,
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
      if (!existingLogId && err?.code === 'P2002') {
        const winner = await prisma.emailNotificationLog
          .findUnique({ where: { idempotency_key: idempotencyKey } })
          .catch(() => null);
        if (winner) {
          return {
            success: winner.status !== 'FAILED',
            status: winner.status as EmailSendResult['status'],
            deduplicated: true,
            logId: winner.id,
            provider: winner.provider,
            providerMessageId: winner.provider_message_id,
          };
        }
      }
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
      created_at: Date;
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
    let targetRecipient = claimedLog.recipient_email;
    let subjectToSend = claimedLog.subject;
    let htmlToSend = claimedLog.html_preview;

    if (claimedLog.recipient_email === ADMIN_UNCONFIGURED_PLACEHOLDER) {
      const resolvedAdmin = getAdminNotificationEmail();
      if (!isValidEmailAddress(resolvedAdmin)) {
        const providerStatus = getEmailProviderStatus();
        const errMsg = sanitizeEmailError('ADMIN_NOTIFICATION_EMAIL is not configured in environment.');
        await prisma.emailNotificationLog.update({
          where: { id: claimedLog.id },
          data: {
            recipient_email: ADMIN_UNCONFIGURED_PLACEHOLDER,
            status: 'FAILED',
            error_message: errMsg,
          },
        });
        return {
          success: false,
          status: 'FAILED',
          logId: claimedLog.id,
          provider: providerStatus.provider,
          error: errMsg,
        };
      }

      targetRecipient = resolvedAdmin;
      if (!htmlToSend && claimedLog.complaint_id) {
        const complaintRow = await prisma.complaint.findUnique({ where: { id: claimedLog.complaint_id } });
        if (complaintRow) {
          const providerStatus = getEmailProviderStatus();
          const restricted = await this.isComplaintRestricted(complaintRow);
          const tpl = renderNewComplaintAdminEmail({
            complaintToken: complaintRow.complaint_id,
            category: complaintRow.category,
            description: complaintRow.description || complaintRow.original_text,
            priority: complaintRow.priority,
            dashboardUrl: `${getAppBaseUrl()}/admin/case/${encodeURIComponent(complaintRow.id)}`,
            sensitive: restricted,
            simulated: providerStatus.mode !== 'real',
          });
          subjectToSend = tpl.subject;
          htmlToSend = tpl.html;
        }
      }
    }

    const retryRes = await this.sendTransactionalEmail({
      complaintId: claimedLog.complaint_id,
      complaintToken: claimedLog.complaint_token,
      recipientUserId: claimedLog.recipient_user_id,
      recipientEmail: targetRecipient,
      ccEmail: claimedLog.cc,
      recipientRole: claimedLog.recipient_role,
      notificationType: (claimedLog.notification_type as EmailNotificationType) || 'NEW_COMPLAINT',
      subject: subjectToSend,
      html: htmlToSend || `<p>${stripHtmlToText(subjectToSend)}</p>`,
      idempotencyKey: claimedLog.idempotency_key,
      existingLogId: claimedLog.id,
    });

    if (
      claimedLog.notification_type === 'OFFICER_BACKLOG_SUMMARY' &&
      (retryRes.status === 'SENT' || retryRes.status === 'SIMULATED')
    ) {
      const parts = claimedLog.idempotency_key.split(':');
      const tType = parts[1];
      const tId = parts[2];
      if ((tType === 'department' || tType === 'officer') && tId) {
        const listedToClear = await prisma.complaint.findMany({
          where: {
            needs_officer: true,
            status: { notIn: ['RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'CLOSED', 'CANCELLED_WITH_REASON'] },
            created_at: { lte: claimedLog.created_at },
            ...(tType === 'department' ? { department_id: tId } : { assigned_officer_id: tId }),
          },
          orderBy: { created_at: 'desc' },
          take: 25,
          select: { id: true },
        });
        if (listedToClear.length > 0) {
          await prisma.complaint
            .updateMany({
              where: { id: { in: listedToClear.map((x) => x.id) } },
              data: { needs_officer: false },
            })
            .catch(() => {});
        }
      }
    }

    return retryRes;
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
              recipient_email: ADMIN_UNCONFIGURED_PLACEHOLDER,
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

  /**
   * Shared recipient resolver (reused by both new-complaint officer alert and assignment alerts).
   * Resolves ONLY from admin-configured Officer.configured_email or Department.officer_email
   * (verification link is NOT required). Never trusts seeded Department.contact_email or Officer.user.email.
   * Synthetic non-routable domains remain safely simulated in sendTransactionalEmail.
   */
  private static resolveVerifiedRecipient(params: {
    mode: 'NEW_COMPLAINT_OFFICER' | 'ASSIGN_DEPARTMENT' | 'ASSIGN_OFFICER';
    department: {
      name: string;
      officer_name: string | null;
      officer_email: string | null;
      verified_at?: Date | null;
    } | null;
    officer: {
      configured_email: string | null;
      verified_at?: Date | null;
      user?: { name: string } | null;
    } | null;
  }): {
    verifiedEmail: string | null;
    officerDisplayName: string | null;
    recipientRole: 'FIELD_OFFICER' | 'DEPARTMENT_OFFICER';
  } {
    const { mode, department, officer } = params;
    const officerConfigured =
      officer?.configured_email && isValidEmailAddress(officer.configured_email)
        ? officer.configured_email.trim()
        : null;
    const deptConfigured =
      department?.officer_email && isValidEmailAddress(department.officer_email)
        ? department.officer_email.trim()
        : null;

    if (mode === 'ASSIGN_DEPARTMENT') {
      if (deptConfigured) {
        return {
          verifiedEmail: deptConfigured,
          officerDisplayName: department?.officer_name || null,
          recipientRole: 'DEPARTMENT_OFFICER',
        };
      }
      if (officerConfigured) {
        return {
          verifiedEmail: officerConfigured,
          officerDisplayName: officer?.user?.name || null,
          recipientRole: 'FIELD_OFFICER',
        };
      }
      return { verifiedEmail: null, officerDisplayName: null, recipientRole: 'DEPARTMENT_OFFICER' };
    }

    // NEW_COMPLAINT_OFFICER & ASSIGN_OFFICER: admin-configured officer email first, else department officer email
    if (officerConfigured) {
      return {
        verifiedEmail: officerConfigured,
        officerDisplayName: officer?.user?.name || department?.officer_name || null,
        recipientRole: 'FIELD_OFFICER',
      };
    }
    if (deptConfigured) {
      return {
        verifiedEmail: deptConfigured,
        officerDisplayName: department?.officer_name || officer?.user?.name || null,
        recipientRole: 'DEPARTMENT_OFFICER',
      };
    }
    return {
      verifiedEmail: null,
      officerDisplayName: null,
      recipientRole: mode === 'ASSIGN_OFFICER' ? 'FIELD_OFFICER' : 'DEPARTMENT_OFFICER',
    };
  }

  private static async createSkippedLog(params: {
    complaintId?: string | null;
    complaintToken?: string | null;
    recipientUserId?: string | null;
    recipientEmail: string;
    recipientRole: string;
    notificationType: EmailNotificationType;
    status: 'SKIPPED_NO_OFFICER' | 'SKIPPED_NO_RECIPIENT';
    subject: string;
    ccEmail: string | null;
    skipKey: string;
    provider: string;
    reason: string;
  }): Promise<EmailSendResult> {
    const existingSkip = await prisma.emailNotificationLog.findUnique({
      where: { idempotency_key: params.skipKey },
    });
    if (!existingSkip) {
      try {
        const skipLog = await prisma.emailNotificationLog.create({
          data: {
            complaint_id: params.complaintId || null,
            complaint_token: params.complaintToken || null,
            recipient_user_id: params.recipientUserId || null,
            recipient_email: params.recipientEmail,
            cc: params.ccEmail,
            recipient_role: params.recipientRole,
            notification_type: params.notificationType,
            subject: stripHeaderNewlines(params.subject).slice(0, 200),
            provider: params.provider,
            status: params.status,
            idempotency_key: params.skipKey,
            attempt_count: 1,
            error_message: sanitizeEmailError(params.reason),
          },
        });
        return {
          success: true,
          status: params.status,
          logId: skipLog.id,
          provider: params.provider,
        };
      } catch (err: any) {
        if (err?.code === 'P2002') {
          const dup = await prisma.emailNotificationLog.findUnique({
            where: { idempotency_key: params.skipKey },
          });
          if (dup) {
            return {
              success: true,
              status: params.status,
              deduplicated: true,
              logId: dup.id,
              provider: dup.provider,
            };
          }
        }
        throw err;
      }
    }
    return {
      success: true,
      status: params.status,
      deduplicated: true,
      logId: existingSkip.id,
      provider: existingSkip.provider,
    };
  }

  private static async recordSkippedNoOfficer(params: {
    complaintId: string;
    complaintToken: string;
    priority: string;
    departmentName?: string | null;
    notificationType: 'NEW_COMPLAINT_OFFICER' | 'ASSIGN_DEPARTMENT' | 'ASSIGN_OFFICER';
    recipientRole: 'FIELD_OFFICER' | 'DEPARTMENT_OFFICER';
    ccEmail: string | null;
    skipKey: string;
    provider: string;
  }): Promise<EmailSendResult> {
    await prisma.complaint
      .update({ where: { id: params.complaintId }, data: { needs_officer: true } })
      .catch(() => {});

    return this.createSkippedLog({
      complaintId: params.complaintId,
      complaintToken: params.complaintToken,
      recipientEmail: '(missing-officer-email)',
      recipientRole: params.recipientRole,
      notificationType: params.notificationType,
      status: 'SKIPPED_NO_OFFICER',
      subject: `[JanSahayak AI] Needs Officer Assignment #${params.complaintToken} (${params.priority})`,
      ccEmail: params.ccEmail,
      skipKey: params.skipKey,
      provider: params.provider,
      reason: `No admin-configured officer email found for ${params.departmentName || 'department'}; flagged Needs officer.`,
    });
  }

  private static async findSentNotificationMatch(params: {
    complaintId: string;
    recipientEmail: string;
    notificationTypes: EmailNotificationType[];
  }) {
    const target = params.recipientEmail.trim().toLowerCase();
    const candidates = await prisma.emailNotificationLog.findMany({
      where: {
        complaint_id: params.complaintId,
        notification_type: { in: params.notificationTypes },
        status: { in: ['SENT', 'SIMULATED', 'PENDING'] },
      },
      orderBy: { created_at: 'desc' },
    });
    return candidates.find((row) => row.recipient_email.trim().toLowerCase() === target) || null;
  }

  private static extractOfficerEmailContext(c: {
    category: string;
    description: string | null;
    original_text: string;
    location: string | null;
    ai_extracted_json: string | null;
    created_at: Date;
    citizen?: { name: string | null } | null;
    zone?: { name: string | null; zone_code: string | null } | null;
  }) {
    let parsedTitle = '';
    if (c.ai_extracted_json) {
      try {
        const parsed = JSON.parse(c.ai_extracted_json);
        if (parsed && typeof parsed.title === 'string' && parsed.title.trim()) {
          parsedTitle = parsed.title.trim();
        }
      } catch {}
    }
    const rawDesc = (c.description || c.original_text || '').trim();
    const complaintTitle =
      parsedTitle || (rawDesc.length > 0 ? rawDesc.slice(0, 80) : c.category);
    const wardLabel =
      c.zone?.zone_code && c.zone?.name
        ? `${c.zone.zone_code} - ${c.zone.name}`
        : c.zone?.name || c.zone?.zone_code || '';
    const locationText = [wardLabel, (c.location || '').trim()]
      .filter(Boolean)
      .join(', ');
    return {
      citizenName: c.citizen?.name || null,
      complaintTitle,
      locationText: locationText || null,
      submittedAt: c.created_at,
    };
  }

  // ---------------------------------------------------------------------------
  // FEATURE 1B: New Complaint Notification -> Verified Department Officer only (no CC)
  // ---------------------------------------------------------------------------
  static async notifyNewComplaintOfficer(complaintId: string): Promise<EmailSendResult> {
    const providerStatus = getEmailProviderStatus();
    try {
      const c = await prisma.complaint.findUnique({
        where: { id: complaintId },
        include: {
          department: true,
          citizen: { select: { name: true } },
          zone: { select: { name: true, zone_code: true } },
          assigned_officer: { include: { user: { select: { name: true } } } },
        },
      });
      if (!c) {
        return { success: false, status: 'FAILED', provider: providerStatus.provider, error: 'Complaint not found' };
      }

      const { verifiedEmail, officerDisplayName, recipientRole } = this.resolveVerifiedRecipient({
        mode: 'NEW_COMPLAINT_OFFICER',
        department: c.department,
        officer: c.assigned_officer,
      });

      if (!verifiedEmail) {
        return await this.recordSkippedNoOfficer({
          complaintId: c.id,
          complaintToken: c.complaint_id,
          priority: c.priority,
          departmentName: c.department?.name || null,
          notificationType: 'NEW_COMPLAINT_OFFICER',
          recipientRole,
          ccEmail: null,
          skipKey: `NEW_COMPLAINT_OFFICER:${c.id}:SKIPPED_NO_OFFICER`,
          provider: providerStatus.provider,
        });
      }

      // No double mail at creation if assignment email was already sent/simulated to this recipient
      const alreadyNotifiedByAssignment = await this.findSentNotificationMatch({
        complaintId: c.id,
        recipientEmail: verifiedEmail,
        notificationTypes: ['ASSIGN_OFFICER', 'ASSIGN_DEPARTMENT'],
      });
      if (alreadyNotifiedByAssignment) {
        return {
          success: true,
          status: alreadyNotifiedByAssignment.status as EmailSendResult['status'],
          deduplicated: true,
          logId: alreadyNotifiedByAssignment.id,
          provider: alreadyNotifiedByAssignment.provider,
          providerMessageId: alreadyNotifiedByAssignment.provider_message_id,
        };
      }

      const restricted = await this.isComplaintRestricted(c);
      const emailCtx = this.extractOfficerEmailContext(c);
      const tpl = renderNewComplaintOfficerEmail({
        recipientName: officerDisplayName,
        departmentName: c.department?.name || null,
        citizenName: restricted ? null : emailCtx.citizenName,
        complaintTitle: restricted ? null : emailCtx.complaintTitle,
        locationText: restricted ? null : emailCtx.locationText,
        submittedAt: emailCtx.submittedAt,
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
        recipientEmail: verifiedEmail,
        ccEmail: isValidEmailAddress(getAdminNotificationEmail()) ? getAdminNotificationEmail() : null,
        recipientRole,
        notificationType: 'NEW_COMPLAINT_OFFICER',
        subject: tpl.subject,
        html: tpl.html,
        idempotencyKey: `NEW_COMPLAINT_OFFICER:${c.id}:${verifiedEmail.toLowerCase()}`,
      });
    } catch (err) {
      return { success: false, status: 'FAILED', provider: providerStatus.provider, error: sanitizeEmailError(err) };
    }
  }

  private static mapStatusToCitizenBucket(
    status: string
  ): CitizenVisibleStatusBucket | 'OPEN' | 'ASSIGNED_STATE' {
    switch (String(status || '').trim().toUpperCase()) {
      case 'DRAFT':
      case 'REGISTERED':
        return 'OPEN';
      case 'ASSIGNED':
        return 'ASSIGNED_STATE';
      case 'WAITING_FOR_CITIZEN_INFORMATION':
        return 'INFO_REQUESTED';
      case 'ESCALATED':
        return 'ESCALATED';
      case 'RESOLUTION_REPORTED':
      case 'CITIZEN_NOTIFIED':
        return 'RESOLVED';
      case 'CLOSED':
        return 'CLOSED';
      case 'REOPENED':
        return 'REOPENED';
      case 'CANCELLED_WITH_REASON':
        return 'CANCELLED';
      default:
        // TRIAGED, HUMAN_REVIEW_REQUIRED, INSPECTION_PENDING, ACTION_PLANNED, APPROVAL_PENDING, WORK_ASSIGNED, VERIFICATION_PENDING, WAITING_FOR_EXTERNAL_AGENCY, DUPLICATE_RELATED
        return 'IN_PROGRESS';
    }
  }

  private static async resolveOrSkipCitizenEmail(params: {
    complaintId?: string | null;
    complaintToken?: string | null;
    citizenId: string;
    rawCitizenEmail?: string | null;
    notificationType: 'REGISTRATION_CITIZEN' | 'COMPLAINT_RECEIVED_CITIZEN' | 'COMPLAINT_STATUS_CITIZEN';
    defaultSubject: string;
    skipKey: string;
    provider: string;
  }): Promise<{ email: string } | { skipped: EmailSendResult }> {
    const rawEmail = (params.rawCitizenEmail || '').trim();
    if (!rawEmail) {
      return {
        skipped: await this.createSkippedLog({
          complaintId: params.complaintId,
          complaintToken: params.complaintToken,
          recipientUserId: params.citizenId,
          recipientEmail: '(no-citizen-email)',
          recipientRole: 'CITIZEN',
          notificationType: params.notificationType,
          status: 'SKIPPED_NO_RECIPIENT',
          subject: params.defaultSubject,
          ccEmail: null,
          skipKey: params.skipKey,
          provider: params.provider,
          reason: 'Citizen email address is missing on user record; no email sent.',
        }),
      };
    }

    if (!isValidEmailAddress(rawEmail)) {
      return {
        skipped: await this.createSkippedLog({
          complaintId: params.complaintId,
          complaintToken: params.complaintToken,
          recipientUserId: params.citizenId,
          recipientEmail: '(invalid-citizen-email)',
          recipientRole: 'CITIZEN',
          notificationType: params.notificationType,
          status: 'SKIPPED_NO_RECIPIENT',
          subject: params.defaultSubject,
          ccEmail: null,
          skipKey: params.skipKey,
          provider: params.provider,
          reason: 'Citizen email address is invalid; no email sent.',
        }),
      };
    }

    if (isSyntheticNonRoutableEmail(rawEmail)) {
      return {
        skipped: await this.createSkippedLog({
          complaintId: params.complaintId,
          complaintToken: params.complaintToken,
          recipientUserId: params.citizenId,
          recipientEmail: rawEmail,
          recipientRole: 'CITIZEN',
          notificationType: params.notificationType,
          status: 'SKIPPED_NO_RECIPIENT',
          subject: params.defaultSubject,
          ccEmail: null,
          skipKey: params.skipKey,
          provider: params.provider,
          reason: 'Synthetic/non-routable demo citizen email skipped; no external email sent.',
        }),
      };
    }

    return { email: rawEmail };
  }

  // ---------------------------------------------------------------------------
  // FEATURE 1E (Task 6): Citizen Registration Welcome Email
  // - Sends once after self-signup to registering citizen alone (no CC/BCC/admin copy)
  // - Contains no password, token, credential link, or extra PII; links plain APP_BASE_URL
  // ---------------------------------------------------------------------------
  static async notifyCitizenRegistered(
    userId: string,
    language?: string | null
  ): Promise<EmailSendResult> {
    const providerStatus = getEmailProviderStatus();
    try {
      const u = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, email: true, role: true },
      });
      if (!u) {
        return { success: false, status: 'FAILED', provider: providerStatus.provider, error: 'User not found' };
      }

      const recipientCheck = await this.resolveOrSkipCitizenEmail({
        complaintId: null,
        complaintToken: null,
        citizenId: u.id,
        rawCitizenEmail: u.email,
        notificationType: 'REGISTRATION_CITIZEN',
        defaultSubject: '[JanSahayak AI] Citizen Account Registered',
        skipKey: `REGISTRATION_CITIZEN:${u.id}:SKIPPED_NO_RECIPIENT`,
        provider: providerStatus.provider,
      });
      if ('skipped' in recipientCheck) {
        return recipientCheck.skipped;
      }

      const tpl = renderCitizenRegistrationEmail({
        citizenName: u.name,
        language,
        appUrl: getAppBaseUrl(),
        simulated: providerStatus.mode !== 'real',
      });

      return await this.sendTransactionalEmail({
        complaintId: null,
        complaintToken: null,
        recipientUserId: u.id,
        recipientEmail: recipientCheck.email,
        ccEmail: isValidEmailAddress(getAdminNotificationEmail()) ? getAdminNotificationEmail() : null,
        recipientRole: 'CITIZEN',
        notificationType: 'REGISTRATION_CITIZEN',
        subject: tpl.subject,
        html: tpl.html,
        idempotencyKey: `REGISTRATION_CITIZEN:${u.id}:${recipientCheck.email.toLowerCase()}`,
      });
    } catch (err) {
      return { success: false, status: 'FAILED', provider: providerStatus.provider, error: sanitizeEmailError(err) };
    }
  }

  // ---------------------------------------------------------------------------
  // FEATURE 1C (Task 3): Citizen Confirmation Email when Complaint is Saved
  // - Sent to citizen's registered email alone (no CC/BCC/staff)
  // - Missing, invalid, or synthetic citizen emails log SKIPPED_NO_RECIPIENT (non-retryable)
  // ---------------------------------------------------------------------------
  static async notifyComplaintReceivedCitizen(complaintId: string): Promise<EmailSendResult> {
    const providerStatus = getEmailProviderStatus();
    try {
      const c = await prisma.complaint.findUnique({
        where: { id: complaintId },
        include: { citizen: { select: { id: true, email: true } } },
      });
      if (!c) {
        return { success: false, status: 'FAILED', provider: providerStatus.provider, error: 'Complaint not found' };
      }

      const recipientCheck = await this.resolveOrSkipCitizenEmail({
        complaintId: c.id,
        complaintToken: c.complaint_id,
        citizenId: c.citizen_id,
        rawCitizenEmail: c.citizen?.email,
        notificationType: 'COMPLAINT_RECEIVED_CITIZEN',
        defaultSubject: `[JanSahayak AI] Complaint Received #${c.complaint_id}`,
        skipKey: `COMPLAINT_RECEIVED_CITIZEN:${c.id}:SKIPPED_NO_RECIPIENT`,
        provider: providerStatus.provider,
      });
      if ('skipped' in recipientCheck) {
        return recipientCheck.skipped;
      }

      const restricted = await this.isComplaintRestricted(c);
      const tpl = renderCitizenComplaintReceivedEmail({
        complaintToken: c.complaint_id,
        category: c.category,
        filedAt: c.created_at,
        status: c.status,
        language: c.language,
        trackUrl: `${getAppBaseUrl()}/g/${encodeURIComponent(c.id)}`,
        sensitive: restricted,
        simulated: providerStatus.mode !== 'real',
      });

      return await this.sendTransactionalEmail({
        complaintId: c.id,
        complaintToken: c.complaint_id,
        recipientUserId: c.citizen_id,
        recipientEmail: recipientCheck.email,
        ccEmail: isValidEmailAddress(getAdminNotificationEmail()) ? getAdminNotificationEmail() : null,
        recipientRole: 'CITIZEN',
        notificationType: 'COMPLAINT_RECEIVED_CITIZEN',
        subject: tpl.subject,
        html: tpl.html,
        idempotencyKey: `COMPLAINT_RECEIVED_CITIZEN:${c.id}:${recipientCheck.email.toLowerCase()}`,
      });
    } catch (err) {
      return { success: false, status: 'FAILED', provider: providerStatus.provider, error: sanitizeEmailError(err) };
    }
  }

  // ---------------------------------------------------------------------------
  // FEATURE 1D (Tasks 4 & 5): Citizen Lifecycle Notification
  // - Handles visible status transitions + Task 5 events (ASSIGNED_DEPARTMENT, INFO_REQUESTED, ESCALATED)
  // - Enforces single email per request via priority: ESCALATED > INFO_REQUESTED > RESOLVED/CLOSED/REOPENED/CANCELLED > ASSIGNED_DEPARTMENT > IN_PROGRESS
  // ---------------------------------------------------------------------------
  static async notifyCitizenStatusChange(params: {
    complaintId: string;
    fromStatus?: string | null;
    toStatus?: string | null;
    historyId?: string | null;
    departmentChanged?: boolean;
    firstAssignment?: boolean;
    targetDepartmentId?: string | null;
    targetDepartmentName?: string | null;
    escalationEventId?: string | null;
    isSlaEscalation?: boolean;
    skipDuringCreation?: boolean;
  }): Promise<EmailSendResult> {
    const providerStatus = getEmailProviderStatus();
    try {
      if (params.skipDuringCreation) {
        return { success: true, status: 'SKIPPED_INTERNAL', provider: providerStatus.provider };
      }

      const fromNorm = String(params.fromStatus || '').trim().toUpperCase();
      const toNorm = String(params.toStatus || '').trim().toUpperCase();

      const c = await prisma.complaint.findUnique({
        where: { id: params.complaintId },
        include: {
          citizen: { select: { id: true, email: true } },
          department: { select: { id: true, name: true } },
        },
      });
      if (!c) {
        return { success: false, status: 'FAILED', provider: providerStatus.provider, error: 'Complaint not found' };
      }

      const candidates: CitizenVisibleStatusBucket[] = [];

      // 1. Escalation event (manual transition to ESCALATED or SLA escalation alert)
      if (params.isSlaEscalation || (toNorm === 'ESCALATED' && fromNorm !== 'ESCALATED')) {
        candidates.push('ESCALATED');
      }

      // 2. Citizen information request event (WAITING_FOR_CITIZEN_INFORMATION)
      if (
        toNorm === 'WAITING_FOR_CITIZEN_INFORMATION' &&
        (fromNorm !== 'WAITING_FOR_CITIZEN_INFORMATION' || Boolean(params.historyId))
      ) {
        candidates.push('INFO_REQUESTED');
      }

      // 3 & 5. Task 4 visible status bucket transitions (RESOLVED / CLOSED / REOPENED / CANCELLED / IN_PROGRESS)
      if (toNorm && toNorm !== fromNorm && !params.isSlaEscalation) {
        const toBucket = this.mapStatusToCitizenBucket(toNorm);
        const fromBucket = this.mapStatusToCitizenBucket(fromNorm);
        const normFrom =
          fromBucket === 'ASSIGNED_STATE' || fromBucket === 'INFO_REQUESTED' || fromBucket === 'ESCALATED'
            ? 'IN_PROGRESS'
            : fromBucket;
        if (
          toBucket !== 'OPEN' &&
          toBucket !== 'ASSIGNED_STATE' &&
          toBucket !== 'INFO_REQUESTED' &&
          toBucket !== 'ESCALATED' &&
          normFrom !== toBucket
        ) {
          candidates.push(toBucket);
        }
      }

      // 4. First post-creation department assignment or move to a DIFFERENT department (never officer change inside same dept)
      let allowDeptAssign = Boolean(params.departmentChanged);
      if (!allowDeptAssign && params.firstAssignment) {
        const existingFirstAssign = await prisma.emailNotificationLog.findFirst({
          where: {
            complaint_id: c.id,
            notification_type: 'COMPLAINT_STATUS_CITIZEN',
            idempotency_key: { startsWith: `ASSIGNED_DEPARTMENT:${c.id}:` },
            status: { in: ['SENT', 'SIMULATED', 'PENDING'] },
          },
          select: { id: true },
        });
        allowDeptAssign = !existingFirstAssign;
      }
      if (allowDeptAssign) {
        candidates.push('ASSIGNED_DEPARTMENT');
      }

      if (candidates.length === 0) {
        return { success: true, status: 'SKIPPED_INTERNAL', provider: providerStatus.provider };
      }

      candidates.sort((a, b) => CITIZEN_EVENT_PRIORITY[a] - CITIZEN_EVENT_PRIORITY[b]);
      const winnerBucket = candidates[0];

      const historyKey = (params.historyId || `${c.updated_at.getTime()}`).trim();
      const deptIdResolved = (params.targetDepartmentId || c.department_id || 'dept').trim();
      const deptNameResolved = params.targetDepartmentName ?? c.department?.name ?? null;
      const escKey = (params.escalationEventId || historyKey).trim();

      const buildEventIdempotencyKey = (recipientOrSkip: string): string => {
        if (winnerBucket === 'ESCALATED') {
          return `ESCALATED:${c.id}:${escKey}:${recipientOrSkip}`;
        }
        if (winnerBucket === 'INFO_REQUESTED') {
          return `INFO_REQUESTED:${c.id}:${historyKey}:${recipientOrSkip}`;
        }
        if (winnerBucket === 'ASSIGNED_DEPARTMENT') {
          return `ASSIGNED_DEPARTMENT:${c.id}:${deptIdResolved}:${historyKey}:${recipientOrSkip}`;
        }
        return `COMPLAINT_STATUS_CITIZEN:${c.id}:${toNorm}:${historyKey}:${recipientOrSkip}`;
      };

      const recipientCheck = await this.resolveOrSkipCitizenEmail({
        complaintId: c.id,
        complaintToken: c.complaint_id,
        citizenId: c.citizen_id,
        rawCitizenEmail: c.citizen?.email,
        notificationType: 'COMPLAINT_STATUS_CITIZEN',
        defaultSubject: `[JanSahayak AI] Complaint Status Updated #${c.complaint_id}`,
        skipKey: buildEventIdempotencyKey('SKIPPED_NO_RECIPIENT'),
        provider: providerStatus.provider,
      });
      if ('skipped' in recipientCheck) {
        return { ...recipientCheck.skipped, eventKind: winnerBucket };
      }

      const restricted = await this.isComplaintRestricted(c);
      const tpl = renderCitizenStatusChangeEmail({
        complaintToken: c.complaint_id,
        category: c.category,
        departmentName: deptNameResolved,
        statusBucket: winnerBucket,
        updatedAt: c.updated_at,
        language: c.language,
        trackUrl: `${getAppBaseUrl()}/g/${encodeURIComponent(c.id)}`,
        sensitive: restricted,
        simulated: providerStatus.mode !== 'real',
      });

      const sendResult = await this.sendTransactionalEmail({
        complaintId: c.id,
        complaintToken: c.complaint_id,
        recipientUserId: c.citizen_id,
        recipientEmail: recipientCheck.email,
        ccEmail: isValidEmailAddress(getAdminNotificationEmail()) ? getAdminNotificationEmail() : null,
        recipientRole: 'CITIZEN',
        notificationType: 'COMPLAINT_STATUS_CITIZEN',
        subject: tpl.subject,
        html: tpl.html,
        idempotencyKey: buildEventIdempotencyKey(recipientCheck.email.toLowerCase()),
      });
      return { ...sendResult, eventKind: winnerBucket };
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
    needsPasswordSetup?: boolean;
  }): Promise<EmailSendResult> {
    const providerStatus = getEmailProviderStatus();
    const verifyUrl = `${getAppBaseUrl()}/officer/activate?token=${encodeURIComponent(
      params.rawToken
    )}&type=${encodeURIComponent(params.targetType)}&id=${encodeURIComponent(params.targetId)}`;

    const tpl = renderOfficerVerificationEmail({
      targetLabel: params.targetLabel,
      recipientName: params.recipientName,
      verifyUrl,
      expiresHours: 24,
      needsPasswordSetup: params.needsPasswordSetup,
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
    dedupeIfNewComplaintNotified?: boolean;
  }): Promise<EmailSendResult> {
    const providerStatus = getEmailProviderStatus();
    const adminEmail = getAdminNotificationEmail();
    const ccEmail = isValidEmailAddress(adminEmail) ? adminEmail : null;

    try {
      const c = await prisma.complaint.findUnique({
        where: { id: params.complaintId },
        include: {
          department: true,
          citizen: { select: { name: true } },
          zone: { select: { name: true, zone_code: true } },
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

      const { verifiedEmail, officerDisplayName, recipientRole } = this.resolveVerifiedRecipient({
        mode: params.mode,
        department: targetDept,
        officer: targetOfficer,
      });

      const assignKey = params.assignmentId || targetOfficerId || targetDept?.id || 'dept';

      if (!verifiedEmail) {
        return await this.recordSkippedNoOfficer({
          complaintId: c.id,
          complaintToken: c.complaint_id,
          priority: c.priority,
          departmentName: targetDept?.name || null,
          notificationType: params.mode,
          recipientRole,
          ccEmail,
          skipKey: `${params.mode}:${c.id}:${assignKey}:SKIPPED_NO_OFFICER`,
          provider: providerStatus.provider,
        });
      }

      if (params.dedupeIfNewComplaintNotified && !params.manualSendNow) {
        const alreadySentOnCreate = await this.findSentNotificationMatch({
          complaintId: c.id,
          recipientEmail: verifiedEmail,
          notificationTypes: ['NEW_COMPLAINT_OFFICER'],
        });
        if (alreadySentOnCreate) {
          return {
            success: true,
            status: alreadySentOnCreate.status as EmailSendResult['status'],
            deduplicated: true,
            logId: alreadySentOnCreate.id,
            provider: alreadySentOnCreate.provider,
            providerMessageId: alreadySentOnCreate.provider_message_id,
          };
        }
      }

      // Verified officer email exists -> send assignment email & clear Needs officer flag
      const restricted = await this.isComplaintRestricted(c);
      const emailCtx = this.extractOfficerEmailContext(c);
      const tpl = renderAssignmentEmail({
        eventType: params.mode,
        recipientName: officerDisplayName,
        departmentName: targetDept?.name || null,
        assignedOfficerName: targetOfficer?.user?.name || null,
        citizenName: restricted ? null : emailCtx.citizenName,
        complaintTitle: restricted ? null : emailCtx.complaintTitle,
        locationText: restricted ? null : emailCtx.locationText,
        submittedAt: emailCtx.submittedAt,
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

      if ((result.status === 'SENT' || result.status === 'SIMULATED') && !result.deduplicated) {
        await prisma.complaint
          .update({ where: { id: c.id }, data: { needs_officer: false } })
          .catch(() => {});
      }

      return result;
    } catch (err) {
      return { success: false, status: 'FAILED', provider: providerStatus.provider, error: sanitizeEmailError(err) };
    }
  }

  // ---------------------------------------------------------------------------
  // FEATURE 2B (Task 7): Summary Email to Newly Verified Officer / Department
  // - Queries open waiting complaints (needs_officer=true, not resolved/closed/cancelled)
  // - Sends 1 summary email (up to 25 + "and N more"), CC ADMIN_NOTIFICATION_EMAIL
  // - Clears needs_officer for listed complaints; preserves SKIPPED_NO_OFFICER history
  // ---------------------------------------------------------------------------
  static async notifyVerifiedContactBacklog(params: {
    targetType: 'department' | 'officer';
    targetId: string;
    verifiedAt: Date;
  }): Promise<EmailSendResult> {
    const providerStatus = getEmailProviderStatus();
    const adminEmail = getAdminNotificationEmail();
    const ccEmail = isValidEmailAddress(adminEmail) ? adminEmail : null;

    try {
      let targetLabel = '';
      let verifiedEmail: string | null = null;
      let recipientName: string | null = null;
      let recipientRole: 'DEPARTMENT_OFFICER' | 'FIELD_OFFICER' = 'DEPARTMENT_OFFICER';

      if (params.targetType === 'department') {
        const dept = await prisma.department.findUnique({ where: { id: params.targetId } });
        if (!dept) {
          return { success: false, status: 'FAILED', provider: providerStatus.provider, error: 'Department not found' };
        }
        const resolved = this.resolveVerifiedRecipient({
          mode: 'ASSIGN_DEPARTMENT',
          department: dept,
          officer: null,
        });
        verifiedEmail = resolved.verifiedEmail;
        recipientName = resolved.officerDisplayName;
        recipientRole = 'DEPARTMENT_OFFICER';
        targetLabel = `${dept.name} (${dept.code})`;
      } else {
        const off = await prisma.officer.findUnique({
          where: { id: params.targetId },
          include: { user: { select: { name: true } }, department: { select: { name: true, code: true } } },
        });
        if (!off) {
          return { success: false, status: 'FAILED', provider: providerStatus.provider, error: 'Officer not found' };
        }
        const resolved = this.resolveVerifiedRecipient({
          mode: 'ASSIGN_OFFICER',
          department: null,
          officer: off,
        });
        verifiedEmail = resolved.verifiedEmail;
        recipientName = resolved.officerDisplayName;
        recipientRole = 'FIELD_OFFICER';
        targetLabel = `${off.user?.name || off.designation}${off.department ? ` · ${off.department.name}` : ''}`;
      }

      if (!verifiedEmail) {
        return {
          success: true,
          status: 'SKIPPED_INTERNAL',
          provider: providerStatus.provider,
        };
      }

      const openWaiting = await prisma.complaint.findMany({
        where: {
          needs_officer: true,
          status: {
            notIn: ['RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'CLOSED', 'CANCELLED_WITH_REASON'],
          },
          ...(params.targetType === 'department'
            ? { department_id: params.targetId }
            : { assigned_officer_id: params.targetId }),
        },
        orderBy: { created_at: 'desc' },
        select: {
          id: true,
          complaint_id: true,
          category: true,
          priority: true,
          description: true,
          original_text: true,
          sensitive_flag: true,
          identity_protection_flag: true,
        },
      });

      if (openWaiting.length === 0) {
        return {
          success: true,
          status: 'SKIPPED_INTERNAL',
          provider: providerStatus.provider,
        };
      }

      const restrictedMasterRows = await prisma.grievanceCategoryMaster
        .findMany({
          where: { OR: [{ sensitive: true }, { identity_hiding: true }] },
          select: { category: true },
        })
        .catch(() => []);
      const restrictedCats = new Set(
        restrictedMasterRows.map((r) => String(r.category || '').trim().toLowerCase())
      );

      const listed = openWaiting.slice(0, 25);
      const items: BacklogComplaintItem[] = listed.map((c) => {
        const isRestricted =
          c.sensitive_flag ||
          c.identity_protection_flag ||
          restrictedCats.has(String(c.category || '').trim().toLowerCase());
        if (isRestricted) {
          return {
            complaintToken: c.complaint_id,
            priority: c.priority,
            sensitive: true,
            category: null,
            summary: null,
          };
        }
        return {
          complaintToken: c.complaint_id,
          priority: c.priority,
          sensitive: false,
          category: c.category,
          summary: c.description || c.original_text,
        };
      });

      const tpl = renderVerifiedOfficerBacklogEmail({
        targetLabel,
        recipientName,
        items,
        totalCount: openWaiting.length,
        dashboardUrl: `${getAppBaseUrl()}/admin`,
        simulated: providerStatus.mode !== 'real',
      });

      const verifiedStamp = params.verifiedAt.getTime();
      const result = await this.sendTransactionalEmail({
        complaintId: null,
        complaintToken: null,
        recipientEmail: verifiedEmail,
        ccEmail,
        recipientRole,
        notificationType: 'OFFICER_BACKLOG_SUMMARY',
        subject: tpl.subject,
        html: tpl.html,
        idempotencyKey: `OFFICER_BACKLOG_SUMMARY:${params.targetType}:${params.targetId}:${verifiedStamp}:${verifiedEmail.toLowerCase()}`,
      });

      if ((result.status === 'SENT' || result.status === 'SIMULATED') && !result.deduplicated) {
        await prisma.complaint
          .updateMany({
            where: { id: { in: listed.map((c) => c.id) } },
            data: { needs_officer: false },
          })
          .catch(() => {});
      }

      return result;
    } catch (err) {
      return { success: false, status: 'FAILED', provider: providerStatus.provider, error: sanitizeEmailError(err) };
    }
  }

  /**
   * Sends a one-time login verification OTP using the configured SMTP transport.
   * NEVER stores or logs the plaintext OTP code. Respects EMAIL_MODE=simulated safely.
   */
  static async sendLoginOtpEmail(params: {
    recipientEmail: string;
    recipientName?: string | null;
    otpCode: string;
    expiresMinutes?: number;
    portalLabel: string;
    language?: string | null;
  }): Promise<{
    success: boolean;
    status: 'SENT' | 'SIMULATED' | 'FAILED';
    provider: string;
    error?: string;
  }> {
    const providerStatus = getEmailProviderStatus();
    const to = stripHeaderNewlines(params.recipientEmail).toLowerCase();
    if (!isValidEmailAddress(to) || isSyntheticNonRoutableEmail(to)) {
      return {
        success: false,
        status: 'FAILED',
        provider: providerStatus.provider,
        error: 'Cannot send OTP to a non-routable or invalid email address.',
      };
    }

    const expiresMinutes = params.expiresMinutes ?? 10;
    const tpl = renderLoginOtpEmail({
      recipientName: params.recipientName,
      otpCode: params.otpCode,
      expiresMinutes,
      portalLabel: params.portalLabel,
      simulated: providerStatus.mode !== 'real',
      language: params.language,
    });

    if (providerStatus.mode !== 'real') {
      return {
        success: true,
        status: 'SIMULATED',
        provider: 'simulated',
      };
    }

    if (!providerStatus.configured) {
      return {
        success: false,
        status: 'FAILED',
        provider: providerStatus.provider,
        error: providerStatus.reason || 'Email SMTP is not configured.',
      };
    }

    const sendRes = await this.deliverViaSmtp({
      from: providerStatus.fromAddress,
      to,
      subject: tpl.subject,
      html: tpl.html,
      text: stripHtmlToText(tpl.html),
    });

    if (!sendRes.ok) {
      return {
        success: false,
        status: 'FAILED',
        provider: 'smtp',
        error: sanitizeEmailError(sendRes.error || 'Failed to deliver OTP email'),
      };
    }

    return {
      success: true,
      status: 'SENT',
      provider: 'smtp',
    };
  }

  /**
   * Sends a citizen feedback request email with a direct rating/dispute link
   * when the grievance enters the final work-progress stage (Stage 8: Closed with Feedback).
   * Strictly idempotent per complaint work cycle.
   */
  static async notifyCitizenFeedbackRequest(
    complaintId: string,
    cycleNumber = 1
  ): Promise<EmailSendResult> {
    const providerStatus = getEmailProviderStatus();
    try {
      const c = await prisma.complaint.findUnique({
        where: { id: complaintId },
        include: {
          citizen: { select: { id: true, name: true, email: true } },
          department: { select: { name: true } },
        },
      });
      if (!c) {
        return { success: false, status: 'FAILED', provider: providerStatus.provider, error: 'Complaint not found' };
      }

      const citizenEmail = String(c.citizen?.email || '').trim().toLowerCase();
      if (!isValidEmailAddress(citizenEmail) || isSyntheticNonRoutableEmail(citizenEmail)) {
        return {
          success: true,
          status: 'SKIPPED_NO_RECIPIENT',
          provider: providerStatus.provider,
        };
      }

      const isSensitive = Boolean(c.sensitive_flag || c.identity_protection_flag);
      const feedbackUrl = `${getAppBaseUrl()}/g/${encodeURIComponent(c.id)}`;
      const tpl = renderCitizenFeedbackRequestEmail({
        recipientName: c.citizen?.name || 'Citizen',
        complaintToken: c.complaint_id,
        category: c.category,
        departmentName: c.department?.name || null,
        feedbackUrl,
        sensitive: isSensitive,
        simulated: providerStatus.mode !== 'real',
        language: c.language || 'en',
      });

      return await this.sendTransactionalEmail({
        complaintId: c.id,
        complaintToken: c.complaint_id,
        recipientEmail: citizenEmail,
        recipientUserId: c.citizen?.id || null,
        recipientRole: 'CITIZEN',
        notificationType: 'FEEDBACK_REQUEST_CITIZEN',
        subject: tpl.subject,
        html: tpl.html,
        idempotencyKey: `FEEDBACK_REQUEST:${c.id}:CYCLE_${cycleNumber}`,
      });
    } catch (err) {
      return {
        success: false,
        status: 'FAILED',
        provider: providerStatus.provider,
        error: sanitizeEmailError(err),
      };
    }
  }

  /**
   * Sends 1 Extension 01 work-update report email to the complaint's citizen (user)
   * AND 1 copy to Administration (ADMIN_NOTIFICATION_EMAIL, falling back to first
   * routable ADMIN account email in DB). Never throws; idempotent per eventId.
   */
  static async notifyWorkUpdateReport(params: {
    eventId: string;
    complaintId: string;
    complaintToken: string;
    complaintTitle: string;
    originalCreatedAt: string;
    oldDueAt?: string | null;
    newDueAt?: string | null;
    dateChanged: boolean;
    oldDepartmentName?: string | null;
    newDepartmentName?: string | null;
    departmentChanged: boolean;
    clearanceStatus: string;
    officerReviewReport: string;
    actorName: string;
    actorRole: string;
  }): Promise<{ citizen: EmailSendResult; admin: EmailSendResult }> {
    const providerStatus = getEmailProviderStatus();
    const fallbackFail = (err: unknown): EmailSendResult => ({
      success: false,
      status: 'FAILED',
      provider: providerStatus.provider,
      error: sanitizeEmailError(err),
    });

    try {
      const c = await prisma.complaint.findUnique({
        where: { id: params.complaintId },
        select: {
          id: true,
          complaint_id: true,
          language: true,
          sensitive_flag: true,
          identity_protection_flag: true,
          citizen: { select: { id: true, name: true, email: true } },
        },
      });

      if (!c) {
        const miss = fallbackFail('Complaint not found');
        return { citizen: miss, admin: miss };
      }

      const isSensitive = Boolean(c.sensitive_flag || c.identity_protection_flag);
      const baseUrl = getAppBaseUrl();
      const citizenUrl = `${baseUrl}/g/${encodeURIComponent(c.id)}`;
      const adminUrl = `${baseUrl}/admin/case/${encodeURIComponent(c.id)}`;

      // Resolve citizen email (1 report to user)
      const citizenEmail = String(c.citizen?.email || '').trim().toLowerCase();
      const sendCitizen = async (): Promise<EmailSendResult> => {
        if (!isValidEmailAddress(citizenEmail) || isSyntheticNonRoutableEmail(citizenEmail)) {
          return {
            success: true,
            status: 'SKIPPED_NO_RECIPIENT',
            provider: providerStatus.provider,
          };
        }
        const tpl = renderWorkUpdateReportEmail({
          audience: 'CITIZEN',
          recipientName: c.citizen?.name || 'Citizen',
          complaintToken: params.complaintToken,
          complaintTitle: params.complaintTitle,
          originalCreatedAt: params.originalCreatedAt,
          oldDueAt: params.oldDueAt,
          newDueAt: params.newDueAt,
          dateChanged: params.dateChanged,
          oldDepartmentName: params.oldDepartmentName,
          newDepartmentName: params.newDepartmentName,
          departmentChanged: params.departmentChanged,
          clearanceStatus: params.clearanceStatus,
          officerReviewReport: params.officerReviewReport,
          actorName: params.actorName,
          actorRole: params.actorRole,
          actionUrl: citizenUrl,
          sensitive: isSensitive,
          simulated: providerStatus.mode !== 'real',
          language: c.language || 'en',
        });
        return this.sendTransactionalEmail({
          complaintId: c.id,
          complaintToken: c.complaint_id,
          recipientEmail: citizenEmail,
          recipientUserId: c.citizen?.id || null,
          recipientRole: 'CITIZEN',
          notificationType: 'WORK_UPDATE_REPORT_CITIZEN',
          subject: tpl.subject,
          html: tpl.html,
          idempotencyKey: `WORK_UPDATE_CITIZEN:${c.id}:${params.eventId}`,
        });
      };

      // Resolve admin email (1 report to administration)
      const sendAdmin = async (): Promise<EmailSendResult> => {
        let adminEmail = getAdminNotificationEmail().toLowerCase();
        let adminUserId: string | null = null;
        if (!isValidEmailAddress(adminEmail) || isSyntheticNonRoutableEmail(adminEmail)) {
          const admins = await prisma.user.findMany({
            where: { role: 'ADMIN' },
            select: { id: true, email: true },
            orderBy: { created_at: 'asc' },
            take: 10,
          });
          const routable = admins.find(
            (a) => isValidEmailAddress(a.email) && !isSyntheticNonRoutableEmail(a.email)
          );
          if (routable) {
            adminEmail = routable.email.trim().toLowerCase();
            adminUserId = routable.id;
          } else {
            adminEmail = '';
          }
        }
        if (!adminEmail) {
          return {
            success: true,
            status: 'SKIPPED_NO_RECIPIENT',
            provider: providerStatus.provider,
          };
        }
        const tpl = renderWorkUpdateReportEmail({
          audience: 'ADMIN',
          complaintToken: params.complaintToken,
          complaintTitle: params.complaintTitle,
          originalCreatedAt: params.originalCreatedAt,
          oldDueAt: params.oldDueAt,
          newDueAt: params.newDueAt,
          dateChanged: params.dateChanged,
          oldDepartmentName: params.oldDepartmentName,
          newDepartmentName: params.newDepartmentName,
          departmentChanged: params.departmentChanged,
          clearanceStatus: params.clearanceStatus,
          officerReviewReport: params.officerReviewReport,
          actorName: params.actorName,
          actorRole: params.actorRole,
          actionUrl: adminUrl,
          sensitive: isSensitive,
          simulated: providerStatus.mode !== 'real',
          language: 'en',
        });
        return this.sendTransactionalEmail({
          complaintId: c.id,
          complaintToken: c.complaint_id,
          recipientEmail: adminEmail,
          recipientUserId: adminUserId,
          recipientRole: 'ADMIN',
          notificationType: 'WORK_UPDATE_REPORT_ADMIN',
          subject: tpl.subject,
          html: tpl.html,
          idempotencyKey: `WORK_UPDATE_ADMIN:${c.id}:${params.eventId}`,
        });
      };

      const [citRes, admRes] = await Promise.allSettled([sendCitizen(), sendAdmin()]);
      return {
        citizen: citRes.status === 'fulfilled' ? citRes.value : fallbackFail(citRes.reason),
        admin: admRes.status === 'fulfilled' ? admRes.value : fallbackFail(admRes.reason),
      };
    } catch (err) {
      const f = fallbackFail(err);
      return { citizen: f, admin: f };
    }
  }

  /**
   * Sends a feedback reminder email for a non-sensitive complaint whose citizen
   * has not replied to the initial completion feedback email.
   */
  static async notifyCitizenFeedbackReminder(
    complaintId: string,
    reminderNumber = 1
  ): Promise<EmailSendResult> {
    const providerStatus = getEmailProviderStatus();
    try {
      const c = await prisma.complaint.findUnique({
        where: { id: complaintId },
        include: {
          citizen: { select: { id: true, name: true, email: true } },
          department: { select: { name: true } },
        },
      });
      if (!c) {
        return { success: false, status: 'FAILED', provider: providerStatus.provider, error: 'Complaint not found' };
      }
      if (c.sensitive_flag || c.identity_protection_flag) {
        return { success: true, status: 'SKIPPED_INTERNAL', provider: providerStatus.provider };
      }

      const citizenEmail = String(c.citizen?.email || '').trim().toLowerCase();
      if (!isValidEmailAddress(citizenEmail) || isSyntheticNonRoutableEmail(citizenEmail)) {
        return { success: true, status: 'SKIPPED_NO_RECIPIENT', provider: providerStatus.provider };
      }

      const feedbackUrl = `${getAppBaseUrl()}/g/${encodeURIComponent(c.id)}`;
      const tpl = renderCitizenFeedbackReminderEmail({
        recipientName: c.citizen?.name || 'Citizen',
        complaintToken: c.complaint_id,
        category: c.category,
        departmentName: c.department?.name || null,
        feedbackUrl,
        reminderNumber,
        simulated: providerStatus.mode !== 'real',
        language: c.language || 'en',
      });

      return await this.sendTransactionalEmail({
        complaintId: c.id,
        complaintToken: c.complaint_id,
        recipientEmail: citizenEmail,
        recipientUserId: c.citizen?.id || null,
        recipientRole: 'CITIZEN',
        notificationType: 'FEEDBACK_REMINDER_CITIZEN',
        subject: tpl.subject,
        html: tpl.html,
        idempotencyKey: `FEEDBACK_REMINDER:${c.id}:R${reminderNumber}`,
      });
    } catch (err) {
      return {
        success: false,
        status: 'FAILED',
        provider: providerStatus.provider,
        error: sanitizeEmailError(err),
      };
    }
  }

  /**
   * Alerts Senior Officer (or Admin fallback) to assign a human reviewer when a
   * sensitive complaint has received no citizen response after work completion.
   * Strictly omits citizen PII and sensitive descriptions.
   */
  static async notifySeniorOfficerSilentSensitive(
    complaintId: string,
    reviewId: string,
    hoursSilent = 0
  ): Promise<EmailSendResult> {
    const providerStatus = getEmailProviderStatus();
    try {
      const c = await prisma.complaint.findUnique({
        where: { id: complaintId },
        include: { department: { select: { name: true } } },
      });
      if (!c) {
        return { success: false, status: 'FAILED', provider: providerStatus.provider, error: 'Complaint not found' };
      }

      let recipientEmail = '';
      let recipientUserId: string | null = null;
      const seniors = await prisma.user.findMany({
        where: { role: { in: ['SENIOR_OFFICER', 'ADMIN'] } },
        select: { id: true, email: true, role: true },
        orderBy: { created_at: 'asc' },
        take: 15,
      });
      const seniorMatch = seniors.find(
        (u) => u.role === 'SENIOR_OFFICER' && isValidEmailAddress(u.email) && !isSyntheticNonRoutableEmail(u.email)
      );
      const envAdmin = getAdminNotificationEmail().toLowerCase();
      const adminMatch = seniors.find(
        (u) => u.role === 'ADMIN' && isValidEmailAddress(u.email) && !isSyntheticNonRoutableEmail(u.email)
      );

      if (seniorMatch) {
        recipientEmail = seniorMatch.email.trim().toLowerCase();
        recipientUserId = seniorMatch.id;
      } else if (isValidEmailAddress(envAdmin) && !isSyntheticNonRoutableEmail(envAdmin)) {
        recipientEmail = envAdmin;
      } else if (adminMatch) {
        recipientEmail = adminMatch.email.trim().toLowerCase();
        recipientUserId = adminMatch.id;
      }

      if (!recipientEmail) {
        return { success: true, status: 'SKIPPED_NO_RECIPIENT', provider: providerStatus.provider };
      }

      const caseUrl = `${getAppBaseUrl()}/admin/case/${encodeURIComponent(c.id)}`;
      const tpl = renderSeniorOfficerReviewAlertEmail({
        complaintToken: c.complaint_id,
        departmentName: c.department?.name || null,
        hoursSilent,
        caseUrl,
        simulated: providerStatus.mode !== 'real',
      });

      return await this.sendTransactionalEmail({
        complaintId: c.id,
        complaintToken: c.complaint_id,
        recipientEmail,
        recipientUserId,
        recipientRole: 'SENIOR_OFFICER',
        notificationType: 'SENSITIVE_NO_FEEDBACK_SENIOR_ALERT',
        subject: tpl.subject,
        html: tpl.html,
        idempotencyKey: `SENSITIVE_NO_FB_SENIOR:${c.id}:${reviewId}`,
      });
    } catch (err) {
      return {
        success: false,
        status: 'FAILED',
        provider: providerStatus.provider,
        error: sanitizeEmailError(err),
      };
    }
  }
}
