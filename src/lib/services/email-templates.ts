// JanSahayak AI - Responsive Branded HTML Email Templates
// Strictly HTML-escapes all dynamic text, redacts PII via SecurityGuard,
// and suppresses description & personal fields for sensitive/identity-hiding cases.

import { SecurityGuard } from '@/lib/security';

export type EmailNotificationType =
  | 'NEW_COMPLAINT'
  | 'NEW_COMPLAINT_OFFICER'
  | 'REGISTRATION_CITIZEN'
  | 'COMPLAINT_RECEIVED_CITIZEN'
  | 'COMPLAINT_STATUS_CITIZEN'
  | 'ASSIGN_DEPARTMENT'
  | 'ASSIGN_OFFICER'
  | 'OFFICER_VERIFY'
  | 'OFFICER_BACKLOG_SUMMARY'
  | 'LOGIN_OTP'
  | 'FEEDBACK_REQUEST_CITIZEN'
  | 'WORK_UPDATE_REPORT_CITIZEN'
  | 'WORK_UPDATE_REPORT_ADMIN'
  | 'FEEDBACK_REMINDER_CITIZEN'
  | 'SENSITIVE_NO_FEEDBACK_SENIOR_ALERT';

export function stripHeaderNewlines(raw?: string | null): string {
  return String(raw ?? '').replace(/[\r\n]+/g, ' ').trim();
}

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

function resolveShellBrandLabel(language?: string | null): string {
  if (language === 'mr') return 'JanSahayak AI • जनसहाय्यक';
  if (language === 'hi') return 'JanSahayak AI • जनसहायक';
  return 'JanSahayak AI';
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
  language?: string | null;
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
    language = 'en',
    footerNote = 'This is an automated service notification from JanSahayak AI (Maharashtra Municipal Grievance Redressal Portal).',
  } = params;
  const htmlLang = language === 'mr' || language === 'hi' ? language : 'en';
  const brandLabel = resolveShellBrandLabel(language);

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
<html lang="${htmlLang}">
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
                ${escapeHtml(brandLabel)}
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

function buildComplaintSummaryTable(input: {
  complaintToken: string;
  departmentName?: string | null;
  assignedOfficerName?: string | null;
  citizenName?: string | null;
  complaintTitle?: string | null;
  locationText?: string | null;
  submittedAt?: Date | string | null;
  category: string;
  description?: string | null;
  priority: string;
  sensitive?: boolean;
}): string {
  const safeDescription = input.sensitive
    ? null
    : SecurityGuard.redactPiiText(String(input.description || '')).trim().slice(0, 600);

  const safeTitle = input.sensitive
    ? null
    : SecurityGuard.redactPiiText(String(input.complaintTitle || '')).trim().slice(0, 140);

  const safeLocation = input.sensitive
    ? null
    : SecurityGuard.redactPiiText(String(input.locationText || '')).trim().slice(0, 200);

  const formattedDate = input.submittedAt
    ? new Date(input.submittedAt).toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : null;

  const citizenRow =
    !input.sensitive && input.citizenName
      ? `<tr><td style="color:#6B7280;"><strong>Citizen Name</strong></td><td>${escapeHtml(input.citizenName)}</td></tr>`
      : '';

  const titleRow = safeTitle
    ? `<tr><td style="color:#6B7280;"><strong>Complaint Title</strong></td><td>${escapeHtml(safeTitle)}</td></tr>`
    : '';

  const deptRow = input.departmentName
    ? `<tr><td style="color:#6B7280;"><strong>Department</strong></td><td>${escapeHtml(input.departmentName)}</td></tr>`
    : '';

  const officerRow = input.assignedOfficerName
    ? `<tr><td style="color:#6B7280;"><strong>Assigned Officer</strong></td><td>${escapeHtml(input.assignedOfficerName)}</td></tr>`
    : '';

  const locationRow = safeLocation
    ? `<tr><td style="color:#6B7280;"><strong>Location / Ward</strong></td><td>${escapeHtml(safeLocation)}</td></tr>`
    : '';

  const dateRow = formattedDate
    ? `<tr><td style="color:#6B7280;"><strong>Submission Date</strong></td><td>${escapeHtml(formattedDate)}</td></tr>`
    : '';

  const descRow = safeDescription
    ? `<tr><td style="color:#6B7280;vertical-align:top;"><strong>Description</strong></td><td>${escapeHtml(safeDescription)}</td></tr>`
    : '';

  const restrictedNote = input.sensitive
    ? `<p style="margin:12px 0 0 0;font-size:12px;color:#991B1B;">Sensitive / identity-protected case: citizen details, address, and description are withheld from email notifications.</p>`
    : '';

  return `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;font-size:13px;">
      <tr><td style="color:#6B7280;width:38%;"><strong>Grievance ID</strong></td><td style="font-family:monospace;font-weight:700;color:#1D4E89;">${escapeHtml(input.complaintToken)}</td></tr>
      ${citizenRow}
      ${titleRow}
      ${deptRow}
      ${officerRow}
      <tr><td style="color:#6B7280;"><strong>Category</strong></td><td>${escapeHtml(input.category)}</td></tr>
      ${locationRow}
      ${dateRow}
      <tr><td style="color:#6B7280;"><strong>Urgency / Priority</strong></td><td><strong>${escapeHtml(input.priority)}</strong></td></tr>
      ${descRow}
    </table>
    ${restrictedNote}
  `;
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
  const bodyHtml = `
    <p style="margin:0 0 14px 0;">A new grievance has been registered in JanSahayak AI and requires administrative oversight.</p>
    ${buildComplaintSummaryTable(input)}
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

export function renderNewComplaintOfficerEmail(input: {
  recipientName?: string | null;
  departmentName?: string | null;
  citizenName?: string | null;
  complaintTitle?: string | null;
  locationText?: string | null;
  submittedAt?: Date | string | null;
  complaintToken: string;
  category: string;
  description?: string | null;
  priority: string;
  dashboardUrl: string;
  sensitive?: boolean;
  simulated?: boolean;
}): { subject: string; html: string } {
  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello <strong>${escapeHtml(input.recipientName || 'Municipal Officer')}</strong>,</p>
    <p style="margin:0 0 14px 0;">A new complaint <strong>#${escapeHtml(input.complaintToken)}</strong> has been logged for your department and requires officer review.</p>
    ${buildComplaintSummaryTable(input)}
  `;

  return {
    subject: `[JanSahayak AI] New Department Complaint #${input.complaintToken} (${input.priority})`,
    html: renderEmailShell({
      preheader: `New complaint #${input.complaintToken} (${input.priority})`,
      heading: 'New Department Complaint',
      badgeText: `Priority: ${input.priority}`,
      badgeColor: input.priority === 'CRITICAL' || input.priority === 'HIGH' ? '#B91C1C' : '#1D4E89',
      bodyHtml,
      ctaUrl: input.dashboardUrl,
      ctaLabel: 'Open Officer Case View',
      simulated: input.simulated,
    }),
  };
}

