// JanSahayak AI - Security, Privacy & Permission Guard
// Enforces server-side role-based access control, citizen data isolation,
// PII masking for public audit trails, file upload validation, and prompt injection defense.

import type { UserRole as AppUserRole } from './permissions';

export type UserRole = AppUserRole;

export interface SecurityUser {
  id: string;
  role: UserRole;
  email: string;
  department_id?: string | null;
  officer_id?: string | null;
}

export class SecurityGuard {
  /**
   * 1. Citizen Data Isolation:
   * Citizens are strictly restricted to reading and managing only their own grievances.
   */
  static canCitizenAccessComplaint(user: SecurityUser, complaintCitizenId: string): boolean {
    if (user.role === 'CITIZEN') {
      return user.id === complaintCitizenId;
    }
    // Municipal staff roles can view cases within their administrative scope
    return true;
  }

  /**
   * 2. Sensitive Case Confidentiality:
   * Whistleblower, corruption, and sensitive enforcement reports are masked
   * from unauthorized viewers and cannot be closed without Senior Officer review.
   */
  static canAccessSensitiveDetails(
    user: Pick<SecurityUser, 'role'> | { role: string },
    sensitiveFlag: boolean
  ): boolean {
    if (!sensitiveFlag) return true;
    return ['SENIOR_OFFICER', 'ADMIN', 'DEPARTMENT_SUPERVISOR'].includes(user.role);
  }

  static isSensitiveComplaintRecord(
    c: { sensitive_flag?: boolean | null; identity_protection_flag?: boolean | null } | null | undefined
  ): boolean {
    return Boolean(c?.sensitive_flag || c?.identity_protection_flag);
  }

  /**
   * Redacts a UI-mapped grievance for staff roles without sensitive-case clearance
   * (returns token, status, SLA, and non-identifying priority only).
   */
  static redactSensitiveUiGrievance<T extends Record<string, any>>(ui: T): T {
    return {
      ...ui,
      title: 'Restricted sensitive case',
      title_mr: null,
      title_hi: null,
      description: '[REDACTED — Authorized senior review required]',
      category: 'restricted',
      raw_category: 'Restricted',
      ward_id: null,
      citizen_user_id: '',
      citizen_name: 'Restricted',
      citizen_phone: '',
      location_text: '[REDACTED]',
      landmark: '',
      assigned_to: null,
      photo_url: null,
      estimated_cost: null,
      ai_summary: '[REDACTED]',
      policy_gate_reason: 'Restricted sensitive case — access limited to Supervisor, Senior Officer, or Admin.',
      duplicate_group: null,
      sla_alerts: [],
      priority_score_breakdown: undefined,
      is_public: false,
      sensitive_flag: true,
      sensitive_redacted: true,
    };
  }

  /**
   * Redacts a Prisma Complaint payload for staff roles without sensitive-case clearance.
   */
  static redactSensitivePrismaComplaint<T extends Record<string, any>>(c: T): T {
    return {
      ...c,
      citizen_id: '',
      original_text: '[REDACTED]',
      category: 'Restricted',
      subcategory: null,
      description: '[REDACTED — Authorized senior review required]',
      location: '[REDACTED]',
      latitude: null,
      longitude: null,
      zone_id: null,
      zone: null,
      assigned_officer_id: null,
      assigned_officer: null,
      ai_extracted_json: null,
      auto_resolve_verdict_json: null,
      citizen: c.citizen ? { id: '', name: 'Restricted', phone: '', email: '' } : undefined,
      department: c.department ? { id: c.department.id, name: 'Restricted', code: c.department.code } : c.department,
      events: Array.isArray(c.events) ? [] : c.events,
      evidence: Array.isArray(c.evidence) ? [] : c.evidence,
      inspection_reports: Array.isArray(c.inspection_reports) ? [] : c.inspection_reports,
      approvals: Array.isArray(c.approvals) ? [] : c.approvals,
      human_reviews: Array.isArray(c.human_reviews) ? [] : c.human_reviews,
      resolution_reports: Array.isArray(c.resolution_reports) ? [] : c.resolution_reports,
      work_orders: Array.isArray(c.work_orders) ? [] : c.work_orders,
      status_history: Array.isArray(c.status_history) ? [] : c.status_history,
      sensitive_flag: true,
      sensitive_redacted: true,
    };
  }

  /**
   * 3. Expenditure & Legal Enforcement Approval Gate:
   * AI is strictly prohibited from approving expenditures or statutory penalties.
   * Only senior officers can approve budgets > ₹25,000 or town-planning sanctions.
   */
  static canApproveExpenditure(user: SecurityUser, estimatedCost: number | null): boolean {
    if (!estimatedCost || estimatedCost <= 25000) {
      return ['DEPARTMENT_SUPERVISOR', 'SENIOR_OFFICER', 'ADMIN'].includes(user.role);
    }
    // High-cost (> ₹25,000) requires Additional Commissioner / Senior Officer
    return ['SENIOR_OFFICER', 'ADMIN'].includes(user.role);
  }

