// JanSahayak AI - Responsive Branded HTML Email Templates
// Strictly HTML-escapes all dynamic text, redacts PII via SecurityGuard,
// and suppresses description & personal fields for sensitive/identity-hiding cases.

import { SecurityGuard } from '@/lib/security';

export type EmailNotificationType =
  | 'NEW_COMPLAINT'
  | 'ASSIGN_DEPARTMENT'
  | 'ASSIGN_OFFICER'
  | 'OFFICER_VERIFY';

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