export function renderAssignmentEmail(input: {
  eventType: 'ASSIGN_DEPARTMENT' | 'ASSIGN_OFFICER';
  recipientName?: string | null;
  departmentName?: string | null;
  assignedOfficerName?: string | null;
  citizenName?: string | null;
  complaintTitle?: string | null;
  locationText?: string | null;
  submittedAt?: Date | string | null;
  complaintToken: string;
  category: string;
  description?: string | null;
  priority: string;
  dashboardUrl: string;
  sensitive?: boolean;
  simulated?: boolean;
}): { subject: string; html: string } {
  const scopeLabel =
    input.eventType === 'ASSIGN_OFFICER' ? 'Direct Officer Assignment' : 'Department Assignment';

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello <strong>${escapeHtml(input.recipientName || 'Municipal Officer')}</strong>,</p>
    <p style="margin:0 0 14px 0;">Complaint <strong>#${escapeHtml(input.complaintToken)}</strong> has been assigned for action (${escapeHtml(scopeLabel)}).</p>
    ${buildComplaintSummaryTable(input)}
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
  needsPasswordSetup?: boolean;
  simulated?: boolean;
}): { subject: string; html: string } {
  const hrs = input.expiresHours || 24;
  const actionLine = input.needsPasswordSetup
    ? 'A staff officer account has been created for you. Click the activation button below to <strong>set your password</strong>, activate your account, and verify your email address:'
    : 'Click the one-time verification button below to activate email notifications for this desk:';

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello <strong>${escapeHtml(input.recipientName || 'Municipal Officer')}</strong>,</p>
    <p style="margin:0 0 14px 0;">The Main Administrator assigned you to receive grievance notifications for <strong>${escapeHtml(input.targetLabel)}</strong>.</p>
    <p style="margin:0 0 14px 0;">${actionLine} (Expires in <strong>${hrs} hours</strong>.)</p>
  `;

  return {
    subject: stripHeaderNewlines(
      input.needsPasswordSetup
        ? `[JanSahayak AI] Activate Officer Account & Set Password (${input.targetLabel})`
        : `[JanSahayak AI] Verify Officer Notification Email (${input.targetLabel})`
    ),
    html: renderEmailShell({
      preheader: `Activate and verify notification email for ${input.targetLabel}`,
      heading: input.needsPasswordSetup ? 'Activate Officer Account' : 'Verify Officer Notification Email',
      badgeText: `Expires in ${hrs} hours · One-Time Link`,
      badgeColor: '#1D4E89',
      bodyHtml,
      ctaUrl: input.verifyUrl,
      ctaLabel: input.needsPasswordSetup ? 'Activate Account & Set Password' : 'Verify Email Address',
      simulated: input.simulated,
      footerNote: 'If you did not expect this assignment configuration, you may ignore this email without clicking the link.',
    }),
  };
}

type CitizenEmailLang = 'en' | 'mr' | 'hi';

export const CITIZEN_RECEIVED_EMAIL_COPY: Record<
  CitizenEmailLang,
  {
    subjectPrefix: string;
    heading: string;
    badge: string;
    greeting: string;
    intro: string;
    idLabel: string;
    categoryLabel: string;
    dateLabel: string;
    statusLabel: string;
    nextLabel: string;
    nextRoutine: string;
    nextSensitive: string;
    trackHintPrefix: string;
    ctaLabel: string;
    footerNote: string;
    statuses: Record<string, string>;
  }
> = {
  en: {
    subjectPrefix: '[JanSahayak AI] Complaint Received',
    heading: 'Complaint Registration Confirmation',
    badge: 'Citizen Receipt',
    greeting: 'Hello,',
    intro: 'Your civic grievance has been saved in JanSahayak AI.',
    idLabel: 'Complaint ID',
    categoryLabel: 'Category',
    dateLabel: 'Filing Date',
    statusLabel: 'Current Status',
    nextLabel: 'What happens next',
    nextRoutine: 'The municipal grievance team will review your case and assign field action.',
    nextSensitive: 'Your grievance has been received for review.',
    trackHintPrefix: 'Sign in with your citizen account and open your case page or search this Complaint ID on /track:',
    ctaLabel: 'View Complaint Status',
    footerNote: 'Automated confirmation from JanSahayak AI. Keep your complaint token private.',
    statuses: {
      REGISTERED: 'Registered',
      TRIAGED: 'In progress',
      HUMAN_REVIEW_REQUIRED: 'In progress',
      ASSIGNED: 'In progress',
      CITIZEN_NOTIFIED: 'Resolved, awaiting your confirmation',
    },
  },
  mr: {
    subjectPrefix: '[JanSahayak AI] तक्रार नोंदवली',
    heading: 'तक्रार नोंदणी पावती',
    badge: 'नागरिक पावती',
    greeting: 'नमस्कार,',
    intro: 'तुमची नागरी तक्रार जनसहाय्यक AI मध्ये जतन करण्यात आली आहे.',
    idLabel: 'तक्रार क्रमांक',
    categoryLabel: 'प्रकार',
    dateLabel: 'नोंदणी दिनांक',
    statusLabel: 'सध्याची स्थिती',
    nextLabel: 'पुढील कार्यवाही',
    nextRoutine: 'नगरपालिका कक्ष तुमच्या तक्रारीची तपासणी करून संबंधित कार्यवाही करेल.',
    nextSensitive: 'तुमची तक्रार पुनरावलोकनासाठी प्राप्त झाली आहे.',
    trackHintPrefix: 'तुमच्या नागरिक खात्यात साइन इन करून खालील लिंक उघडा किंवा /track वर हा तक्रार क्रमांक तपासा:',
    ctaLabel: 'तक्रार स्थिती पहा',
    footerNote: 'ही जनसहाय्यक AI कडून स्वयंचलित पावती आहे.',
    statuses: {
      REGISTERED: 'नोंदवली गेली',
      TRIAGED: 'प्रगतीपथावर',
      HUMAN_REVIEW_REQUIRED: 'प्रगतीपथावर',
      ASSIGNED: 'प्रगतीपथावर',
      CITIZEN_NOTIFIED: 'निराकरण झाले · आपल्या पुष्टीची प्रतीक्षा',
    },
  },
  hi: {
    subjectPrefix: '[JanSahayak AI] शिकायत दर्ज हुई',
    heading: 'शिकायत पंजीकरण रसीद',
    badge: 'नागरिक रसीद',
    greeting: 'नमस्ते,',
    intro: 'आपकी नागरिक शिकायत जनसहायक AI में सहेजी गई है।',
    idLabel: 'शिकायत आईडी',
    categoryLabel: 'श्रेणी',
    dateLabel: 'दर्ज करने की तिथि',
    statusLabel: 'वर्तमान स्थिति',
    nextLabel: 'आगे क्या होगा',
    nextRoutine: 'नगरपालिका टीम आपकी शिकायत की समीक्षा कर उचित कार्रवाई के लिए भेजेगी।',
    nextSensitive: 'आपकी शिकायत समीक्षा के लिए प्राप्त हो गई है।',
    trackHintPrefix: 'अपने नागरिक खाते से साइन इन करके नीचे दिए लिंक को खोलें या /track पर यह शिकायत आईडी दर्ज करें:',
    ctaLabel: 'शिकायत की स्थिति देखें',
    footerNote: 'यह जनसहायक AI की ओर से स्वचालित पुष्टि ईमेल है।',
    statuses: {
      REGISTERED: 'पंजीकृत',
      TRIAGED: 'प्रगति में',
      HUMAN_REVIEW_REQUIRED: 'प्रगति में',
      ASSIGNED: 'प्रगति में',
      CITIZEN_NOTIFIED: 'समाधान हुआ · आपकी पुष्टि की प्रतीक्षा',
    },
  },
};

function resolveCitizenEmailLang(language?: string | null): CitizenEmailLang {
  const norm = String(language || '').trim().toLowerCase();
  return norm === 'mr' || norm === 'hi' ? norm : 'en';
}

function formatCitizenEmailDate(dt: Date | string, lang: CitizenEmailLang): string {
  return new Date(dt).toLocaleString(
    lang === 'mr' ? 'mr-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN',
    { dateStyle: 'medium', timeStyle: 'short' }
  );
}

export function renderCitizenComplaintReceivedEmail(input: {
  complaintToken: string;
  category: string;
  filedAt: Date | string;
  status: string;
  language?: string | null;
  trackUrl: string;
  sensitive?: boolean;
  simulated?: boolean;
}): { subject: string; html: string } {
  const lang = resolveCitizenEmailLang(input.language);
  const copy = CITIZEN_RECEIVED_EMAIL_COPY[lang];
  const safeToken = stripHeaderNewlines(input.complaintToken);
  const plainStatus = copy.statuses[input.status] || copy.statuses.REGISTERED;
  const formattedDate = formatCitizenEmailDate(input.filedAt, lang);

  const categoryRow = input.sensitive
    ? ''
    : `<tr><td style="color:#6B7280;"><strong>${escapeHtml(copy.categoryLabel)}</strong></td><td>${escapeHtml(input.category)}</td></tr>`;

  const nextStepText = input.sensitive ? copy.nextSensitive : copy.nextRoutine;

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">${escapeHtml(copy.greeting)}</p>
    <p style="margin:0 0 14px 0;">${escapeHtml(copy.intro)}</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="background:#FAF8F4;border:1px solid #E5DFD3;border-radius:8px;font-size:13px;">
      <tr><td style="color:#6B7280;width:38%;"><strong>${escapeHtml(copy.idLabel)}</strong></td><td style="font-family:monospace;font-weight:700;color:#0D5C56;">${escapeHtml(safeToken)}</td></tr>
      ${categoryRow}
      <tr><td style="color:#6B7280;"><strong>${escapeHtml(copy.dateLabel)}</strong></td><td>${escapeHtml(formattedDate)}</td></tr>
      <tr><td style="color:#6B7280;"><strong>${escapeHtml(copy.statusLabel)}</strong></td><td><strong>${escapeHtml(plainStatus)}</strong></td></tr>
      <tr><td style="color:#6B7280;vertical-align:top;"><strong>${escapeHtml(copy.nextLabel)}</strong></td><td>${escapeHtml(nextStepText)}</td></tr>
    </table>
    <p style="margin:14px 0 0 0;font-size:12.5px;color:#4B5563;">${escapeHtml(copy.trackHintPrefix)} <strong style="font-family:monospace;">${escapeHtml(safeToken)}</strong></p>
  `;

  return {
    subject: stripHeaderNewlines(`${copy.subjectPrefix} #${safeToken}`),
    html: renderEmailShell({
      preheader: stripHeaderNewlines(`${copy.heading} #${safeToken}`),
      heading: copy.heading,
      badgeText: `${copy.badge} · #${safeToken}`,
      badgeColor: '#0D5C56',
      bodyHtml,
      ctaUrl: input.trackUrl,
      ctaLabel: copy.ctaLabel,
      footerNote: copy.footerNote,
      simulated: input.simulated,
      language: lang,
    }),
  };
}

