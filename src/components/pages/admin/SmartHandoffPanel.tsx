'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  Clock,
  FastForward,
  History,
  Mail,
  MessageSquare,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';

// ============================================================================
// Types & Constants
// ============================================================================

type HandoffStatus = 'Pending' | 'In Progress' | 'Completed';
type HandoffPriority = 'Critical' | 'Medium' | 'Low';
type EscalationTier = 'Junior Officer' | 'Senior Officer' | 'Department Head';
type ComplaintCategory = 'Pothole' | 'Water Leakage' | 'Garbage' | 'Streetlight' | 'Drainage';
type LiveFilter = 'All' | 'Overdue' | 'Transferred' | 'Completed';

export interface HandoffHistoryRecord {
  id: string;
  complaintId: string;
  fromOwner: string;
  toOwner: string;
  reason: string;
  timestamp: number;
  type: 'created' | 'assigned' | 'handoff' | 'rerouted' | 'completed';
}

export interface LiveComplaint {
  id: string;
  title: string;
  category: ComplaintCategory;
  department: string;
  tier: EscalationTier;
  owner: string;
  status: HandoffStatus;
  priority: HandoffPriority;
  deadlineMs: number;
  createdAtMs: number;
  handoffCount: number;
  transferred: boolean;
  executiveEscalated?: boolean;
  citizenName: string;
  citizenPhone: string;
  citizenEmail: string;
  location: string;
  history: HandoffHistoryRecord[];
}

interface ActivityItem {
  id: string;
  complaintId: string;
  text: string;
  timestamp: number;
  kind: 'handoff' | 'assigned' | 'rerouted' | 'completed' | 'overdue' | 'demo';
}

interface NotificationItem {
  id: string;
  complaintId: string;
  title: string;
  message: string;
  timestamp: number;
  read: boolean;
}

interface CitizenCommItem {
  id: string;
  complaintId: string;
  channel: 'SMS' | 'EMAIL';
  recipient: string;
  message: string;
  timestamp: number;
}

interface ToastItem {
  id: string;
  text: string;
  kind: 'handoff' | 'rerouted' | 'completed' | 'overdue' | 'info';
  createdAt: number;
}

const STORAGE_KEYS = {
  complaints: 'jansahayak_smart_handoff_complaints_v1',
  history: 'jansahayak_smart_handoff_history_v1',
  activity: 'jansahayak_smart_handoff_activity_v1',
  notifications: 'jansahayak_smart_handoff_notifications_v1',
  comms: 'jansahayak_smart_handoff_comms_v1',
};

const TIER_ORDER: EscalationTier[] = ['Junior Officer', 'Senior Officer', 'Department Head'];

const CATEGORY_TO_DEPT: Record<ComplaintCategory, string> = {
  Pothole: 'PWD',
  'Water Leakage': 'Water Dept',
  Garbage: 'Sanitation',
  Streetlight: 'Electrical Dept',
  Drainage: 'Drainage Dept',
};

const DEPT_OFFICERS: Record<string, Record<EscalationTier, string>> = {
  PWD: {
    'Junior Officer': 'Amit Kulkarni',
    'Senior Officer': 'Rajesh Sharma',
    'Department Head': 'Dr. Anand Gaikwad',
  },
  'Water Dept': {
    'Junior Officer': 'Rohan Patil',
    'Senior Officer': 'Meena Joshi',
    'Department Head': 'Mrs. Kavita Rao',
  },
  Sanitation: {
    'Junior Officer': 'Sagar Deshmukh',
    'Senior Officer': 'Pravin Kale',
    'Department Head': 'Mr. Sanjay Shinde',
  },
  'Electrical Dept': {
    'Junior Officer': 'Vikram Jadhav',
    'Senior Officer': 'Sunita Pawar',
    'Department Head': 'Er. Mahesh Chavan',
  },
  'Drainage Dept': {
    'Junior Officer': 'Nikhil More',
    'Senior Officer': 'Deepak Sawant',
    'Department Head': 'Er. Vivek Salunkhe',
  },
};

const ALL_DEPARTMENTS = Object.keys(DEPT_OFFICERS);
const ALL_CATEGORIES = Object.keys(CATEGORY_TO_DEPT) as ComplaintCategory[];

// ============================================================================
// Pure Formatting Helpers
// ============================================================================

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function getOfficerName(department: string, tier: EscalationTier): string {
  return DEPT_OFFICERS[department]?.[tier] || DEPT_OFFICERS.PWD[tier];
}

function formatOwnerLabel(name: string, tier: EscalationTier): string {
  return `${name} (${tier})`;
}

function formatTimeOfDay(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function formatCountdown(deadlineMs: number, nowMs: number): { label: string; isOverdue: boolean } {
  const diffSec = Math.floor((deadlineMs - nowMs) / 1000);
  const isOverdue = diffSec <= 0;
  const absSec = Math.abs(diffSec);
  const hh = String(Math.floor(absSec / 3600)).padStart(2, '0');
  const mm = String(Math.floor((absSec % 3600) / 60)).padStart(2, '0');
  const ss = String(absSec % 60).padStart(2, '0');
  return {
    label: isOverdue ? `${hh}:${mm}:${ss} overdue` : `${hh}:${mm}:${ss} left`,
    isOverdue,
  };
}

function formatRelativeTime(timestampMs: number, nowMs: number): string {
  const sec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (sec < 10) return 'Just now';
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  return `${hr}h ago`;
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in demo mode
  }
}

// ============================================================================
// Demo Seed Builder (3 Judge-Ready Real-Time Complaints)
// ============================================================================

