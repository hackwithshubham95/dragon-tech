// JanSahayak AI - Responsive Branded HTML Email Templates
// Strictly HTML-escapes all dynamic text, redacts PII via SecurityGuard,
// and suppresses description & personal fields for sensitive/identity-hiding cases.

import { SecurityGuard } from '@/lib/security';

export type EmailNotificationType =
  | 'NEW_COMPLAINT'
  | 'ASSIGN_DEPARTMENT'
  | 'ASSIGN_OFFICER'
  | 'OFFICER_VERIFY'
  | 'REGISTRATION_CONFIRMATION'
  | 'STATUS_UPDATE'
  | 'OFFICER_ASSIGNMENT'
  | 'RESOLUTION_NOTIFICATION';

export function escapeHtml(raw?: string | null): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderEmailShell(params: {
  preheader: string;
  heading: string;
  badgeText: string;
  badgeColor?: string;
  bodyHtml: string;
  ctaUrl?: string;
  ctaLabel?: string;
  footerNote?: string;
  simulated?: boolean;
}): string {
  const {
    preheader,
    heading,
    badgeText,
    badgeColor = '#0D5C56',
    bodyHtml,
    ctaUrl,
    ctaLabel,
    simulated = false,
    footerNote = 'This is an automated service notification from JanSahayak AI (Maharashtra Municipal Grievance Redressal Portal).',
  } = params;

  const modeBanner = simulated
    ? `<div style="margin-bottom:14px;padding:8px 12px;border-radius:6px;background:#FFFBEB;border:1px solid #FDE68A;color:#92400E;font-size:11.5px;font-weight:700;">
         SIMULATED EMAIL RECORD (EMAIL_MODE=simulated — no external network send)
       </div>`
    : '';

  const ctaBlock =
    ctaUrl && ctaLabel
      ? `<div style="margin:24px 0 8px 0;">
           <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;background:#0D5C56;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:8px;">
             ${escapeHtml(ctaLabel)}
           </a>
         </div>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background:#F4F1EA;font-family:'Segoe UI',Arial,sans-serif;color:#1F2937;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px;background:#F4F1EA;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#FFFFFF;border:1px solid #E5DFD3;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="background:#122429;padding:20px 24px;color:#FFFFFF;">
              <div style="font-size:11px;letter-spacing:1.2px;text-transform:uppercase;color:#F59E0B;font-weight:700;">
                JanSahayak AI • जनसहाय्यक
              </div>
              <div style="font-size:20px;font-weight:700;margin-top:4px;">
                ${escapeHtml(heading)}
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;">
              ${modeBanner}
              <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${escapeHtml(badgeColor)};color:#FFFFFF;font-size:11px;font-weight:700;margin-bottom:14px;">
                ${escapeHtml(badgeText)}
              </span>
              <div style="font-size:14px;line-height:1.6;color:#374151;">
                ${bodyHtml}
              </div>
              ${ctaBlock}
            </td>
          </tr>
          <tr>
            <td style="background:#FAF8F4;border-top:1px solid #E5DFD3;padding:14px 24px;font-size:12px;color:#6B7280;line-height:1.5;">
              ${escapeHtml(footerNote)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderNewComplaintAdminEmail(input: {
  complaintToken: string;
  category: string;
  description?: string | null;
  priority: string;
  dashboardUrl: string;
  sensitive?: boolean;
  simulated?: boolean;
}): { subject: string; html: string } {
  const safeDescription = input.sensitive
    ? null
    : SecurityGuard.redactPiiText(String(input.description || '')).trim().slice(0, 600);

  const descRow = safeDescription
    ? `<tr><td style="color:#6B7280;vertical-align:top;"><strong>Summary (Sanitised)</strong></td><td>${escapeHtml(safeDescription)}</td></tr>`
    : '';

  const restrictedNote = input.sensitive
    ? `<p style="margin:12px 0 0 0;font-size:12px;color:#991B1B;">Sensitive / identity-protected grievance: description, address, and citizen details are withheld from email notifications.</p>`
    : '';

  const bodyHtml = `
    <p style="margin:0 0 14px 0;">A new grievance has been registered in JanSahayak AI and requires administrative oversight.</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="background:#FAF8F4;border:1px solid #E5DFD3;border-radius:8px;font-size:13px;">
      <tr><td style="color:#6B7280;width:38%;"><strong>Complaint ID</strong></td><td style="font-family:monospace;font-weight:700;color:#0D5C56;">${escapeHtml(input.complaintToken)}</td></tr>
      <tr><td style="color:#6B7280;"><strong>Category</strong></td><td>${escapeHtml(input.category)}</td></tr>
      <tr><td style="color:#6B7280;"><strong>Priority</strong></td><td><strong>${escapeHtml(input.priority)}</strong></td></tr>
      ${descRow}
    </table>
    ${restrictedNote}
  `;

  return {
    subject: `[JanSahayak AI] New Complaint #${input.complaintToken} (${input.priority})`,
    html: renderEmailShell({
      preheader: `New grievance #${input.complaintToken} (${input.priority})`,
      heading: 'New Complaint Notification',
      badgeText: `Priority: ${input.priority}`,
      badgeColor: input.priority === 'CRITICAL' || input.priority === 'HIGH' ? '#B91C1C' : '#0D5C56',
      bodyHtml,
      ctaUrl: input.dashboardUrl,
      ctaLabel: 'Open Admin Case Dashboard',
      simulated: input.simulated,
    }),
  };
}