export type CitizenVisibleStatusBucket =
  | 'IN_PROGRESS'
  | 'ASSIGNED_DEPARTMENT'
  | 'INFO_REQUESTED'
  | 'RESOLVED'
  | 'CLOSED'
  | 'REOPENED'
  | 'ESCALATED'
  | 'CANCELLED';

export const CITIZEN_STATUS_CHANGE_COPY: Record<
  CitizenEmailLang,
  {
    subjectPrefix: string;
    heading: string;
    badge: string;
    greeting: string;
    intro: string;
    idLabel: string;
    categoryLabel: string;
    statusLabel: string;
    meaningLabel: string;
    dateLabel: string;
    trackHintPrefix: string;
    ctaLabel: string;
    footerNote: string;
    bucketLabels: Record<CitizenVisibleStatusBucket, string>;
    bucketMeanings: Record<CitizenVisibleStatusBucket, string>;
    assignedDepartmentTemplate: string;
    sensitiveAssignedMeaning: string;
    sensitiveFallbackMeaning: string;
  }
> = {
  en: {
    subjectPrefix: '[JanSahayak AI] Complaint Status Updated',
    heading: 'Complaint Status Update',
    badge: 'Status Update',
    greeting: 'Hello,',
    intro: 'The status of your grievance in JanSahayak AI has changed.',
    idLabel: 'Complaint ID',
    categoryLabel: 'Category',
    statusLabel: 'New Status',
    meaningLabel: 'What this means',
    dateLabel: 'Updated On',
    trackHintPrefix: 'Sign in and open your complaint page to view live details:',
    ctaLabel: 'View Complaint Page',
    footerNote: 'Automated status update from JanSahayak AI. Keep your complaint token private.',
    bucketLabels: {
      IN_PROGRESS: 'In progress',
      ASSIGNED_DEPARTMENT: 'Assigned to department',
      INFO_REQUESTED: 'More information needed',
      RESOLVED: 'Resolved, awaiting your confirmation',
      CLOSED: 'Closed',
      REOPENED: 'Reopened',
      ESCALATED: 'Escalated for faster attention',
      CANCELLED: 'Closed without action',
    },
    bucketMeanings: {
      IN_PROGRESS: 'Your grievance is being processed by the municipal team.',
      ASSIGNED_DEPARTMENT: 'Your grievance has been assigned to the responsible municipal department for action.',
      INFO_REQUESTED: 'More information is needed for your complaint. Open your complaint page using the link below to view the current status.',
      RESOLVED: 'Your case is marked resolved. Please open the complaint page to confirm or dispute it.',
      CLOSED: 'Your grievance has been closed.',
      REOPENED: 'Your grievance has been reopened for further review and action.',
      ESCALATED: 'Your complaint has been escalated for faster attention.',
      CANCELLED: 'Your grievance has been closed without field action. Open the complaint page for details.',
    },
    assignedDepartmentTemplate: 'Your grievance has been assigned to the {department} department for action.',
    sensitiveAssignedMeaning: 'Your grievance has been assigned to the appropriate team for review.',
    sensitiveFallbackMeaning: 'Your grievance is currently under review by the municipal team.',
  },
  mr: {
    subjectPrefix: '[JanSahayak AI] तक्रार स्थिती अद्यतनित',
    heading: 'तक्रार स्थिती अद्यतन',
    badge: 'स्थिती अद्यतन',
    greeting: 'नमस्कार,',
    intro: 'जनसहाय्यक AI मधील तुमच्या तक्रारीची स्थिती बदलली आहे.',
    idLabel: 'तक्रार क्रमांक',
    categoryLabel: 'प्रकार',
    statusLabel: 'नवीन स्थिती',
    meaningLabel: 'याचा अर्थ काय',
    dateLabel: 'अद्यतन दिनांक',
    trackHintPrefix: 'थेट माहिती पाहण्यासाठी साइन इन करून तुमचे तक्रार पृष्ठ उघडा:',
    ctaLabel: 'तक्रार पृष्ठ पहा',
    footerNote: 'ही जनसहाय्यक AI कडून स्वयंचलित स्थिती सूचना आहे.',
    bucketLabels: {
      IN_PROGRESS: 'प्रगतीपथावर',
      ASSIGNED_DEPARTMENT: 'विभागाकडे सोपवली',
      INFO_REQUESTED: 'अधिक माहिती आवश्यक',
      RESOLVED: 'निराकरण झाले, आपल्या पुष्टीची प्रतीक्षा',
      CLOSED: 'बंद',
      REOPENED: 'पुन्हा उघडली',
      ESCALATED: 'त्वरित कार्यवाहीसाठी वर्ग केली',
      CANCELLED: 'कार्यवाहीशिवाय बंद',
    },
    bucketMeanings: {
      IN_PROGRESS: 'तुमच्या तक्रारीवर नगरपालिका कक्षाकडून कार्यवाही सुरू आहे.',
      ASSIGNED_DEPARTMENT: 'तुमची तक्रार कार्यवाहीसाठी संबंधित नगरपालिका विभागाकडे सोपवण्यात आली आहे.',
      INFO_REQUESTED: 'तुमच्या तक्रारीबाबत अधिक माहिती आवश्यक आहे. सध्याची स्थिती पाहण्यासाठी खालील लिंकवरून तुमचे तक्रार पृष्ठ उघडा.',
      RESOLVED: 'तुमची तक्रार निकाली काढली आहे. पुष्टी करण्यासाठी किंवा आक्षेप नोंदवण्यासाठी तक्रार पृष्ठ उघडा.',
      CLOSED: 'तुमची तक्रार बंद करण्यात आली आहे.',
      REOPENED: 'तुमची तक्रार पुढील तपासणी व कार्यवाहीसाठी पुन्हा उघडण्यात आली आहे.',
      ESCALATED: 'तुमची तक्रार त्वरित कार्यवाहीसाठी वरिष्ठ स्तरावर वर्ग करण्यात आली आहे.',
      CANCELLED: 'ही तक्रार बंद करण्यात आली आहे. अधिक माहितीसाठी तक्रार पृष्ठ पहा.',
    },
    assignedDepartmentTemplate: 'तुमची तक्रार कार्यवाहीसाठी {department} विभागाकडे सोपवण्यात आली आहे.',
    sensitiveAssignedMeaning: 'तुमची तक्रार तपासणीसाठी संबंधित कक्षाकडे सोपवण्यात आली आहे.',
    sensitiveFallbackMeaning: 'तुमच्या तक्रारीचे पुनरावलोकन सुरू आहे.',
  },
  hi: {
    subjectPrefix: '[JanSahayak AI] शिकायत स्थिति अपडेट',
    heading: 'शिकायत स्थिति अपडेट',
    badge: 'स्थिति अपडेट',
    greeting: 'नमस्ते,',
    intro: 'जनसहायक AI में आपकी शिकायत की स्थिति बदल गई है।',
    idLabel: 'शिकायत आईडी',
    categoryLabel: 'श्रेणी',
    statusLabel: 'नई स्थिति',
    meaningLabel: 'इसका अर्थ क्या है',
    dateLabel: 'अपडेट तिथि',
    trackHintPrefix: 'विवरण देखने के लिए साइन इन करें और अपना शिकायत पृष्ठ खोलें:',
    ctaLabel: 'शिकायत पृष्ठ देखें',
    footerNote: 'यह जनसहायक AI की ओर से स्वचालित स्थिति सूचना है।',
    bucketLabels: {
      IN_PROGRESS: 'प्रगति में',
      ASSIGNED_DEPARTMENT: 'विभाग को सौंपा गया',
      INFO_REQUESTED: 'अधिक जानकारी आवश्यक',
      RESOLVED: 'समाधान हुआ, आपकी पुष्टि की प्रतीक्षा',
      CLOSED: 'बंद',
      REOPENED: 'पुनः खोला गया',
      ESCALATED: 'त्वरित कार्रवाई के लिए अग्रसारित',
      CANCELLED: 'कार्रवाई के बिना बंद',
    },
    bucketMeanings: {
      IN_PROGRESS: 'नगरपालिका टीम द्वारा आपकी शिकायत पर प्रक्रिया जारी है।',
      ASSIGNED_DEPARTMENT: 'आपकी शिकायत कार्रवाई के लिए संबंधित नगरपालिका विभाग को सौंप दी गई है।',
      INFO_REQUESTED: 'आपकी शिकायत के संबंध में अधिक जानकारी आवश्यक है। वर्तमान स्थिति देखने के लिए नीचे दिए गए लिंक से अपना शिकायत पृष्ठ खोलें।',
      RESOLVED: 'आपकी शिकायत का समाधान चिह्नित किया गया है। पुष्टि या आपत्ति दर्ज करने के लिए शिकायत पृष्ठ खोलें।',
      CLOSED: 'आपकी शिकायत बंद कर दी गई है।',
      REOPENED: 'आपकी शिकायत आगे की समीक्षा और कार्रवाई के लिए पुनः खोली गई है।',
      ESCALATED: 'आपकी शिकायत त्वरित कार्रवाई के लिए उच्च स्तर पर अग्रसारित की गई है।',
      CANCELLED: 'यह शिकायत बंद कर दी गई है। विवरण के लिए शिकायत पृष्ठ देखें।',
    },
    assignedDepartmentTemplate: 'आपकी शिकायत कार्रवाई के लिए {department} विभाग को सौंप दी गई है।',
    sensitiveAssignedMeaning: 'आपकी शिकायत समीक्षा के लिए संबंधित टीम को सौंप दी गई है।',
    sensitiveFallbackMeaning: 'आपकी शिकायत की समीक्षा जारी है।',
  },
};

