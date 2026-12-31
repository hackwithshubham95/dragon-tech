// JanSahayak AI — In-Process Real-Time Event Bus for Server-Sent Events (SSE)
// Broadcasts persisted DB workflow events to connected Citizen, Officer, and Admin dashboards.
// Events are strictly hints to refresh real database state (and carry minimal non-PII metadata),
// so refreshing/reconnecting always restores authoritative state from Neon PostgreSQL.

import { EventEmitter } from 'events';

export type RealtimeEventType =
  | 'COMPLAINT_CREATED'
  | 'DEPT_ASSIGNED'
  | 'OFFICER_ASSIGNED'
  | 'TASK_ACCEPTED'
  | 'TASK_STARTED'
  | 'TASK_COMPLETED'
  | 'TASK_HANDOFF'
  | 'TASK_REJECTED'
  | 'TASK_WARNING'
  | 'LOOP_FROZEN'
  | 'SLA_WARNING'
  | 'SLA_BREACHED'
  | 'ESCALATED'
  | 'COMPLAINT_RESOLVED'
  | 'SEVERITY_OVERRIDDEN'
  | 'NOTIFICATION_CREATED';

export interface RealtimePayload {
  id: string;
  type: RealtimeEventType;
  complaintId?: string;
  complaintToken?: string;
  taskId?: string;
  departmentCode?: string;
  targetDepartmentId?: string;
  targetUserId?: string;
  citizenId?: string;
  summary: string;
  timestamp: string;
}

const globalForBus = globalThis as unknown as {
  __jansahayakRealtimeBus?: EventEmitter;
  __jansahayakRealtimeHistory?: RealtimePayload[];
};

const bus =
  globalForBus.__jansahayakRealtimeBus ||
  (() => {
    const ee = new EventEmitter();
    ee.setMaxListeners(200);
    return ee;
  })();

const history: RealtimePayload[] = globalForBus.__jansahayakRealtimeHistory || [];

if (!globalForBus.__jansahayakRealtimeBus) {
  globalForBus.__jansahayakRealtimeBus = bus;
}
if (!globalForBus.__jansahayakRealtimeHistory) {
  globalForBus.__jansahayakRealtimeHistory = history;
}

export function publishRealtimeEvent(
  event: Omit<RealtimePayload, 'id' | 'timestamp'>
): RealtimePayload {
  const payload: RealtimePayload = {
    ...event,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
  };
  history.push(payload);
  if (history.length > 200) {
    history.splice(0, history.length - 200);
  }
  bus.emit('governance-event', payload);
  return payload;
}

export function subscribeRealtimeEvents(
  listener: (event: RealtimePayload) => void
): () => void {
  bus.on('governance-event', listener);
  return () => {
    bus.off('governance-event', listener);
  };
}

export function getRecentRealtimeEvents(sinceIso?: string | null): RealtimePayload[] {
  if (!sinceIso) return history.slice(-20);
  const sinceMs = new Date(sinceIso).getTime();
  if (Number.isNaN(sinceMs)) return history.slice(-20);
  return history.filter((e) => new Date(e.timestamp).getTime() > sinceMs).slice(-50);
}