export function renderAssignmentEmail(input: {
  eventType: 'ASSIGN_DEPARTMENT' | 'ASSIGN_OFFICER';
  recipientName?: string | null;
  departmentName?: string | null;
  complaintToken: string;
  category: string;
  description?: string | null;
  priority: string;
  dashboardUrl: string;
  sensitive?: boolean;
  simulated?: boolean;
}): { subject: string; html: string } {
  const safeDescription = input.sensitive
    ? null
    : SecurityGuard.redactPiiText(String(input.description || '')).trim().slice(0, 600);

  const scopeLabel =
    input.eventType === 'ASSIGN_OFFICER' ? 'Direct Officer Assignment' : 'Department Assignment';

  const descRow = safeDescription
    ? `<tr><td style="color:#6B7280;vertical-align:top;"><strong>Summary (Sanitised)</strong></td><td>${escapeHtml(safeDescription)}</td></tr>`
    : '';

  const deptRow = input.departmentName
    ? `<tr><td style="color:#6B7280;"><strong>Department</strong></td><td>${escapeHtml(input.departmentName)}</td></tr>`
    : '';

  const restrictedNote = input.sensitive
    ? `<p style="margin:12px 0 0 0;font-size:12px;color:#991B1B;">Sensitive / identity-protected case: citizen details, address, and description are withheld from email notifications.</p>`
    : '';

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello <strong>${escapeHtml(input.recipientName || 'Municipal Officer')}</strong>,</p>
    <p style="margin:0 0 14px 0;">Complaint <strong>#${escapeHtml(input.complaintToken)}</strong> has been assigned for action (${escapeHtml(scopeLabel)}).</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="background:#FAF8F4;border:1px solid #E5DFD3;border-radius:8px;font-size:13px;">
      <tr><td style="color:#6B7280;width:38%;"><strong>Complaint ID</strong></td><td style="font-family:monospace;font-weight:700;color:#0D5C56;">${escapeHtml(input.complaintToken)}</td></tr>
      ${deptRow}
      <tr><td style="color:#6B7280;"><strong>Category</strong></td><td>${escapeHtml(input.category)}</td></tr>
      <tr><td style="color:#6B7280;"><strong>Priority</strong></td><td><strong>${escapeHtml(input.priority)}</strong></td></tr>
      ${descRow}
    </table>
    ${restrictedNote}
  `;

  return {
    subject: `[JanSahayak AI] ${scopeLabel} #${input.complaintToken} (${input.priority})`,
    html: renderEmailShell({
      preheader: `${scopeLabel} #${input.complaintToken} (${input.priority})`,
      heading: scopeLabel,
      badgeText: `Priority: ${input.priority}`,
      badgeColor: input.priority === 'CRITICAL' || input.priority === 'HIGH' ? '#B91C1C' : '#1D4E89',
      bodyHtml,
      ctaUrl: input.dashboardUrl,
      ctaLabel: 'Open Officer Case View',
      simulated: input.simulated,
    }),
  };
}