export function renderCitizenStatusChangeEmail(input: {
  complaintToken: string;
  category: string;
  departmentName?: string | null;
  statusBucket: CitizenVisibleStatusBucket;
  updatedAt: Date | string;
  language?: string | null;
  trackUrl: string;
  sensitive?: boolean;
  simulated?: boolean;
}): { subject: string; html: string } {
  const lang = resolveCitizenEmailLang(input.language);
  const copy = CITIZEN_STATUS_CHANGE_COPY[lang];
  const safeToken = stripHeaderNewlines(input.complaintToken);
  const statusLabel = copy.bucketLabels[input.statusBucket];
  let meaningText = copy.bucketMeanings[input.statusBucket];
  if (input.statusBucket === 'ASSIGNED_DEPARTMENT') {
    if (input.sensitive) {
      meaningText = copy.sensitiveAssignedMeaning;
    } else if (input.departmentName && input.departmentName.trim()) {
      meaningText = copy.assignedDepartmentTemplate.replace('{department}', input.departmentName.trim());
    }
  } else if (input.sensitive && input.statusBucket === 'IN_PROGRESS') {
    meaningText = copy.sensitiveFallbackMeaning;
  }
  const formattedDate = formatCitizenEmailDate(input.updatedAt, lang);

  const categoryRow = input.sensitive
    ? ''
    : `<tr><td style="color:#6B7280;"><strong>${escapeHtml(copy.categoryLabel)}</strong></td><td>${escapeHtml(input.category)}</td></tr>`;

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">${escapeHtml(copy.greeting)}</p>
    <p style="margin:0 0 14px 0;">${escapeHtml(copy.intro)}</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="background:#FAF8F4;border:1px solid #E5DFD3;border-radius:8px;font-size:13px;">
      <tr><td style="color:#6B7280;width:38%;"><strong>${escapeHtml(copy.idLabel)}</strong></td><td style="font-family:monospace;font-weight:700;color:#0D5C56;">${escapeHtml(safeToken)}</td></tr>
      ${categoryRow}
      <tr><td style="color:#6B7280;"><strong>${escapeHtml(copy.statusLabel)}</strong></td><td><strong>${escapeHtml(statusLabel)}</strong></td></tr>
      <tr><td style="color:#6B7280;vertical-align:top;"><strong>${escapeHtml(copy.meaningLabel)}</strong></td><td>${escapeHtml(meaningText)}</td></tr>
      <tr><td style="color:#6B7280;"><strong>${escapeHtml(copy.dateLabel)}</strong></td><td>${escapeHtml(formattedDate)}</td></tr>
    </table>
    <p style="margin:14px 0 0 0;font-size:12.5px;color:#4B5563;">${escapeHtml(copy.trackHintPrefix)} <strong style="font-family:monospace;">${escapeHtml(safeToken)}</strong></p>
  `;

  return {
    subject: stripHeaderNewlines(`${copy.subjectPrefix} #${safeToken}`),
    html: renderEmailShell({
      preheader: stripHeaderNewlines(`${copy.heading} #${safeToken}`),
      heading: copy.heading,
      badgeText: `${copy.badge} · #${safeToken}`,
      badgeColor: input.statusBucket === 'CLOSED' || input.statusBucket === 'RESOLVED' ? '#0D5C56' : '#1D4E89',
      bodyHtml,
      ctaUrl: input.trackUrl,
      ctaLabel: copy.ctaLabel,
      footerNote: copy.footerNote,
      simulated: input.simulated,
      language: lang,
    }),
  };
}