function buildDemoSeed(nowMs: number, firstDeadlineSec = 10): {
  complaints: LiveComplaint[];
  history: HandoffHistoryRecord[];
  activity: ActivityItem[];
  notifications: NotificationItem[];
  comms: CitizenCommItem[];
} {
  const c1Created = nowMs - 10 * 60_000;
  const c1Assigned = nowMs - 5 * 60_000;
  const c1History: HandoffHistoryRecord[] = [
    {
      id: uid('h'),
      complaintId: '#123',
      fromOwner: 'Citizen Portal',
      toOwner: 'Intake Queue',
      reason: 'Complaint Registered',
      timestamp: c1Created,
      type: 'created',
    },
    {
      id: uid('h'),
      complaintId: '#123',
      fromOwner: 'Intake Queue',
      toOwner: 'Amit Kulkarni (Junior Officer)',
      reason: 'Auto-assigned by Category (Pothole → PWD)',
      timestamp: c1Assigned,
      type: 'assigned',
    },
  ];

  const c2Created = nowMs - 18 * 60_000;
  const c2Assigned = nowMs - 12 * 60_000;
  const c2History: HandoffHistoryRecord[] = [
    {
      id: uid('h'),
      complaintId: '#124',
      fromOwner: 'Citizen Portal',
      toOwner: 'Intake Queue',
      reason: 'Complaint Registered',
      timestamp: c2Created,
      type: 'created',
    },
    {
      id: uid('h'),
      complaintId: '#124',
      fromOwner: 'Intake Queue',
      toOwner: 'Rohan Patil (Junior Officer)',
      reason: 'Auto-assigned by Category (Water Leakage → Water Dept)',
      timestamp: c2Assigned,
      type: 'assigned',
    },
  ];

  const c3Created = nowMs - 95 * 60_000;
  const c3Assigned = nowMs - 88 * 60_000;
  const c3H1 = nowMs - 60 * 60_000;
  const c3H2 = nowMs - 32 * 60_000;
  const c3Done = nowMs - 8 * 60_000;
  const c3History: HandoffHistoryRecord[] = [
    {
      id: uid('h'),
      complaintId: '#125',
      fromOwner: 'Citizen Portal',
      toOwner: 'Intake Queue',
      reason: 'Complaint Registered',
      timestamp: c3Created,
      type: 'created',
    },
    {
      id: uid('h'),
      complaintId: '#125',
      fromOwner: 'Intake Queue',
      toOwner: 'Sagar Deshmukh (Junior Officer)',
      reason: 'Auto-assigned by Category (Garbage → Sanitation)',
      timestamp: c3Assigned,
      type: 'assigned',
    },
    {
      id: uid('h'),
      complaintId: '#125',
      fromOwner: 'Sagar Deshmukh (Junior Officer)',
      toOwner: 'Pravin Kale (Senior Officer)',
      reason: 'Deadline Missed',
      timestamp: c3H1,
      type: 'handoff',
    },
    {
      id: uid('h'),
      complaintId: '#125',
      fromOwner: 'Pravin Kale (Senior Officer)',
      toOwner: 'Mr. Sanjay Shinde (Department Head)',
      reason: 'Cannot Resolve (Heavy Equipment Required)',
      timestamp: c3H2,
      type: 'handoff',
    },
    {
      id: uid('h'),
      complaintId: '#125',
      fromOwner: 'Mr. Sanjay Shinde (Department Head)',
      toOwner: 'Closed & Verified',
      reason: 'Completed after 2 handoffs',
      timestamp: c3Done,
      type: 'completed',
    },
  ];

  const complaints: LiveComplaint[] = [
    {
      id: '#123',
      title: 'Deep Pothole near Main Market Square',
      category: 'Pothole',
      department: 'PWD',
      tier: 'Junior Officer',
      owner: 'Amit Kulkarni',
      status: 'In Progress',
      priority: 'Critical',
      deadlineMs: nowMs + firstDeadlineSec * 1000,
      createdAtMs: c1Created,
      handoffCount: 0,
      transferred: false,
      citizenName: 'Rahul Verma',
      citizenPhone: '+91 98230 11223',
      citizenEmail: 'rahul.verma@citizen.in',
      location: 'Main Market, Ward 2',
      history: c1History,
    },
    {
      id: '#124',
      title: 'Water Pipeline Leakage outside Bus Stand',
      category: 'Water Leakage',
      department: 'Water Dept',
      tier: 'Junior Officer',
      owner: 'Rohan Patil',
      status: 'Pending',
      priority: 'Medium',
      deadlineMs: nowMs + (2 * 3600 + 14 * 60 + 32) * 1000,
      createdAtMs: c2Created,
      handoffCount: 0,
      transferred: false,
      citizenName: 'Priya Deshmukh',
      citizenPhone: '+91 98501 44556',
      citizenEmail: 'priya.d@citizen.in',
      location: 'Central Bus Stand, Ward 3',
      history: c2History,
    },
    {
      id: '#125',
      title: 'Garbage Overflow near Ward 3 School Gate',
      category: 'Garbage',
      department: 'Sanitation',
      tier: 'Department Head',
      owner: 'Mr. Sanjay Shinde',
      status: 'Completed',
      priority: 'Low',
      deadlineMs: nowMs - 10 * 60_000,
      createdAtMs: c3Created,
      handoffCount: 2,
      transferred: true,
      citizenName: 'Sneha Kulkarni',
      citizenPhone: '+91 97642 77889',
      citizenEmail: 'sneha.k@citizen.in',
      location: 'Govt. School Road, Ward 3',
      history: c3History,
    },
  ];

  const history = [...c3History, ...c2History, ...c1History].sort((a, b) => b.timestamp - a.timestamp);

  const activity: ActivityItem[] = [
    {
      id: uid('act'),
      complaintId: '#123',
      text: `Real-time demo seeded — #123 deadline set in ${firstDeadlineSec}s`,
      timestamp: nowMs,
      kind: 'demo',
    },
    {
      id: uid('act'),
      complaintId: '#123',
      text: 'Officer assigned — Amit Kulkarni (PWD)',
      timestamp: c1Assigned,
      kind: 'assigned',
    },
    {
      id: uid('act'),
      complaintId: '#125',
      text: 'Completed after 2 handoffs — Mr. Sanjay Shinde (Sanitation)',
      timestamp: c3Done,
      kind: 'completed',
    },
  ];

  const notifications: NotificationItem[] = [
    {
      id: uid('ntf'),
      complaintId: '#123',
      title: 'Watching Live SLA Timer',
      message: `Complaint #123 auto-escalates in ${firstDeadlineSec}s if not completed.`,
      timestamp: nowMs,
      read: false,
    },
  ];

  const comms: CitizenCommItem[] = [
    {
      id: uid('sms'),
      complaintId: '#125',
      channel: 'SMS',
      recipient: '+91 97642 77889',
      message: 'Your complaint #125 (Garbage) has been Completed by Mr. Sanjay Shinde (Department Head).',
      timestamp: c3Done,
    },
    {
      id: uid('eml'),
      complaintId: '#123',
      channel: 'EMAIL',
      recipient: 'rahul.verma@citizen.in',
      message: 'Complaint #123 assigned to Amit Kulkarni (PWD Junior Officer). Live tracking active.',
      timestamp: c1Assigned,
    },
  ];

  return { complaints, history, activity, notifications, comms };
}