export function renderOfficerVerificationEmail(input: {
  targetLabel: string;
  recipientName?: string | null;
  verifyUrl: string;
  expiresHours?: number;
  simulated?: boolean;
}): { subject: string; html: string } {
  const hrs = input.expiresHours || 24;
  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello <strong>${escapeHtml(input.recipientName || 'Municipal Officer')}</strong>,</p>
    <p style="margin:0 0 14px 0;">The Main Administrator configured your email address to receive grievance assignment notifications for <strong>${escapeHtml(input.targetLabel)}</strong>.</p>
    <p style="margin:0 0 14px 0;">Click the one-time verification button below within <strong>${hrs} hours</strong> to activate email notifications for this desk:</p>
  `;

  return {
    subject: `[JanSahayak AI] Verify Officer Notification Email (${input.targetLabel})`,
    html: renderEmailShell({
      preheader: `Verify your officer notification email for ${input.targetLabel}`,
      heading: 'Verify Officer Notification Email',
      badgeText: `Expires in ${hrs} hours · One-Time Link`,
      badgeColor: '#0D5C56',
      bodyHtml,
      ctaUrl: input.verifyUrl,
      ctaLabel: 'Verify Email Address',
      simulated: input.simulated,
      footerNote: 'If you did not expect this assignment configuration, you may ignore this email without clicking the link.',
    }),
  };
}

export function renderRegistrationConfirmationEmail(input: {
  citizenName: string;
  complaintId: string;
  complaintToken: string;
  category: string;
  submittedAt: string;
  status: string;
  trackUrl: string;
  sensitive?: boolean;
}): { subject: string; html: string } {
  const token = escapeHtml(input.complaintToken);
  const category = input.sensitive ? 'Protected / Confidential Grievance' : input.category;
  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Dear <strong>${escapeHtml(input.citizenName || 'Citizen')}</strong>,</p>
    <p style="margin:0 0 16px 0;">Your municipal grievance has been successfully registered in JanSahayak AI.</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="background:#FAF8F4;border:1px solid #E5DFD3;border-radius:8px;font-size:13px;">
      <tr><td style="color:#6B7280;width:42%;"><strong>Complaint ID</strong></td><td style="font-family:monospace;font-weight:700;color:#0D5C56;">${token}</td></tr>
      <tr><td style="color:#6B7280;"><strong>Category</strong></td><td>${escapeHtml(category)}</td></tr>
      <tr><td style="color:#6B7280;"><strong>Submission Date</strong></td><td>${escapeHtml(input.submittedAt)}</td></tr>
      <tr><td style="color:#6B7280;"><strong>Current Status</strong></td><td><strong>${escapeHtml(input.status)}</strong></td></tr>
    </table>
    ${input.sensitive ? '<p style="margin:12px 0 0 0;font-size:12px;color:#991B1B;">For your privacy, sensitive grievance details are masked in email notifications. Sign in to view secure updates.</p>' : ''}
  `;

  return {
    subject: `[JanSahayak AI] Grievance Registered #${input.complaintToken}`,
    html: renderEmailShell({
      preheader: `Complaint #${input.complaintToken} registered (${input.status})`,
      heading: 'Complaint Registration Confirmation',
      badgeText: `Token #${input.complaintToken}`,
      bodyHtml,
      ctaUrl: input.trackUrl,
      ctaLabel: 'Track Grievance Status',
    }),
  };
}

export function renderStatusUpdateEmail(input: {
  citizenName: string;
  complaintToken: string;
  previousStatus: string;
  updatedStatus: string;
  explanation: string;
  trackUrl: string;
  sensitive?: boolean;
}): { subject: string; html: string } {
  const safeReason = input.sensitive
    ? 'Your confidential grievance progressed through authorised municipal review. Please sign in to view case details.'
    : SecurityGuard.redactPiiText(input.explanation || 'Your grievance status was updated by municipal staff.');

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Dear <strong>${escapeHtml(input.citizenName || 'Citizen')}</strong>,</p>
    <p style="margin:0 0 16px 0;">There is a status update on your grievance <strong>#${escapeHtml(input.complaintToken)}</strong>.</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="background:#FAF8F4;border:1px solid #E5DFD3;border-radius:8px;font-size:13px;">
      <tr><td style="color:#6B7280;width:42%;"><strong>Complaint ID</strong></td><td style="font-family:monospace;font-weight:700;">${escapeHtml(input.complaintToken)}</td></tr>
      <tr><td style="color:#6B7280;"><strong>Previous Status</strong></td><td>${escapeHtml(input.previousStatus)}</td></tr>
      <tr><td style="color:#6B7280;"><strong>Updated Status</strong></td><td><strong style="color:#0D5C56;">${escapeHtml(input.updatedStatus)}</strong></td></tr>
      <tr><td style="color:#6B7280;vertical-align:top;"><strong>Explanation</strong></td><td>${escapeHtml(safeReason)}</td></tr>
    </table>
  `;

  return {
    subject: `[JanSahayak AI] Status Update #${input.complaintToken}: ${input.updatedStatus}`,
    html: renderEmailShell({
      preheader: `#${input.complaintToken}: ${input.previousStatus} -> ${input.updatedStatus}`,
      heading: 'Complaint Status Update',
      badgeText: `${input.previousStatus} → ${input.updatedStatus}`,
      badgeColor: '#1D4E89',
      bodyHtml,
      ctaUrl: input.trackUrl,
      ctaLabel: 'View Complaint Timeline',
    }),
  };
}