export const CITIZEN_REGISTRATION_COPY: Record<
  CitizenEmailLang,
  {
    subject: string;
    heading: string;
    badge: string;
    greetingNamed: string;
    greetingPlain: string;
    intro: string;
    fileLine: string;
    trackLine: string;
    ctaLabel: string;
    ignoreNotice: string;
    footerNote: string;
  }
> = {
  en: {
    subject: '[JanSahayak AI] Citizen Account Registered',
    heading: 'Welcome to JanSahayak AI',
    badge: 'Account Registered',
    greetingNamed: 'Hello {name},',
    greetingPlain: 'Hello,',
    intro: 'Your citizen account has been created on JanSahayak AI.',
    fileLine: '1. File a grievance anytime from the portal or AI assistant after signing in.',
    trackLine: '2. Track live progress on My Grievances or by entering your complaint token on the tracking page.',
    ctaLabel: 'Open JanSahayak AI Portal',
    ignoreNotice: 'If this was not you, you can ignore this email. No action is needed.',
    footerNote: 'Automated registration confirmation from JanSahayak AI.',
  },
  mr: {
    subject: '[JanSahayak AI] नागरिक खाते नोंदणी पूर्ण',
    heading: 'जनसहाय्यक AI मध्ये स्वागत आहे',
    badge: 'खाते नोंदणी',
    greetingNamed: 'नमस्कार {name},',
    greetingPlain: 'नमस्कार,',
    intro: 'जनसहाय्यक AI वर तुमचे नागरिक खाते तयार केले आहे.',
    fileLine: '१. साइन इन केल्यानंतर पोर्टल किंवा AI सहाय्यकावरून कधीही तक्रार नोंदवा.',
    trackLine: '२. माझ्या तक्रारी विभागात किंवा ट्रॅकिंग पृष्ठावर तक्रार टोकन वापरून थेट स्थिती पहा.',
    ctaLabel: 'जनसहाय्यक AI पोर्टल उघडा',
    ignoreNotice: 'जर हे खाते तुम्ही तयार केले नसेल, तर कृपया हा ईमेल दुर्लक्षित करा. कोणतीही कार्यवाही आवश्यक नाही.',
    footerNote: 'ही जनसहाय्यक AI कडून स्वयंचलित नोंदणी पुष्टी आहे.',
  },
  hi: {
    subject: '[JanSahayak AI] नागरिक खाता पंजीकरण पूर्ण',
    heading: 'जनसहायक AI में आपका स्वागत है',
    badge: 'खाता पंजीकरण',
    greetingNamed: 'नमस्ते {name},',
    greetingPlain: 'नमस्ते,',
    intro: 'जनसहायक AI पर आपका नागरिक खाता बना दिया गया है।',
    fileLine: '1. साइन इन करने के बाद पोर्टल या AI सहायक से कभी भी शिकायत दर्ज करें।',
    trackLine: '2. मेरी शिकायतें अनुभाग में या ट्रैकिंग पृष्ठ पर शिकायत टोकन से लाइव स्थिति देखें।',
    ctaLabel: 'जनसहायक AI पोर्टल खोलें',
    ignoreNotice: 'यदि यह आपने नहीं किया है, तो आप इस ईमेल को अनदेखा कर सकते हैं। किसी कार्रवाई की आवश्यकता नहीं है।',
    footerNote: 'यह जनसहायक AI की ओर से स्वचालित पंजीकरण पुष्टि है।',
  },
};