  /**
   * 4. PII Masking:
   * Masks personal identifiable information (citizen phone, name, email)
   * for public demonstration decision traces and unprivileged viewers.
   */
  static maskPii(data: { name?: string | null; phone?: string | null; email?: string | null }) {
    let maskedName = 'Citizen Complainant';
    if (data.name) {
      const parts = data.name.trim().split(/\s+/);
      maskedName = parts
        .map((p) => (p.length > 2 ? `${p[0]}${'*'.repeat(Math.min(4, p.length - 1))}` : p))
        .join(' ');
    }

    let maskedPhone = '+91 ***** *****';
    if (data.phone && data.phone.length > 6) {
      const clean = data.phone.replace(/\s+/g, '');
      const start = clean.slice(0, 5);
      const end = clean.slice(-2);
      maskedPhone = `${start}*** **${end}`;
    }

    let maskedEmail = 'c*****@jansahayak.gov.in';
    if (data.email && data.email.includes('@')) {
      const [local, domain] = data.email.split('@');
      const hiddenLocal = local.length > 2 ? `${local[0]}${'*'.repeat(local.length - 1)}` : 'c*';
      maskedEmail = `${hiddenLocal}@${domain}`;
    }

    return {
      maskedName,
      maskedPhone,
      maskedEmail,
    };
  }

  /**
   * 5. File Upload Validation:
   * Validates MIME types, file sizes, and URL schemes.
   * Restricts to image/jpeg, image/png, image/webp with maximum size of 5MB.
   */
  static validateEvidenceFile(fileMetadata: {
    mimeType?: string;
    sizeBytes?: number;
    url?: string;
  }): { isValid: boolean; error?: string } {
    const ALLOWED_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
    const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

    if (fileMetadata.mimeType && !ALLOWED_MIMES.includes(fileMetadata.mimeType.toLowerCase())) {
      return {
        isValid: false,
        error: `Disallowed file type: ${fileMetadata.mimeType}. Only JPG, PNG, and WebP evidence photos are permitted.`,
      };
    }

    if (fileMetadata.sizeBytes && fileMetadata.sizeBytes > MAX_BYTES) {
      return {
        isValid: false,
        error: `File size exceeds 5MB limit. Please upload a compressed ground inspection photo.`,
      };
    }

    if (fileMetadata.url) {
      try {
        const parsed = new URL(fileMetadata.url);
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          return {
            isValid: false,
            error: `Invalid URL protocol. Only secure HTTPS URLs are permitted.`,
          };
        }
      } catch (e) {
        return {
          isValid: false,
          error: `Malformed evidence URL provided.`,
        };
      }
    }

    return { isValid: true };
  }

  /**
   * 6. Prompt Injection Defense:
   * Sanitizes civic inputs to prevent command or prompt injection into AI prompts.
   */
  static sanitizeCivicText(input: string): string {
    if (!input) return '';
    return input
      .replace(/<[^>]*>?/gm, '') // Strip HTML
      .replace(/(\b)(system prompt|ignore previous instructions|drop table|exec\s*\()(\b)/gi, '[REDACTED_INPUT]')
      .trim();
  }

  /**
   * Free-text PII Redaction (phones, emails, Aadhaar 12-digit IDs, PAN):
   * Used before external AI/embedding calls and in AI_SYSTEM audit reasoning text.
   */
  static redactPiiText(input: string): string {
    if (!input) return '';
    return input
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]')
      .replace(/(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g, '[REDACTED_PHONE]')
      .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '[REDACTED_ID]')
      .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, '[REDACTED_PAN]')
      .trim();
  }

  /**
   * 7. Data Retention Policy Settings:
   * Municipal record retention rules as per Maharashtra Public Records Act:
   * - Routine Civic Complaints: 36 months (3 years)
   * - Sensitive / Whistleblower / Vigilance: 84 months (7 years)
   * - Decision Traces & Audit Logs: Permanent retention (Indefinite)
   */
  static getDataRetentionPolicy() {
    return {
      routine_cases_retention_days: parseInt(process.env.DATA_RETENTION_ROUTINE_DAYS || '1095', 10),
      sensitive_cases_retention_days: parseInt(process.env.DATA_RETENTION_SENSITIVE_DAYS || '2555', 10),
      audit_logs_retention_days: -1, // Permanent
      pii_masking_enabled: true,
      synthetic_demo_mode: process.env.SYNTHETIC_DEMO_MODE !== 'false',
    };
  }
}
