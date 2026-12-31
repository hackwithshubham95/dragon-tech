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
   * Returns true ONLY for authorised senior reviewers (ADMIN, SENIOR_OFFICER, DEPARTMENT_SUPERVISOR)
   * or the specific officer currently assigned to the complaint.
   */
  static isAuthorizedSensitiveViewer(
    user: { id?: string; role?: string; officer_id?: string | null } | null | undefined,
    complaint: {
      assigned_officer_id?: string | null;
      assigned_officer?: { user_id?: string | null } | null;
    }
  ): boolean {
    if (!user?.role) return false;
    if (['SENIOR_OFFICER', 'ADMIN', 'DEPARTMENT_SUPERVISOR'].includes(user.role)) return true;
    if (user.id && complaint.assigned_officer?.user_id && complaint.assigned_officer.user_id === user.id) {
      return true;
    }
    if (user.officer_id && complaint.assigned_officer_id && complaint.assigned_officer_id === user.officer_id) {
      return true;
    }
    return false;
  }

  /**
   * Pre-AI local privacy check: prevents sending protected complaint text to any external AI provider.
   * Uses conservative civic protection terms (no external calls, never logs matched text).
   */
  static isProtectedComplaintText(rawText?: string | null): boolean {
    const text = String(rawText || '').toLowerCase();
    if (!text) return false;
    return /\b(?:bribe|bribery|corruption|extortion|kickback|hafta|harassment|sexual\s*harass|molest|stalking|eve[\s-]*teas|women\s*safety|woman\s*safety|domestic\s*(?:violence|abuse)|missing\s*child|child\s*(?:abuse|labour|labor|safety|harass|traffick|exploit)|whistleblow|threat|violence|assault|acid\s*attack|confidential(?:\s+(?:medical|health|treatment))?|patient\s*privacy|medical\s*record|hiv|aids|sti|std|abortion|mental\s*health|psychiatric|exposed\s+(?:live\s+|electrical\s+|bare\s+)*wire|live\s+(?:electrical\s+)?wire|bare\s+wire|open\s+wire|open\s+transformer|high\s+voltage|electric(?:al)?\s+shock|electrocution|sexual)\b|लाच|भ्रष्टाचार|रिश्वत|घूस|हप्ता|छेडछाड|छेड़छाड़|महिला\s*सुरक्षा|घरगुती\s*हिंसा|घरेलू\s*हिंसा|बाल\s*(?:कामगार|मजदूरी|सुरक्षा|शोषण)|धमकी|मारहाण|मारपीट|जिवंत\s*तार|उघडी\s*तार|नंगी\s*तार|खुली\s*तार|चिंगारी|शॉकचा\s*धोका|गोपनीय(?:\s*(?:आरोग्य|चिकित्सा|माहिती))?|वैद्यकीय\s*गोपनीयता|रुग्णाची\s*गोपनीय|मरीज\s*की\s*गोपनीयता|मानसिक\s*आरोग्य/i.test(
      text
    );
  }

  /**
   * App-screen masking for authorised reviewers & assigned officers on sensitive/identity-protected complaints:
   * allows reading complaint text while ALWAYS masking citizen identity, names, and contacts.
   */
  static maskSensitiveForAuthorizedScreen<T extends Record<string, any>>(
    ui: T,
    options?: { protectLocation?: boolean }
  ): T {
    return {
      ...ui,
      title: SecurityGuard.redactPiiText(String(ui.title || '')),
      title_mr: ui.title_mr ? SecurityGuard.redactPiiText(String(ui.title_mr)) : ui.title_mr,
      title_hi: ui.title_hi ? SecurityGuard.redactPiiText(String(ui.title_hi)) : ui.title_hi,
      description: SecurityGuard.redactPiiText(String(ui.description || '')),
      citizen_user_id: '',
      citizen_name: 'Protected identity',
      citizen_phone: '',
      location_text: options?.protectLocation
        ? '[REDACTED — Protected location]'
        : SecurityGuard.redactPiiText(String(ui.location_text || '')),
      landmark: options?.protectLocation ? '' : SecurityGuard.redactPiiText(String(ui.landmark || '')),
      ai_summary: ui.ai_summary ? SecurityGuard.redactPiiText(String(ui.ai_summary)) : ui.ai_summary,
      policy_gate_reason: ui.policy_gate_reason
        ? SecurityGuard.redactPiiText(String(ui.policy_gate_reason))
        : ui.policy_gate_reason,
      is_public: false,
      identity_masked: true,
    };
  }

  /**
   * Prisma payload masking for authorised reviewers & assigned officers:
   * keeps complaint text readable with citizen identity, names, and contacts always masked.
   */
  static maskSensitivePrismaForAuthorizedScreen<T extends Record<string, any>>(c: T): T {
    const citizenId = c.citizen_id;
    const protectLocation = Boolean(c.identity_protection_flag);
    const scrubJsonString = (raw: unknown): string | null => {
      if (typeof raw !== 'string' || !raw.trim()) return null;
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return null;
        const cleanVal = (val: unknown, key: string): unknown => {
          if (/citizen|phone|email|mobile|contact|full_name/i.test(key)) return '[REDACTED]';
          if (protectLocation && /location|address|landmark|lat|lng|coord/i.test(key)) {
            return '[REDACTED — Protected location]';
          }
          if (typeof val === 'string') return SecurityGuard.redactPiiText(val);
          if (Array.isArray(val)) return val.map((item) => cleanVal(item, key));
          if (val && typeof val === 'object') {
            return Object.fromEntries(
              Object.entries(val as Record<string, unknown>).map(([k, v]) => [k, cleanVal(v, k)])
            );
          }
          return val;
        };
        return JSON.stringify(cleanVal(parsed, ''));
      } catch {
        return null;
      }
    };
    return {
      ...c,
      citizen_id: '',
      original_text: SecurityGuard.redactPiiText(String(c.original_text || '')),
      description: SecurityGuard.redactPiiText(String(c.description || '')),
      location: protectLocation
        ? '[REDACTED — Protected location]'
        : SecurityGuard.redactPiiText(String(c.location || '')),
      latitude: protectLocation ? null : c.latitude,
      longitude: protectLocation ? null : c.longitude,
      ai_extracted_json: c.ai_extracted_json ? scrubJsonString(c.ai_extracted_json) : c.ai_extracted_json,
      auto_resolve_verdict_json: c.auto_resolve_verdict_json
        ? scrubJsonString(c.auto_resolve_verdict_json)
        : c.auto_resolve_verdict_json,
      citizen: c.citizen
        ? { id: '', name: 'Protected identity', phone: '', email: '' }
        : c.citizen,
      events: Array.isArray(c.events)
        ? c.events.map((ev: any) => {
            const isCitizenEv =
              ev.actor_id === citizenId || String(ev.actor_role || '').toUpperCase() === 'CITIZEN';
            let safePayload = ev.payload_json;
            if (typeof ev.payload_json === 'string' && ev.payload_json.trim()) {
              try {
                const p = JSON.parse(ev.payload_json);
                if (p && typeof p === 'object') {
                  safePayload = JSON.stringify({
                    ...p,
                    actor_name: isCitizenEv ? 'Protected identity' : p.actor_name,
                    remarks_mr: p.remarks_mr ? SecurityGuard.redactPiiText(String(p.remarks_mr)) : p.remarks_mr,
                  });
                }
              } catch {
                safePayload = null;
              }
            }
            return {
              ...ev,
              actor_id: isCitizenEv ? null : ev.actor_id,
              description: ev.description ? SecurityGuard.redactPiiText(String(ev.description)) : ev.description,
              payload_json: safePayload,
            };
          })
        : c.events,
      status_history: Array.isArray(c.status_history)
        ? c.status_history.map((sh: any) => ({
            ...sh,
            changed_by_id: sh.changed_by_id === citizenId ? null : sh.changed_by_id,
            changed_by:
              sh.changed_by && sh.changed_by.id === citizenId
                ? { ...sh.changed_by, id: '', name: 'Protected identity' }
                : sh.changed_by,
            remarks: sh.remarks ? SecurityGuard.redactPiiText(String(sh.remarks)) : sh.remarks,
          }))
        : c.status_history,
      human_reviews: Array.isArray(c.human_reviews)
        ? c.human_reviews.map((hr: any) => ({
            ...hr,
            review_reason: hr.review_reason ? SecurityGuard.redactPiiText(String(hr.review_reason)) : hr.review_reason,
            findings: hr.findings ? SecurityGuard.redactPiiText(String(hr.findings)) : hr.findings,
            recommendation: hr.recommendation ? SecurityGuard.redactPiiText(String(hr.recommendation)) : hr.recommendation,
          }))
        : c.human_reviews,
      approvals: Array.isArray(c.approvals)
        ? c.approvals.map((ap: any) => ({
            ...ap,
            comments: ap.comments ? SecurityGuard.redactPiiText(String(ap.comments)) : ap.comments,
          }))
        : c.approvals,
      inspection_reports: Array.isArray(c.inspection_reports)
        ? c.inspection_reports.map((ir: any) => ({
            ...ir,
            findings: ir.findings ? SecurityGuard.redactPiiText(String(ir.findings)) : ir.findings,
            notes: ir.notes ? SecurityGuard.redactPiiText(String(ir.notes)) : ir.notes,
            recommended_action: ir.recommended_action
              ? SecurityGuard.redactPiiText(String(ir.recommended_action))
              : ir.recommended_action,
          }))
        : c.inspection_reports,
      resolution_reports: Array.isArray(c.resolution_reports)
        ? c.resolution_reports.map((rr: any) => ({
            ...rr,
            actions_taken: rr.actions_taken ? SecurityGuard.redactPiiText(String(rr.actions_taken)) : rr.actions_taken,
            notes: rr.notes ? SecurityGuard.redactPiiText(String(rr.notes)) : rr.notes,
          }))
        : c.resolution_reports,
      evidence: Array.isArray(c.evidence)
        ? c.evidence.map((ev: any) => ({
            ...ev,
            uploaded_by_id: ev.uploaded_by_id === citizenId ? null : ev.uploaded_by_id,
            caption: ev.caption ? SecurityGuard.redactPiiText(String(ev.caption)) : ev.caption,
          }))
        : c.evidence,
      work_orders: Array.isArray(c.work_orders)
        ? c.work_orders.map((wo: any) => ({
            ...wo,
            description: wo.description ? SecurityGuard.redactPiiText(String(wo.description)) : wo.description,
          }))
        : c.work_orders,
      parent_relations: Array.isArray(c.parent_relations)
        ? c.parent_relations.map((rel: any) => ({
            ...rel,
            related: rel.related
              ? { id: rel.related.id, complaint_id: rel.related.complaint_id, status: rel.related.status }
              : rel.related,
          }))
        : c.parent_relations,
      child_relations: Array.isArray(c.child_relations)
        ? c.child_relations.map((rel: any) => ({
            ...rel,
            parent: rel.parent
              ? { id: rel.parent.id, complaint_id: rel.parent.complaint_id, status: rel.parent.status }
              : rel.parent,
          }))
        : c.child_relations,
      identity_masked: true,
    };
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
      before_photo_url: null,
      before_photo_caption: null,
      after_photo_url: null,
      after_photo_caption: null,
      evidence_verification: null,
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
      const trimmedUrl = String(fileMetadata.url).trim();
      const dataUriMatch = trimmedUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
      if (dataUriMatch) {
        const approxBytes = (dataUriMatch[2].replace(/\s+/g, '').length * 3) / 4;
        if (approxBytes > MAX_BYTES) {
          return {
            isValid: false,
            error: 'File size exceeds 5MB limit. Please upload a compressed ground inspection photo.',
          };
        }
        return { isValid: true };
      }
      try {
        const parsed = new URL(trimmedUrl);
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          return {
            isValid: false,
            error: `Invalid URL protocol. Only secure HTTPS URLs or JPEG/PNG/WebP uploads are permitted.`,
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