export function renderCitizenRegistrationEmail(input: {
  citizenName?: string | null;
  language?: string | null;
  appUrl: string;
  simulated?: boolean;
}): { subject: string; html: string } {
  const lang = resolveCitizenEmailLang(input.language);
  const copy = CITIZEN_REGISTRATION_COPY[lang];
  const cleanName = stripHeaderNewlines(input.citizenName);
  const greetingText = cleanName
    ? copy.greetingNamed.replace('{name}', cleanName)
    : copy.greetingPlain;

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">${escapeHtml(greetingText)}</p>
    <p style="margin:0 0 14px 0;">${escapeHtml(copy.intro)}</p>
    <div style="background:#FAF8F4;border:1px solid #E5DFD3;border-radius:8px;padding:12px 14px;font-size:13px;line-height:1.6;">
      <p style="margin:0 0 6px 0;">${escapeHtml(copy.fileLine)}</p>
      <p style="margin:0;">${escapeHtml(copy.trackLine)}</p>
    </div>
    <p style="margin:14px 0 0 0;font-size:12.5px;color:#4B5563;">${escapeHtml(copy.ignoreNotice)}</p>
  `;

  return {
    subject: stripHeaderNewlines(copy.subject),
    html: renderEmailShell({
      preheader: stripHeaderNewlines(copy.heading),
      heading: copy.heading,
      badgeText: copy.badge,
      badgeColor: '#0D5C56',
      bodyHtml,
      ctaUrl: input.appUrl,
      ctaLabel: copy.ctaLabel,
      footerNote: copy.footerNote,
      simulated: input.simulated,
      language: lang,
    }),
  };
}

export interface BacklogComplaintItem {
  complaintToken: string;
  priority: string;
  sensitive: boolean;
  category?: string | null;
  summary?: string | null;
}

export function renderVerifiedOfficerBacklogEmail(input: {
  targetLabel: string;
  recipientName?: string | null;
  items: BacklogComplaintItem[];
  totalCount: number;
  dashboardUrl: string;
  simulated?: boolean;
}): { subject: string; html: string } {
  const safeTarget = stripHeaderNewlines(input.targetLabel);
  const shown = input.items;
  const moreCount = Math.max(0, input.totalCount - shown.length);

  const rowsHtml = shown
    .map((item) => {
      const tokenCell = `<td style="padding:8px;border-bottom:1px solid #E5DFD3;font-family:monospace;font-weight:700;color:#0D5C56;white-space:nowrap;">${escapeHtml(item.complaintToken)}</td>`;
      const prioCell = `<td style="padding:8px;border-bottom:1px solid #E5DFD3;font-weight:700;white-space:nowrap;">${escapeHtml(item.priority)}</td>`;
      if (item.sensitive) {
        return `<tr>${tokenCell}${prioCell}<td style="padding:8px;border-bottom:1px solid #E5DFD3;color:#6B7280;" colspan="2"><em>Details withheld for privacy — review in dashboard</em></td></tr>`;
      }
      const cleanSummary = item.summary
        ? SecurityGuard.redactPiiText(item.summary.replace(/\s+/g, ' ').trim()).slice(0, 120)
        : '';
      return `<tr>${tokenCell}${prioCell}<td style="padding:8px;border-bottom:1px solid #E5DFD3;">${escapeHtml(item.category || '')}</td><td style="padding:8px;border-bottom:1px solid #E5DFD3;color:#4B5563;">${escapeHtml(cleanSummary)}</td></tr>`;
    })
    .join('');

  const moreNoticeHtml =
    moreCount > 0
      ? `<p style="margin:12px 0 0 0;font-size:13px;font-weight:700;color:#92400E;">and ${moreCount} more open case${moreCount === 1 ? '' : 's'} in the dashboard queue.</p>`
      : '';

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello${input.recipientName ? ` ${escapeHtml(input.recipientName)}` : ''},</p>
    <p style="margin:0 0 14px 0;">
      Your officer notification email for <strong>${escapeHtml(safeTarget)}</strong> is now verified.
      Below is a summary of <strong>${input.totalCount}</strong> open grievance${input.totalCount === 1 ? '' : 's'} currently awaiting officer attention:
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #E5DFD3;border-radius:8px;border-collapse:collapse;font-size:12.5px;background:#FAF8F4;">
      <thead>
        <tr style="background:#EFEAE0;text-align:left;color:#374151;">
          <th style="padding:8px;border-bottom:1px solid #E5DFD3;">ID</th>
          <th style="padding:8px;border-bottom:1px solid #E5DFD3;">Priority</th>
          <th style="padding:8px;border-bottom:1px solid #E5DFD3;">Category</th>
          <th style="padding:8px;border-bottom:1px solid #E5DFD3;">Summary</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
    ${moreNoticeHtml}
  `;

  return {
    subject: stripHeaderNewlines(
      `[JanSahayak AI] Verified Officer Summary (${input.totalCount} Open Grievance${input.totalCount === 1 ? '' : 's'}) — ${safeTarget}`
    ),
    html: renderEmailShell({
      preheader: stripHeaderNewlines(`${input.totalCount} open complaints awaiting ${safeTarget}`),
      heading: 'Open Complaints Awaiting Your Action',
      badgeText: `OFFICER SUMMARY · ${input.totalCount} OPEN`,
      badgeColor: '#0D5C56',
      bodyHtml,
      ctaUrl: input.dashboardUrl,
      ctaLabel: 'Open Staff Dashboard',
      simulated: input.simulated,
      footerNote:
        'Sent after contact verification so pending needs_officer grievances are queued cleanly for your attention.',
    }),
  };
}

export function renderLoginOtpEmail(input: {
  recipientName?: string | null;
  otpCode: string;
  expiresMinutes: number;
  portalLabel: string;
  simulated?: boolean;
  language?: string | null;
}): { subject: string; html: string } {
  const safeName = input.recipientName ? escapeHtml(input.recipientName) : 'User';
  const safePortal = escapeHtml(input.portalLabel);
  const safeCode = escapeHtml(input.otpCode);
  const minutes = Math.max(1, Math.round(input.expiresMinutes));

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello <strong>${safeName}</strong>,</p>
    <p style="margin:0 0 16px 0;">Use the one-time verification code below to sign in to the <strong>${safePortal}</strong> on JanSahayak AI:</p>
    <div style="margin:20px 0;padding:18px 16px;text-align:center;background:#F4F8F7;border:1.5px dashed #0D5C56;border-radius:12px;">
      <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.4px;color:#0D5C56;font-weight:700;margin-bottom:6px;">
        One-Time Password (OTP)
      </div>
      <div style="font-family:'Courier New',Consolas,monospace;font-size:32px;font-weight:800;letter-spacing:8px;color:#122429;">
        ${safeCode}
      </div>
    </div>
    <p style="margin:0 0 8px 0;font-size:13px;color:#374151;">
      This code expires in <strong>${minutes} minutes</strong> and can be used only once.
    </p>
    <p style="margin:0;font-size:12px;color:#991B1B;background:#FEF2F2;border:1px solid #FECACA;border-radius:8px;padding:10px 12px;">
      Security notice: Never share this OTP with anyone. JanSahayak staff will never ask for your code. If you did not request this sign-in, you can safely ignore this email.
    </p>
  `;

  return {
    subject: stripHeaderNewlines(`[JanSahayak AI] Your Sign-In OTP Code (${safePortal})`),
    html: renderEmailShell({
      preheader: stripHeaderNewlines(`Your ${minutes}-minute verification code for JanSahayak AI`),
      heading: 'Login Verification Code',
      badgeText: `EXPIRES IN ${minutes} MIN`,
      badgeColor: '#0D5C56',
      bodyHtml,
      simulated: input.simulated,
      language: input.language,
      footerNote:
        'Sent for email OTP authentication on JanSahayak AI. This code is never stored in plain text.',
    }),
  };
}

export function renderCitizenFeedbackRequestEmail(input: {
  recipientName?: string | null;
  complaintToken: string;
  category: string;
  departmentName?: string | null;
  feedbackUrl: string;
  sensitive?: boolean;
  simulated?: boolean;
  language?: string | null;
}): { subject: string; html: string } {
  const lang = input.language === 'mr' || input.language === 'hi' ? input.language : 'en';
  const safeName = input.sensitive ? 'Citizen' : escapeHtml(input.recipientName || 'Citizen');
  const safeToken = escapeHtml(input.complaintToken);
  const safeCategory = input.sensitive ? 'Confidential Grievance' : escapeHtml(input.category);
  const safeDept = input.departmentName ? escapeHtml(input.departmentName) : 'Municipal Department';

  const heading =
    lang === 'mr'
      ? 'काम पूर्ण झाले — तुमचा अभिप्राय द्या'
      : lang === 'hi'
        ? 'कार्य पूर्ण हुआ — अपना फ़ीडबैक दें'
        : 'Work Completed — Share Your Feedback';

  const intro =
    lang === 'mr'
      ? `नमस्कार <strong>${safeName}</strong>, तुमची तक्रार <strong>#${safeToken}</strong> चे काम पूर्ण झाले आहे. कृपया खालील बटनावर क्लिक करून तुमचे समाधान रेट करा (1–5 ★) किंवा काम अपूर्ण असल्यास पुन्हा उघडण्याची विनंती करा.`
      : lang === 'hi'
        ? `नमस्ते <strong>${safeName}</strong>, आपकी शिकायत <strong>#${safeToken}</strong> का कार्य पूर्ण हो गया है। कृपया नीचे दिए गए बटन पर क्लिक करके अपनी रेटिंग (1–5 ★) दें या यदि समस्या बनी हुई है तो शिकायत पुनः खोलने का अनुरोध करें।`
        : `Hello <strong>${safeName}</strong>, work on your grievance <strong>#${safeToken}</strong> has reached the final feedback stage. Please click below to rate the resolution (1–5 ★) or reopen the case if the issue is still not fixed.`;

  const ctaLabel =
    lang === 'mr'
      ? 'अभिप्राय व रेटिंग द्या (1–5 ★)'
      : lang === 'hi'
        ? 'फ़ीडबैक व रेटिंग दें (1–5 ★)'
        : 'Give Feedback & Rate (1–5 ★)';

  const subject =
    lang === 'mr'
      ? `[JanSahayak AI] अभिप्राय आवश्यक: तक्रार #${input.complaintToken}`
      : lang === 'hi'
        ? `[JanSahayak AI] फ़ीडबैक आवश्यक: शिकायत #${input.complaintToken}`
        : `[JanSahayak AI] Please Share Your Feedback for #${input.complaintToken}`;

  const bodyHtml = `
    <p style="margin:0 0 14px 0;">${intro}</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;font-size:13px;">
      <tr><td style="color:#6B7280;width:38%;"><strong>Grievance ID</strong></td><td style="font-family:monospace;font-weight:700;color:#1D4E89;">${safeToken}</td></tr>
      <tr><td style="color:#6B7280;"><strong>Department</strong></td><td>${safeDept}</td></tr>
      <tr><td style="color:#6B7280;"><strong>Category</strong></td><td>${safeCategory}</td></tr>
      <tr><td style="color:#6B7280;"><strong>Current Stage</strong></td><td><strong style="color:#0D5C56;">Awaiting Citizen Feedback</strong></td></tr>
    </table>
    <p style="margin:14px 0 0 0;font-size:12px;color:#6B7280;">
      Note: Your silence is never treated as approval. Please confirm or dispute the work directly from the link below.
    </p>
  `;

  return {
    subject: stripHeaderNewlines(subject),
    html: renderEmailShell({
      preheader: stripHeaderNewlines(`Action requested: rate or confirm resolution for #${input.complaintToken}`),
      heading,
      badgeText: 'FEEDBACK REQUESTED',
      badgeColor: '#D97706',
      bodyHtml,
      ctaUrl: input.feedbackUrl,
      ctaLabel,
      simulated: input.simulated,
      language: lang,
      footerNote:
        'Sent automatically when your grievance enters the final feedback stage on JanSahayak AI.',
    }),
  };
}