export function renderOfficerAssignmentEmail(input: {
  officerName: string;
  complaintToken: string;
  category: string;
  priority: string;
  departmentName: string;
  caseUrl: string;
  sensitive?: boolean;
}): { subject: string; html: string } {
  const safeCategory = input.sensitive ? 'Confidential / Restricted Assignment' : input.category;
  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Dear <strong>${escapeHtml(input.officerName || 'Officer')}</strong>,</p>
    <p style="margin:0 0 16px 0;">A municipal grievance has been assigned to your queue for inspection and redressal.</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="background:#FAF8F4;border:1px solid #E5DFD3;border-radius:8px;font-size:13px;">
      <tr><td style="color:#6B7280;width:42%;"><strong>Complaint ID</strong></td><td style="font-family:monospace;font-weight:700;">${escapeHtml(input.complaintToken)}</td></tr>
      <tr><td style="color:#6B7280;"><strong>Department</strong></td><td>${escapeHtml(input.departmentName)}</td></tr>
      <tr><td style="color:#6B7280;"><strong>Category</strong></td><td>${escapeHtml(safeCategory)}</td></tr>
      <tr><td style="color:#6B7280;"><strong>Priority</strong></td><td><strong>${escapeHtml(input.priority)}</strong></td></tr>
    </table>
  `;

  return {
    subject: `[JanSahayak AI] New Assignment #${input.complaintToken} (${input.priority})`,
    html: renderEmailShell({
      preheader: `Assigned #${input.complaintToken} (${input.priority})`,
      heading: 'Officer Assignment Notification',
      badgeText: `Priority: ${input.priority}`,
      badgeColor: input.priority === 'CRITICAL' || input.priority === 'HIGH' ? '#B91C1C' : '#0D5C56',
      bodyHtml,
      ctaUrl: input.caseUrl,
      ctaLabel: 'Open Officer Case File',
    }),
  };
}

export function renderResolutionNotificationEmail(input: {
  citizenName: string;
  complaintToken: string;
  resolutionSummary: string;
  resolvedAt: string;
  disputeOrConfirmUrl: string;
  isVerified?: boolean;
  sensitive?: boolean;
}): { subject: string; html: string } {
  const safeSummary = input.sensitive
    ? 'Resolution details are protected for privacy. Please sign in to review and confirm or dispute closure.'
    : SecurityGuard.redactPiiText(input.resolutionSummary);

  const aiNoticeHtml =
    input.isVerified === false
      ? `<div style="margin-top:12px;padding:10px 12px;border-radius:6px;background:#FFFBEB;border:1px solid #FDE68A;color:#92400E;font-size:12px;">
           <strong>Notice:</strong> AI-generated, not verified — awaiting your review.
         </div>`
      : '';

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Dear <strong>${escapeHtml(input.citizenName || 'Citizen')}</strong>,</p>
    <p style="margin:0 0 16px 0;">Action has been reported for your grievance <strong>#${escapeHtml(input.complaintToken)}</strong>.</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="background:#FAF8F4;border:1px solid #E5DFD3;border-radius:8px;font-size:13px;">
      <tr><td style="color:#6B7280;width:42%;"><strong>Complaint ID</strong></td><td style="font-family:monospace;font-weight:700;">${escapeHtml(input.complaintToken)}</td></tr>
      <tr><td style="color:#6B7280;"><strong>Resolution Date</strong></td><td>${escapeHtml(input.resolvedAt)}</td></tr>
      <tr><td style="color:#6B7280;vertical-align:top;"><strong>Resolution Summary</strong></td><td>${escapeHtml(safeSummary)}</td></tr>
    </table>
    ${aiNoticeHtml}
    <p style="margin:14px 0 0 0;font-size:13px;">If the issue is resolved satisfactorily, please confirm closure. If it remains unresolved, use the link below to dispute and reopen the complaint.</p>
  `;

  return {
    subject: `[JanSahayak AI] Resolution Reported #${input.complaintToken} — Confirm or Dispute`,
    html: renderEmailShell({
      preheader: `Resolution reported for #${input.complaintToken} — confirm or reopen`,
      heading: 'Complaint Resolution Notification',
      badgeText: 'Confirm or Dispute Available',
      badgeColor: '#15803D',
      bodyHtml,
      ctaUrl: input.disputeOrConfirmUrl,
      ctaLabel: 'Confirm or Dispute Resolution',
    }),
  };
}