// ============================================================================
// Pure Transition Effects Helper
// ============================================================================

interface TransitionResult {
  nextComplaint: LiveComplaint;
  historyEntry: HandoffHistoryRecord;
  activityItem: ActivityItem;
  notificationItem: NotificationItem;
  smsItem: CitizenCommItem;
  emailItem: CitizenCommItem;
  toast: ToastItem;
}

function buildEscalationTransition(
  c: LiveComplaint,
  reason: string,
  nowMs: number,
  resetDeadlineMs = 60_000
): TransitionResult | null {
  const curIdx = TIER_ORDER.indexOf(c.tier);
  if (curIdx === -1 || curIdx >= TIER_ORDER.length - 1) return null;

  const nextTier = TIER_ORDER[curIdx + 1];
  const nextOfficer = getOfficerName(c.department, nextTier);
  const fromLabel = formatOwnerLabel(c.owner, c.tier);
  const toLabel = formatOwnerLabel(nextOfficer, nextTier);

  const historyEntry: HandoffHistoryRecord = {
    id: uid('h'),
    complaintId: c.id,
    fromOwner: fromLabel,
    toOwner: toLabel,
    reason,
    timestamp: nowMs,
    type: 'handoff',
  };

  const nextComplaint: LiveComplaint = {
    ...c,
    tier: nextTier,
    owner: nextOfficer,
    status: c.status === 'Pending' ? 'In Progress' : c.status,
    deadlineMs: nowMs + resetDeadlineMs,
    handoffCount: c.handoffCount + 1,
    transferred: true,
    executiveEscalated: false,
    history: [...c.history, historyEntry],
  };

  const toastText = `Complaint ${c.id} handed off to ${nextTier} ${nextOfficer}. Citizen notified.`;

  return {
    nextComplaint,
    historyEntry,
    activityItem: {
      id: uid('act'),
      complaintId: c.id,
      text: `Handoff done (${c.id} → ${nextOfficer}, ${reason})`,
      timestamp: nowMs,
      kind: 'handoff',
    },
    notificationItem: {
      id: uid('ntf'),
      complaintId: c.id,
      title: `Handoff: ${c.id} → ${nextTier}`,
      message: `${fromLabel} → ${toLabel}. Reason: ${reason}.`,
      timestamp: nowMs,
      read: false,
    },
    smsItem: {
      id: uid('sms'),
      complaintId: c.id,
      channel: 'SMS',
      recipient: c.citizenPhone,
      message: `JanSahayak AI: ${c.id} escalated to ${nextTier} ${nextOfficer} (${c.department}). Reason: ${reason}.`,
      timestamp: nowMs,
    },
    emailItem: {
      id: uid('eml'),
      complaintId: c.id,
      channel: 'EMAIL',
      recipient: c.citizenEmail,
      message: `Subject: Update on ${c.id} — Your grievance was handed off from ${fromLabel} to ${toLabel} (${reason}).`,
      timestamp: nowMs,
    },
    toast: {
      id: uid('tst'),
      text: toastText,
      kind: 'handoff',
      createdAt: nowMs,
    },
  };
}

function buildAutoRouteTransition(c: LiveComplaint, nowMs: number): TransitionResult | null {
  const expectedDept = CATEGORY_TO_DEPT[c.category];
  if (!expectedDept || c.department === expectedDept) return null;

  const targetTier: EscalationTier = c.tier;
  const nextOfficer = getOfficerName(expectedDept, targetTier);
  const fromLabel = `${c.owner} (${c.department})`;
  const toLabel = `${nextOfficer} (${expectedDept})`;
  const reason = `Auto-routed Wrong Dept (${c.category}: ${c.department} → ${expectedDept})`;

  const historyEntry: HandoffHistoryRecord = {
    id: uid('h'),
    complaintId: c.id,
    fromOwner: fromLabel,
    toOwner: toLabel,
    reason,
    timestamp: nowMs,
    type: 'rerouted',
  };

  const nextComplaint: LiveComplaint = {
    ...c,
    department: expectedDept,
    owner: nextOfficer,
    transferred: true,
    handoffCount: c.handoffCount + 1,
    history: [...c.history, historyEntry],
  };

  const toastText = `Complaint ${c.id} auto-routed to ${expectedDept} (${nextOfficer}). Citizen notified.`;

  return {
    nextComplaint,
    historyEntry,
    activityItem: {
      id: uid('act'),
      complaintId: c.id,
      text: `Auto-routed ${c.id} (${c.category} → ${expectedDept})`,
      timestamp: nowMs,
      kind: 'rerouted',
    },
    notificationItem: {
      id: uid('ntf'),
      complaintId: c.id,
      title: `Auto-Routed: ${c.id} → ${expectedDept}`,
      message: `${c.category} moved from ${c.department} to ${expectedDept} (${nextOfficer}).`,
      timestamp: nowMs,
      read: false,
    },
    smsItem: {
      id: uid('sms'),
      complaintId: c.id,
      channel: 'SMS',
      recipient: c.citizenPhone,
      message: `JanSahayak AI: ${c.id} re-routed to correct dept ${expectedDept}. Assigned to ${nextOfficer}.`,
      timestamp: nowMs,
    },
    emailItem: {
      id: uid('eml'),
      complaintId: c.id,
      channel: 'EMAIL',
      recipient: c.citizenEmail,
      message: `Subject: Dept Auto-Route ${c.id} — Moved from ${c.department} to ${expectedDept} based on category (${c.category}).`,
      timestamp: nowMs,
    },
    toast: {
      id: uid('tst'),
      text: toastText,
      kind: 'rerouted',
      createdAt: nowMs,
    },
  };
}

// ============================================================================
// Component
// ============================================================================