export function renderWorkUpdateReportEmail(input: {
  audience: 'CITIZEN' | 'ADMIN';
  recipientName?: string | null;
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
  actionUrl: string;
  sensitive?: boolean;
  simulated?: boolean;
  language?: string | null;
}): { subject: string; html: string } {
  const safeToken = escapeHtml(input.complaintToken);
  const safeTitle =
    input.sensitive && input.audience === 'ADMIN'
      ? 'Confidential Sensitive Grievance'
      : escapeHtml(input.complaintTitle || 'Municipal Grievance');
  const safeName =
    input.audience === 'ADMIN'
      ? 'Administration Team'
      : input.sensitive
        ? 'Citizen'
        : escapeHtml(input.recipientName || 'Citizen');

  const fmt = (iso?: string | null) => {
    if (!iso) return 'Not set';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Not set';
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const clearanceLabel =
    input.clearanceStatus === 'CLEARED'
      ? 'Cleared'
      : input.clearanceStatus === 'PENDING_INFO'
        ? 'More Info Needed'
        : 'Under Officer Review';

  const badgeColor =
    input.clearanceStatus === 'CLEARED'
      ? '#15803D'
      : input.clearanceStatus === 'PENDING_INFO'
        ? '#D97706'
        : '#0369A1';

  const safeReport =
    input.sensitive && input.audience === 'ADMIN'
      ? escapeHtml(SecurityGuard.redactPiiText(input.officerReviewReport))
      : escapeHtml(input.officerReviewReport);

  const dateValue = input.dateChanged
    ? `<span style="color:#6B7280;text-decoration:line-through;">${escapeHtml(fmt(input.oldDueAt))}</span> &rarr; <strong style="color:#15803D;">${escapeHtml(fmt(input.newDueAt))}</strong>`
    : `${escapeHtml(fmt(input.newDueAt || input.oldDueAt))} <span style="color:#6B7280;">(unchanged)</span>`;

  const deptValue = input.departmentChanged
    ? `<span style="color:#6B7280;text-decoration:line-through;">${escapeHtml(input.oldDepartmentName || 'Previous')}</span> &rarr; <strong style="color:#15803D;">${escapeHtml(input.newDepartmentName || 'Updated')}</strong>`
    : `${escapeHtml(input.newDepartmentName || input.oldDepartmentName || '—')} <span style="color:#6B7280;">(unchanged)</span>`;

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello <strong>${safeName}</strong>,</p>
    <p style="margin:0 0 14px 0;">
      An official <strong>Extension 01 Work Update &amp; Clearance Report</strong> has been recorded for complaint <strong>#${safeToken}</strong>.
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="background:#F0FDF4;border:1px solid #BBF7D0;border-radius:8px;font-size:13px;margin-bottom:14px;">
      <tr><td style="color:#166534;width:36%;"><strong>Complaint ID</strong></td><td style="font-family:monospace;font-weight:700;color:#14532D;">${safeToken}</td></tr>
      <tr><td style="color:#166534;"><strong>Issue</strong></td><td>${safeTitle}</td></tr>
      <tr><td style="color:#166534;"><strong>Original Date</strong></td><td>${escapeHtml(fmt(input.originalCreatedAt))} <span style="color:#6B7280;">(preserved)</span></td></tr>
      <tr><td style="color:#166534;"><strong>Work Target Date</strong></td><td>${dateValue}</td></tr>
      <tr><td style="color:#166534;"><strong>Department</strong></td><td>${deptValue}</td></tr>
      <tr><td style="color:#166534;"><strong>Clearance Status</strong></td><td><strong style="color:${badgeColor};">${escapeHtml(clearanceLabel)}</strong></td></tr>
    </table>
    <div style="background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;padding:12px 14px;margin-bottom:12px;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;color:#475569;margin-bottom:6px;">
        Officer Review Report for Clearance
      </div>
      <div style="font-size:13px;color:#0F172A;line-height:1.5;white-space:pre-line;">${safeReport}</div>
      <div style="font-size:11.5px;color:#64748B;margin-top:8px;">
        Updated by: <strong>${escapeHtml(input.actorName)}</strong> (${escapeHtml(input.actorRole.replace(/_/g, ' '))})
      </div>
    </div>
  `;

  const subjectPrefix = input.audience === 'ADMIN' ? 'Admin Report' : 'Work Update Report';

  return {
    subject: stripHeaderNewlines(
      `[JanSahayak AI] ${subjectPrefix} #${input.complaintToken} — ${clearanceLabel}`
    ),
    html: renderEmailShell({
      preheader: stripHeaderNewlines(
        `Work update (${clearanceLabel}) recorded for #${input.complaintToken}`
      ),
      heading:
        input.audience === 'ADMIN'
          ? 'Officer Work Update & Clearance Report'
          : 'Work Update on Your Complaint',
      badgeText: `${clearanceLabel.toUpperCase()} · #${safeToken}`,
      badgeColor,
      bodyHtml,
      ctaUrl: input.actionUrl,
      ctaLabel: input.audience === 'ADMIN' ? 'Open Case File' : 'View Complaint Update',
      simulated: input.simulated,
      language: input.audience === 'CITIZEN' ? input.language : 'en',
      footerNote:
        input.audience === 'ADMIN'
          ? 'Copy sent to Administration upon Extension 01 officer work update.'
          : 'This same update report is also visible inside the Updates & Schemes box on your JanSahayak AI Home Page.',
    }),
  };
}

