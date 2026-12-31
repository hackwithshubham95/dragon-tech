import type { WorkUpdateRecord } from './ui-api';

export function mapEventToWorkUpdate(ev: {
  id: string;
  complaint_id: string;
  actor_role: string | null;
  payload_json: string | null;
  description: string;
  created_at: Date;
  complaint: {
    id: string;
    complaint_id: string;
    category: string;
    description: string;
    created_at: Date;
    policy_version: string;
  };
}): WorkUpdateRecord {
  let payload: Record<string, any> = {};
  try {
    payload = ev.payload_json ? JSON.parse(ev.payload_json) : {};
  } catch {
    payload = {};
  }
  const titleFromDesc = (ev.complaint.description || '').split('\n')[0].trim().slice(0, 140);
  return {
    id: ev.id,
    complaint_db_id: ev.complaint.id,
    complaint_token: payload.complaint_token || ev.complaint.complaint_id,
    complaint_title: payload.complaint_title || titleFromDesc || ev.complaint.category,
    original_created_at: payload.original_created_at || ev.complaint.created_at.toISOString(),
    old_due_at: payload.old_due_at || null,
    new_due_at: payload.new_due_at || null,
    date_changed: Boolean(payload.date_changed),
    old_department_id: payload.old_department_id || null,
    old_department_code: payload.old_department_code || null,
    old_department_name: payload.old_department_name || null,
    new_department_id: payload.new_department_id || null,
    new_department_code: payload.new_department_code || null,
    new_department_name: payload.new_department_name || null,
    department_changed: Boolean(payload.department_changed),
    officer_review_report: payload.officer_review_report || ev.description,
    clearance_status: payload.clearance_status || 'IN_REVIEW',
    actor_name: payload.actor_name || 'Municipal Officer',
    actor_role: payload.actor_role || ev.actor_role || 'OFFICER',
    policy_version: payload.policy_version || ev.complaint.policy_version || 'V1',
    created_at: ev.created_at.toISOString(),
  };
}