export default function SmartHandoffPanel() {
  const [hydrated, setHydrated] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [complaints, setComplaints] = useState<LiveComplaint[]>([]);
  const [historyLog, setHistoryLog] = useState<HandoffHistoryRecord[]>([]);
  const [activityFeed, setActivityFeed] = useState<ActivityItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [citizenComms, setCitizenComms] = useState<CitizenCommItem[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [filter, setFilter] = useState<LiveFilter>('All');
  const [bellOpen, setBellOpen] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [lastCheckMs, setLastCheckMs] = useState<number>(0);

  // Add complaint form state
  const [newCategory, setNewCategory] = useState<ComplaintCategory>('Pothole');
  const [newDepartment, setNewDepartment] = useState<string>('Water Dept'); // Intentionally wrong default to demo auto-routing!
  const [newPriority, setNewPriority] = useState<HandoffPriority>('Critical');
  const [newTitle, setNewTitle] = useState('Road Cave-in near Shivaji Chowk');
  const [newDeadlineSec, setNewDeadlineSec] = useState(15);

  const complaintsRef = useRef<LiveComplaint[]>([]);
  complaintsRef.current = complaints;

  // Hydrate from localStorage on client mount
  useEffect(() => {
    const storedComplaints = readJson<LiveComplaint[] | null>(STORAGE_KEYS.complaints, null);
    if (storedComplaints && storedComplaints.length > 0) {
      setComplaints(storedComplaints);
      setHistoryLog(readJson<HandoffHistoryRecord[]>(STORAGE_KEYS.history, []));
      setActivityFeed(readJson<ActivityItem[]>(STORAGE_KEYS.activity, []));
      setNotifications(readJson<NotificationItem[]>(STORAGE_KEYS.notifications, []));
      setCitizenComms(readJson<CitizenCommItem[]>(STORAGE_KEYS.comms, []));
    } else {
      const seed = buildDemoSeed(Date.now(), 25);
      setComplaints(seed.complaints);
      setHistoryLog(seed.history);
      setActivityFeed(seed.activity);
      setNotifications(seed.notifications);
      setCitizenComms(seed.comms);
    }
    setNowMs(Date.now());
    setLastCheckMs(Date.now());
    setHydrated(true);
  }, []);

  // Persist to localStorage on state changes (after hydration)
  useEffect(() => {
    if (!hydrated) return;
    writeJson(STORAGE_KEYS.complaints, complaints);
    writeJson(STORAGE_KEYS.history, historyLog);
    writeJson(STORAGE_KEYS.activity, activityFeed);
    writeJson(STORAGE_KEYS.notifications, notifications);
    writeJson(STORAGE_KEYS.comms, citizenComms);
  }, [hydrated, complaints, historyLog, activityFeed, notifications, citizenComms]);

  // Helper to commit one or more transition effects safely outside state updaters
  const applyTransitions = useCallback((transitions: TransitionResult[], updatedList?: LiveComplaint[]) => {
    if (transitions.length === 0) return;

    const mapById = new Map(transitions.map((t) => [t.nextComplaint.id, t.nextComplaint]));
    setComplaints((prev) => {
      const base = updatedList || prev;
      return base.map((c) => mapById.get(c.id) || c);
    });
    setHistoryLog((prev) => [...transitions.map((t) => t.historyEntry), ...prev].slice(0, 120));
    setActivityFeed((prev) => [...transitions.map((t) => t.activityItem), ...prev].slice(0, 60));
    setNotifications((prev) => [...transitions.map((t) => t.notificationItem), ...prev].slice(0, 50));
    setCitizenComms((prev) =>
      [...transitions.flatMap((t) => [t.smsItem, t.emailItem]), ...prev].slice(0, 80)
    );
    setToasts((prev) => [...transitions.map((t) => t.toast), ...prev].slice(0, 5));
  }, []);

  const pushToast = useCallback((text: string, kind: ToastItem['kind'] = 'info') => {
    setToasts((prev) => [{ id: uid('tst'), text, kind, createdAt: Date.now() }, ...prev].slice(0, 5));
  }, []);

  // Auto-handoff & auto-route check function (runs every 5s)
  const runAutoHandoffCheck = useCallback(() => {
    const now = Date.now();
    setLastCheckMs(now);
    const current = complaintsRef.current;
    if (!current.length) return;

    const transitions: TransitionResult[] = [];
    const executiveAlerts: {
      complaint: LiveComplaint;
      activity: ActivityItem;
      notification: NotificationItem;
      sms: CitizenCommItem;
      toast: ToastItem;
    }[] = [];

    for (const c of current) {
      if (c.status === 'Completed') continue;

      // 1) Wrong department auto-routing check
      const routeTr = buildAutoRouteTransition(c, now);
      if (routeTr) {
        transitions.push(routeTr);
        continue;
      }

      // 2) Deadline crossed -> auto-transfer Junior -> Senior -> Department Head
      if (now >= c.deadlineMs) {
        const escTr = buildEscalationTransition(c, 'Deadline Missed', now, 60_000);
        if (escTr) {
          transitions.push(escTr);
        } else if (!c.executiveEscalated) {
          // Already at Department Head and still overdue — flag once as Executive Overdue Alert
          executiveAlerts.push({
            complaint: { ...c, executiveEscalated: true },
            activity: {
              id: uid('act'),
              complaintId: c.id,
              text: `OVERDUE at Dept Head — ${c.id} flagged for Commissioner review`,
              timestamp: now,
              kind: 'overdue',
            },
            notification: {
              id: uid('ntf'),
              complaintId: c.id,
              title: `Executive Alert: ${c.id} OVERDUE`,
              message: `${c.owner} (Department Head) crossed deadline. Immediate action needed.`,
              timestamp: now,
              read: false,
            },
            sms: {
              id: uid('sms'),
              complaintId: c.id,
              channel: 'SMS',
              recipient: c.citizenPhone,
              message: `JanSahayak AI: ${c.id} is OVERDUE at Department Head level. Priority executive alert triggered.`,
              timestamp: now,
            },
            toast: {
              id: uid('tst'),
              text: `Complaint ${c.id} is OVERDUE at Department Head level. Executive alert sent.`,
              kind: 'overdue',
              createdAt: now,
            },
          });
        }
      }
    }

    if (transitions.length > 0) {
      applyTransitions(transitions);
    }

    if (executiveAlerts.length > 0) {
      const alertMap = new Map(executiveAlerts.map((a) => [a.complaint.id, a.complaint]));
      setComplaints((prev) => prev.map((c) => alertMap.get(c.id) || c));
      setActivityFeed((prev) => [...executiveAlerts.map((a) => a.activity), ...prev].slice(0, 60));
      setNotifications((prev) => [...executiveAlerts.map((a) => a.notification), ...prev].slice(0, 50));
      setCitizenComms((prev) => [...executiveAlerts.map((a) => a.sms), ...prev].slice(0, 80));
      setToasts((prev) => [...executiveAlerts.map((a) => a.toast), ...prev].slice(0, 5));
    }
  }, [applyTransitions]);

  // 1-second timer: live countdown + relative times + toast auto-dismiss
  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      setToasts((prev) => prev.filter((t) => now - t.createdAt < 6500));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hydrated]);

  // 5-second timer: REAL-TIME auto-handoff & category auto-routing loop
  useEffect(() => {
    if (!hydrated) return;
    const interval = window.setInterval(() => {
      runAutoHandoffCheck();
    }, 5000);
    return () => window.clearInterval(interval);
  }, [hydrated, runAutoHandoffCheck]);

  // ============================================================================
  // Manual Actions
  // ============================================================================

  const handleSeedDemo = () => {
    const now = Date.now();
    const seed = buildDemoSeed(now, 10);
    setComplaints(seed.complaints);
    setHistoryLog(seed.history);
    setActivityFeed(seed.activity);
    setNotifications(seed.notifications);
    setCitizenComms(seed.comms);
    setFilter('All');
    setNowMs(now);
    pushToast('Demo seeded! Watch #123 auto-transfer in 10 seconds.', 'info');
  };

  const handleSimulateOneMin = () => {
    const now = Date.now();
    setComplaints((prev) =>
      prev.map((c) => (c.status === 'Completed' ? c : { ...c, deadlineMs: c.deadlineMs - 60_000 }))
    );
    setActivityFeed((prev) =>
      [
        {
          id: uid('act'),
          complaintId: 'SYS',
          text: 'Fast-forwarded active deadlines by 1 minute (demo)',
          timestamp: now,
          kind: 'demo' as const,
        },
        ...prev,
      ].slice(0, 60)
    );
    setNowMs(now);
    pushToast('Simulated +1 min passed — overdue cards will auto-handoff in ≤ 5s.', 'info');
  };

  const handleCannotResolve = (complaintId: string) => {
    const target = complaints.find((c) => c.id === complaintId);
    if (!target || target.status === 'Completed') return;
    const now = Date.now();
    const tr = buildEscalationTransition(target, 'Cannot Resolve (Manual Escalation)', now, 60_000);
    if (!tr) {
      pushToast(`Complaint ${target.id} is already with Department Head (${target.owner}).`, 'overdue');
      return;
    }
    applyTransitions([tr]);
  };

  const handleStartWork = (complaintId: string) => {
    const target = complaints.find((c) => c.id === complaintId);
    if (!target || target.status !== 'Pending') return;
    const now = Date.now();
    setComplaints((prev) =>
      prev.map((c) => (c.id === complaintId ? { ...c, status: 'In Progress' } : c))
    );
    setActivityFeed((prev) =>
      [
        {
          id: uid('act'),
          complaintId,
          text: `Status updated — ${complaintId} moved to In Progress`,
          timestamp: now,
          kind: 'assigned' as const,
        },
        ...prev,
      ].slice(0, 60)
    );
    pushToast(`Complaint ${complaintId} is now In Progress.`, 'info');
  };

  const handleMarkCompleted = (complaintId: string) => {
    const target = complaints.find((c) => c.id === complaintId);
    if (!target || target.status === 'Completed') return;
    const now = Date.now();
    const fromLabel = formatOwnerLabel(target.owner, target.tier);
    const entry: HandoffHistoryRecord = {
      id: uid('h'),
      complaintId: target.id,
      fromOwner: fromLabel,
      toOwner: 'Closed & Verified',
      reason: 'Completed',
      timestamp: now,
      type: 'completed',
    };

    setComplaints((prev) =>
      prev.map((c) =>
        c.id === complaintId
          ? { ...c, status: 'Completed', executiveEscalated: false, history: [...c.history, entry] }
          : c
      )
    );
    setHistoryLog((prev) => [entry, ...prev].slice(0, 120));
    setActivityFeed((prev) =>
      [
        {
          id: uid('act'),
          complaintId,
          text: `Completed — ${complaintId} resolved by ${target.owner}`,
          timestamp: now,
          kind: 'completed' as const,
        },
        ...prev,
      ].slice(0, 60)
    );
    setNotifications((prev) =>
      [
        {
          id: uid('ntf'),
          complaintId,
          title: `Completed: ${complaintId}`,
          message: `Resolved by ${fromLabel}. Citizen notified via SMS & Email.`,
          timestamp: now,
          read: false,
        },
        ...prev,
      ].slice(0, 50)
    );
    setCitizenComms((prev) =>
      [
        {
          id: uid('sms'),
          complaintId,
          channel: 'SMS' as const,
          recipient: target.citizenPhone,
          message: `JanSahayak AI: Good news! Complaint ${complaintId} has been marked Completed.`,
          timestamp: now,
        },
        {
          id: uid('eml'),
          complaintId,
          channel: 'EMAIL' as const,
          recipient: target.citizenEmail,
          message: `Subject: Resolved ${complaintId} — Completed by ${fromLabel}.`,
          timestamp: now,
        },
        ...prev,
      ].slice(0, 80)
    );
    pushToast(`Complaint ${complaintId} completed! Citizen notified.`, 'completed');
  };

  const handleAddComplaint = (e: React.FormEvent) => {
    e.preventDefault();
    const now = Date.now();
    const maxNum = complaints.reduce((max, c) => {
      const n = parseInt(c.id.replace('#', ''), 10);
      return Number.isFinite(n) && n > max ? n : max;
    }, 125);
    const id = `#${maxNum + 1}`;
    const owner = getOfficerName(newDepartment, 'Junior Officer');
    const isWrongDept = newDepartment !== CATEGORY_TO_DEPT[newCategory];
    const h1: HandoffHistoryRecord = {
      id: uid('h'),
      complaintId: id,
      fromOwner: 'Citizen Portal',
      toOwner: 'Intake Queue',
      reason: 'Complaint Registered',
      timestamp: now,
      type: 'created',
    };
    const h2: HandoffHistoryRecord = {
      id: uid('h'),
      complaintId: id,
      fromOwner: 'Intake Queue',
      toOwner: `${owner} (${newDepartment})`,
      reason: isWrongDept ? `Initial Route (Wrong Dept: ${newDepartment})` : `Assigned (${newDepartment})`,
      timestamp: now,
      type: 'assigned',
    };

    const created: LiveComplaint = {
      id,
      title: newTitle.trim() || `${newCategory} issue reported`,
      category: newCategory,
      department: newDepartment,
      tier: 'Junior Officer',
      owner,
      status: 'Pending',
      priority: newPriority,
      deadlineMs: now + Math.max(5, Number(newDeadlineSec) || 15) * 1000,
      createdAtMs: now,
      handoffCount: 0,
      transferred: false,
      citizenName: 'Demo Citizen',
      citizenPhone: '+91 98200 55443',
      citizenEmail: 'citizen.demo@jansahayak.in',
      location: 'Shivaji Chowk, Ward 5',
      history: [h1, h2],
    };

    setComplaints((prev) => [created, ...prev]);
    setHistoryLog((prev) => [h2, h1, ...prev].slice(0, 120));
    setActivityFeed((prev) =>
      [
        {
          id: uid('act'),
          complaintId: id,
          text: isWrongDept
            ? `New case ${id} placed in wrong dept (${newDepartment}) — auto-route in ≤ 5s`
            : `Officer assigned — ${owner} (${newDepartment})`,
          timestamp: now,
          kind: 'assigned' as const,
        },
        ...prev,
      ].slice(0, 60)
    );
    setShowAddForm(false);
    setNowMs(now);
    pushToast(
      isWrongDept
        ? `Added ${id} in WRONG dept (${newDepartment}). Watch auto-route to ${CATEGORY_TO_DEPT[newCategory]} in ≤ 5s!`
        : `Added ${id} assigned to ${owner} (${newDepartment}).`,
      'info'
    );
  };

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const counts = useMemo(() => {
    const overdue = complaints.filter((c) => c.status !== 'Completed' && nowMs >= c.deadlineMs).length;
    const transferred = complaints.filter((c) => c.transferred || c.handoffCount > 0).length;
    const completed = complaints.filter((c) => c.status === 'Completed').length;
    return { All: complaints.length, Overdue: overdue, Transferred: transferred, Completed: completed };
  }, [complaints, nowMs]);

  const filteredComplaints = useMemo(() => {
    return complaints.filter((c) => {
      if (filter === 'Overdue') return c.status !== 'Completed' && nowMs >= c.deadlineMs;
      if (filter === 'Transferred') return c.transferred || c.handoffCount > 0;
      if (filter === 'Completed') return c.status === 'Completed';
      return true;
    });
  }, [complaints, filter, nowMs]);

  // ============================================================================
  // Render
  // ============================================================================

  if (!hydrated) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 text-xs text-slate-600">
        Initializing Real-Time Smart Handoff engine…
      </div>
    );
  }

  return (
    <div className="space-y-4 relative">
      {/* Real-Time Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 w-full max-w-sm pointer-events-none">
          {toasts.map((t) => {
            const color =
              t.kind === 'overdue'
                ? 'bg-rose-600 border-rose-700 text-white'
                : t.kind === 'completed'
                ? 'bg-emerald-600 border-emerald-700 text-white'
                : t.kind === 'rerouted'
                ? 'bg-indigo-600 border-indigo-700 text-white'
                : t.kind === 'handoff'
                ? 'bg-slate-900 border-slate-700 text-white'
                : 'bg-blue-600 border-blue-700 text-white';
            return (
              <div
                key={t.id}
                className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 shadow-lg text-xs font-medium transition-all ${color}`}
              >
                <Bell className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="flex-1 leading-snug">{t.text}</span>
                <button
                  onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                  className="opacity-75 hover:opacity-100 cursor-pointer"
                  aria-label="Dismiss toast"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Header Card (Matches 06 Hotspots design) */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-slate-900">Real-Time Smart Handoff Loops</h2>
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold uppercase tracking-wide">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              LIVE
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-0.5">
            Zero-refresh SLA countdown (1s tick) · Auto-handoff loop (5s check): Junior Officer → Senior Officer → Department Head · Category auto-routing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 relative">
          {/* Notification Bell with red count badge */}
          <div className="relative">
            <button
              onClick={() => setBellOpen((o) => !o)}
              className="relative inline-flex items-center justify-center p-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 cursor-pointer"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shadow-xs">
                  {unreadCount}
                </span>
              )}
            </button>

            {bellOpen && (
              <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-xl z-40 overflow-hidden">
                <div className="px-3 py-2 border-b bg-slate-50 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900">Notifications ({unreadCount} unread)</span>
                  <button
                    onClick={() => setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))}
                    className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Mark all read
                  </button>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y">
                  {notifications.length === 0 ? (
                    <p className="p-3 text-xs text-slate-500">No notifications yet.</p>
                  ) : (
                    notifications.slice(0, 15).map((n) => (
                      <div key={n.id} className={`p-2.5 text-xs ${n.read ? 'bg-white' : 'bg-amber-50/60'}`}>
                        <div className="flex items-center justify-between gap-2">
                          <strong className="text-slate-900">{n.title}</strong>
                          <span className="text-[10px] text-slate-500 shrink-0">
                            {formatRelativeTime(n.timestamp, nowMs)}
                          </span>
                        </div>
                        <p className="text-slate-600 mt-0.5 leading-snug">{n.message}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            onClick={() => setShowAddForm((s) => !s)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> Add Case / Wrong Dept
          </button>

          <button
            onClick={handleSimulateOneMin}
            className="px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
          >
            <FastForward className="w-3.5 h-3.5" /> Simulate 1 Min Pass
          </button>

          <button
            onClick={handleSeedDemo}
            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
          >
            <Sparkles className="w-3.5 h-3.5" /> Seed Real-Time Demo
          </button>
        </div>
      </div>

      {/* Optional Add Case / Wrong Dept Auto-Route Demo Bar */}
      {showAddForm && (
        <form
          onSubmit={handleAddComplaint}
          className="bg-blue-50/60 border border-blue-200 rounded-xl p-4 grid md:grid-cols-6 gap-2.5 items-end text-xs"
        >
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">Complaint Title</label>
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              placeholder="e.g., Road cave-in near Market"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">Category</label>
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as ComplaintCategory)}
              className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white"
            >
              {ALL_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{cat} → {CATEGORY_TO_DEPT[cat]}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">Initial Dept</label>
            <select
              value={newDepartment}
              onChange={(e) => setNewDepartment(e.target.value)}
              className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white"
            >
              {ALL_DEPARTMENTS.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}{dept !== CATEGORY_TO_DEPT[newCategory] ? ' (Wrong Dept!)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">Priority / SLA (sec)</label>
            <div className="flex gap-1.5">
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as HandoffPriority)}
                className="w-full px-1.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              >
                <option value="Critical">Critical</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
              <input
                type="number"
                min={5}
                max={7200}
                value={newDeadlineSec}
                onChange={(e) => setNewDeadlineSec(Number(e.target.value))}
                className="w-16 px-2 py-1.5 rounded-lg border border-slate-300 bg-white"
              />
            </div>
          </div>
          <div className="flex gap-1.5">
            <button
              type="submit"
              className="flex-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold cursor-pointer"
            >
              Close
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar + Loop Heartbeat */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(['All', 'Overdue', 'Transferred', 'Completed'] as LiveFilter[]).map((f) => {
            const active = filter === f;
            const badgeClass =
              f === 'Overdue' && counts[f] > 0
                ? 'bg-rose-600 text-white'
                : active
                ? 'bg-white/20 text-white'
                : 'bg-slate-200 text-slate-700';
            return (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {f}
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${badgeClass}`}>
                  {counts[f]}
                </span>
              </button>
            );
          })}
        </div>
        <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-emerald-600" />
          Auto-check every 5s · Last checked:{' '}
          <span className="font-mono text-slate-700">
            {lastCheckMs ? formatRelativeTime(lastCheckMs, nowMs) : '—'}
          </span>
        </div>
      </div>

      {/* Main Split Layout: Live Cards (Left) + Live Activity Feed & Citizen Logs (Right) */}
      <div className="grid lg:grid-cols-12 gap-4 items-start">
        {/* LEFT: LIVE COMPLAINT CARDS */}
        <div className="lg:col-span-8 space-y-3">
          {filteredComplaints.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
              No complaints match the <strong>{filter}</strong> filter.
            </div>
          ) : (
            filteredComplaints.map((c) => {
              const countdown = formatCountdown(c.deadlineMs, nowMs);
              const isOverdue = c.status !== 'Completed' && countdown.isOverdue;
              const isCompleted = c.status === 'Completed';
              const isDeptHead = c.tier === 'Department Head';

              const cardStyle = isOverdue
                ? 'border-rose-400 bg-rose-50/70 ring-1 ring-rose-300'
                : isCompleted
                ? 'border-emerald-200 bg-emerald-50/40'
                : 'border-slate-200 bg-white';

              const statusBadge =
                c.status === 'Completed'
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                  : c.status === 'In Progress'
                  ? 'bg-blue-100 text-blue-800 border-blue-200'
                  : 'bg-amber-100 text-amber-800 border-amber-200';

              const priorityBadge =
                c.priority === 'Critical'
                  ? 'bg-rose-100 text-rose-800 border-rose-200'
                  : c.priority === 'Medium'
                  ? 'bg-amber-100 text-amber-800 border-amber-200'
                  : 'bg-emerald-100 text-emerald-800 border-emerald-200';

              return (
                <div
                  key={c.id}
                  className={`border rounded-xl p-4 space-y-3 transition-colors duration-300 ${cardStyle}`}
                >
                  {/* Top row: ID + Title + Badges */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-bold text-slate-900">{c.id}</span>
                        <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${statusBadge}`}>
                          {c.status}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${priorityBadge}`}>
                          {c.priority}
                        </span>
                        {isOverdue && (
                          <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold inline-flex items-center gap-1 animate-pulse">
                            <AlertTriangle className="w-3 h-3" /> OVERDUE
                          </span>
                        )}
                        {c.handoffCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-bold">
                            {c.handoffCount} Handoff{c.handoffCount > 1 ? 's' : ''}
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-slate-900">{c.title}</h3>
                      <p className="text-[11px] text-slate-600">
                        {c.category} · {c.location} · Citizen: {c.citizenName}
                      </p>
                    </div>

                    {/* Live 1-Second Countdown Box */}
                    <div
                      className={`px-3 py-1.5 rounded-lg border text-right min-w-[132px] ${
                        isOverdue
                          ? 'bg-rose-600 border-rose-700 text-white'
                          : isCompleted
                          ? 'bg-emerald-100 border-emerald-200 text-emerald-900'
                          : 'bg-slate-50 border-slate-200 text-slate-900'
                      }`}
                    >
                      <div className="text-[10px] font-semibold uppercase opacity-80">
                        {isCompleted ? 'SLA Status' : isOverdue ? 'Deadline Missed' : 'Live Deadline'}
                      </div>
                      <div className="font-mono text-xs font-bold flex items-center justify-end gap-1">
                        <Clock className="w-3 h-3 shrink-0" />
                        {isCompleted ? 'Resolved' : countdown.label}
                      </div>
                    </div>
                  </div>

                  {/* Metadata Grid: Owner / Department / Escalation Tier */}
                  <div className="grid sm:grid-cols-3 gap-2 text-xs bg-white/80 border border-slate-200/80 rounded-lg p-2.5">
                    <div>
                      <span className="text-[10px] font-semibold uppercase text-slate-500 block">Owner</span>
                      <span className="font-bold text-slate-900 inline-flex items-center gap-1">
                        <UserCheck className="w-3.5 h-3.5 text-slate-500" />
                        {c.owner}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] font-semibold uppercase text-slate-500 block">Department</span>
                      <span className="font-bold text-slate-900">{c.department}</span>
                      {c.department !== CATEGORY_TO_DEPT[c.category] && !isCompleted && (
                        <span className="ml-1.5 px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">
                          Auto-routing…
                        </span>
                      )}
                    </div>
                    <div>
                      <span className="text-[10px] font-semibold uppercase text-slate-500 block">Escalation Ladder</span>
                      <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                        {TIER_ORDER.map((t, i) => (
                          <React.Fragment key={t}>
                            <span
                              className={`text-[10px] px-1.5 py-0.2 rounded font-semibold ${
                                c.tier === t
                                  ? 'bg-slate-900 text-white'
                                  : TIER_ORDER.indexOf(c.tier) > i
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {t === 'Junior Officer' ? 'Jr' : t === 'Senior Officer' ? 'Sr' : 'Head'}
                            </span>
                            {i < 2 && <ArrowRight className="w-2.5 h-2.5 text-slate-400" />}
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Live Handoff Timeline */}
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
                      <History className="w-3 h-3" /> Live Timeline
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {c.history.map((h, idx) => {
                        const pillStyle =
                          h.type === 'completed'
                            ? 'bg-emerald-100 text-emerald-900 border-emerald-200'
                            : h.type === 'handoff'
                            ? 'bg-rose-50 text-rose-900 border-rose-200'
                            : h.type === 'rerouted'
                            ? 'bg-indigo-50 text-indigo-900 border-indigo-200'
                            : 'bg-slate-100 text-slate-700 border-slate-200';
                        const label =
                          h.type === 'created'
                            ? `Created (${formatTimeOfDay(h.timestamp)})`
                            : h.type === 'assigned'
                            ? `Assigned to ${h.toOwner.split(' (')[0]} (${formatTimeOfDay(h.timestamp)})`
                            : h.type === 'completed'
                            ? `Completed (${formatTimeOfDay(h.timestamp)})`
                            : `Handoff to ${h.toOwner.split(' (')[0]} — ${h.reason} (${formatTimeOfDay(h.timestamp)})`;
                        return (
                          <React.Fragment key={h.id}>
                            <span className={`px-2 py-0.5 rounded-md border font-medium ${pillStyle}`}>
                              {label}
                            </span>
                            {idx < c.history.length - 1 && (
                              <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                            )}
                          </React.Fragment>
                        );
                      })}
                    </div>
                  </div>

                  {/* Actions */}
                  {!isCompleted && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/80">
                      {c.status === 'Pending' && (
                        <button
                          onClick={() => handleStartWork(c.id)}
                          className="px-2.5 py-1 rounded-lg border border-blue-300 bg-blue-50 hover:bg-blue-100 text-blue-900 text-xs font-semibold cursor-pointer"
                        >
                          Start Work
                        </button>
                      )}
                      <button
                        disabled={isDeptHead}
                        onClick={() => handleCannotResolve(c.id)}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        {isDeptHead ? 'At Dept Head (Max Tier)' : 'Cannot Resolve'}
                      </button>
                      <button
                        onClick={() => handleMarkCompleted(c.id)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Mark Completed
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* RIGHT: LIVE ACTIVITY FEED + CITIZEN SMS/EMAIL LOG */}
        <div className="lg:col-span-4 space-y-4">
          {/* Live Activity Feed */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-emerald-600" /> Live Activity Feed
              </h3>
              <span className="text-[10px] font-semibold text-slate-500">{activityFeed.length} events</span>
            </div>
            <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
              {activityFeed.length === 0 ? (
                <p className="text-xs text-slate-500">Waiting for live events…</p>
              ) : (
                activityFeed.map((a) => {
                  const dot =
                    a.kind === 'handoff'
                      ? 'bg-rose-500'
                      : a.kind === 'rerouted'
                      ? 'bg-indigo-500'
                      : a.kind === 'completed'
                      ? 'bg-emerald-500'
                      : a.kind === 'overdue'
                      ? 'bg-rose-600'
                      : 'bg-blue-500';
                  return (
                    <div key={a.id} className="p-2 rounded-lg border border-slate-100 bg-slate-50/80 text-xs flex items-start gap-2">
                      <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${dot}`} />
                      <div className="flex-1 min-w-0">
                        <p className="text-slate-800 leading-snug">{a.text}</p>
                        <span className="text-[10px] text-slate-500">
                          {formatRelativeTime(a.timestamp, nowMs)}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Simulated Citizen SMS / Email Log */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Send className="w-4 h-4 text-blue-600" /> Citizen SMS / Email Log
              </h3>
              <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[9px] font-bold">
                SIMULATED
              </span>
            </div>
            <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
              {citizenComms.length === 0 ? (
                <p className="text-xs text-slate-500">No citizen alerts sent yet.</p>
              ) : (
                citizenComms.map((m) => (
                  <div key={m.id} className="p-2 rounded-lg border border-slate-100 bg-slate-50 text-[11px] space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 font-bold text-slate-900">
                        {m.channel === 'SMS' ? (
                          <MessageSquare className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Mail className="w-3 h-3 text-blue-600" />
                        )}
                        {m.channel} · {m.recipient}
                      </span>
                      <span className="text-[10px] text-slate-500 shrink-0">
                        {formatRelativeTime(m.timestamp, nowMs)}
                      </span>
                    </div>
                    <p className="text-slate-600 leading-snug">{m.message}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Persisted Handoff Ledger (localStorage) */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-slate-600" /> Handoff History (localStorage)
              </h3>
              <span className="text-[10px] text-slate-500 font-mono">{historyLog.length} rows</span>
            </div>
            <div className="max-h-44 overflow-y-auto space-y-1 text-[10px] font-mono">
              {historyLog.slice(0, 12).map((h) => (
                <div key={h.id} className="p-1.5 rounded bg-slate-50 border border-slate-100 text-slate-700">
                  <strong>{h.complaintId}</strong> · {h.fromOwner} → {h.toOwner}
                  <div className="text-slate-500">
                    reason: {h.reason} · {formatTimeOfDay(h.timestamp)}
                  </div>
                </div>
              ))}
            </div>
            <button
              onClick={handleSeedDemo}
              className="w-full py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer inline-flex items-center justify-center gap-1"
            >
              <RotateCcw className="w-3 h-3" /> Reset Demo State
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