export function renderCitizenFeedbackReminderEmail(input: {
  recipientName?: string | null;
  complaintToken: string;
  category: string;
  departmentName?: string | null;
  feedbackUrl: string;
  reminderNumber: number;
  simulated?: boolean;
  language?: string | null;
}): { subject: string; html: string } {
  const lang = input.language === 'mr' || input.language === 'hi' ? input.language : 'en';
  const safeName = escapeHtml(input.recipientName || 'Citizen');
  const safeToken = escapeHtml(input.complaintToken);
  const safeCategory = escapeHtml(input.category);
  const safeDept = escapeHtml(input.departmentName || 'Municipal Department');
  const num = Math.max(1, Math.round(input.reminderNumber));

  const heading =
    lang === 'mr'
      ? `स्मरणपत्र #${num}: कृपया तुमचा अभिप्राय द्या`
      : lang === 'hi'
        ? `अनुस्मारक #${num}: कृपया अपना फ़ीडबैक दें`
        : `Reminder #${num}: Please Share Your Feedback`;

  const intro =
    lang === 'mr'
      ? `नमस्कार <strong>${safeName}</strong>, तक्रार <strong>#${safeToken}</strong> पूर्ण झाल्याबद्दल पाठवलेल्या अभिप्राय ईमेलला अद्याप उत्तर मिळालेले नाही. कृपया तुमचे समाधान रेट करा (1–5 ★) किंवा काम अपूर्ण असल्यास पुन्हा उघडण्याची विनंती करा.`
      : lang === 'hi'
        ? `नमस्ते <strong>${safeName}</strong>, शिकायत <strong>#${safeToken}</strong> पूर्ण होने के बाद भेजे गए फ़ीडबैक ईमेल का उत्तर अभी प्राप्त नहीं हुआ है। कृपया रेटिंग (1–5 ★) दें या कार्य अधूरा होने पर पुनः खोलने का अनुरोध करें।`
        : `Hello <strong>${safeName}</strong>, we have not yet received your response to the feedback email for complaint <strong>#${safeToken}</strong>. Please rate the completed work (1–5 ★) or reopen the complaint if the issue is still not fixed.`;

  const ctaLabel =
    lang === 'mr'
      ? 'अभिप्राय व रेटिंग द्या (1–5 ★)'
      : lang === 'hi'
        ? 'फ़ीडबैक व रेटिंग दें (1–5 ★)'
        : 'Give Feedback Now (1–5 ★)';

  const subject =
    lang === 'mr'
      ? `[JanSahayak AI] स्मरणपत्र #${num}: तक्रार #${input.complaintToken} साठी अभिप्राय द्या`
      : lang === 'hi'
        ? `[JanSahayak AI] अनुस्मारक #${num}: शिकायत #${input.complaintToken} पर फ़ीडबैक दें`
        : `[JanSahayak AI] Reminder #${num}: Feedback Requested for #${input.complaintToken}`;

  const bodyHtml = `
    <p style="margin:0 0 14px 0;">${intro}</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="background:#FFFBEB;border:1px solid #FCD34D;border-radius:8px;font-size:13px;">
      <tr><td style="color:#92400E;width:36%;"><strong>Grievance ID</strong></td><td style="font-family:monospace;font-weight:700;color:#78350F;">${safeToken}</td></tr>
      <tr><td style="color:#92400E;"><strong>Department</strong></td><td>${safeDept}</td></tr>
      <tr><td style="color:#92400E;"><strong>Category</strong></td><td>${safeCategory}</td></tr>
      <tr><td style="color:#92400E;"><strong>Reminder</strong></td><td><strong>#${num}</strong></td></tr>
    </table>
    <p style="margin:14px 0 0 0;font-size:12px;color:#4B5563;">
      <strong>Important:</strong> Your silence never closes your complaint automatically. Please respond when convenient.
    </p>
  `;

  return {
    subject: stripHeaderNewlines(subject),
    html: renderEmailShell({
      preheader: stripHeaderNewlines(`Reminder #${num}: confirm or reopen completed grievance #${input.complaintToken}`),
      heading,
      badgeText: `FEEDBACK REMINDER #${num}`,
      badgeColor: '#D97706',
      bodyHtml,
      ctaUrl: input.feedbackUrl,
      ctaLabel,
      simulated: input.simulated,
      language: lang,
      footerNote: 'Automated follow-up reminder sent for an unanswered non-sensitive grievance feedback email.',
    }),
  };
}

export function renderSeniorOfficerReviewAlertEmail(input: {
  complaintToken: string;
  departmentName?: string | null;
  hoursSilent: number;
  caseUrl: string;
  simulated?: boolean;
}): { subject: string; html: string } {
  const safeToken = escapeHtml(input.complaintToken);
  const safeDept = escapeHtml(input.departmentName || 'Municipal Department');
  const hrs = Math.max(0, Math.round(input.hoursSilent));

  const bodyHtml = `
    <p style="margin:0 0 12px 0;">Hello <strong>Senior Officer</strong>,</p>
    <p style="margin:0 0 14px 0;">
      A <strong>sensitive complaint (#${safeToken})</strong> has received no citizen feedback response after work completion (${hrs}h waiting).
      Per policy, <strong>automated reminders are paused and silence never closes a sensitive case</strong>.
    </p>
    <div style="background:#FEF2F2;border:1px solid #FECACA;border-radius:8px;padding:12px 14px;font-size:13px;color:#991B1B;margin-bottom:14px;">
      <strong>Action Required:</strong> Open the case file below and <strong>assign an authorized staff reviewer (Human Review)</strong> to independently verify whether this issue is genuinely resolved before closure.
    </div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;font-size:13px;">
      <tr><td style="color:#475569;width:38%;"><strong>Grievance ID</strong></td><td style="font-family:monospace;font-weight:700;color:#991B1B;">${safeToken}</td></tr>
      <tr><td style="color:#475569;"><strong>Department</strong></td><td>${safeDept}</td></tr>
      <tr><td style="color:#475569;"><strong>Classification</strong></td><td><strong>Sensitive / Human Review Required</strong></td></tr>
      <tr><td style="color:#475569;"><strong>Unanswered Duration</strong></td><td>${hrs} hour(s)</td></tr>
    </table>
  `;

  return {
    subject: stripHeaderNewlines(
      `[JanSahayak AI] Action Required: Assign Human Reviewer for Sensitive Case #${input.complaintToken}`
    ),
    html: renderEmailShell({
      preheader: stripHeaderNewlines(`Assign a human reviewer to verify sensitive case #${input.complaintToken}`),
      heading: 'Assign Human Reviewer — Sensitive Case',
      badgeText: 'SENSITIVE · SENIOR ACTION',
      badgeColor: '#991B1B',
      bodyHtml,
      ctaUrl: input.caseUrl,
      ctaLabel: 'Open Case & Assign Reviewer',
      simulated: input.simulated,
      language: 'en',
      footerNote: 'Citizen identity and sensitive descriptions are intentionally omitted from this email.',
    }),
  };
}
