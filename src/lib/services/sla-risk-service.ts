// JanSahayak AI - Agent 05: Predictive Intelligence & Proactive SLA Breach Escalation
// Core Principle:
// "Do not wait for a complaint to become overdue. Identify risks early and alert the responsible department."
// Preserves rule-based SLA classifications (LOW <50%, MEDIUM 50-74.9%, HIGH >=75%, BREACHED >100%)
// while adding explainable historical-data predictive breach warnings, recurring pattern detection,
// bottleneck analytics, and idempotent database-backed monitoring runs.

import { prisma } from '@/lib/prisma';
import { DETERMINISTIC_RULES_MODEL, recordAiSystemAudit } from './ai-audit';
import { AgentToolExecutor } from './agent-tool-executor';
import { EmailService } from './email-service';

const SLA_BENCHMARK_CACHE_TTL_MS = 5 * 60_000;

const globalForSlaBenchmarks = globalThis as unknown as {
  __jansahayakSlaBenchmarks?: {
    byCategory: Map<string, HistoricalCategoryStats>;
    byDeptName: Map<string, HistoricalCategoryStats>;
    expiresAt: number;
  };
};

export type SlaRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'BREACHED';

export interface HistoricalCategoryStats {
  key: string;
  sample_count: number;
  resolved_count: number;
  avg_resolution_hours: number | null;
  p75_resolution_hours: number | null;
  compliance_rate_pct: number | null;
}

export interface SlaRiskAnalysis {
  complaint_db_id: string;
  internal_id?: string;
  complaint_id: string;
  category: string;
  location: string;
  status: string;
  sla_duration_hours: number;
  time_elapsed_hours: number;
  remaining_hours: number;
  percentage_elapsed: number;
  risk_level: SlaRiskLevel; // Existing rule-based SLA classification
  predicted_breach: boolean; // Predictive early warning
  predictive_risk_score: number; // 0..100 explainable composite score
  predicted_breach_probability?: number;
  historical_expected_hours: number | null;
  historical_avg_hours?: number;
  predicted_completion_hours: number | null;
  historical_sample_count: number;
  historical_recurrence_count?: number;
  historical_evidence_status: 'SUFFICIENT_DATA' | 'INSUFFICIENT_DATA';
  prediction_note: string;
  reason: string;
  recommended_intervention: string;
  sla_deadline: Date;
  escalation_alert_created: boolean;
  department_id?: string;
  department_name?: string;
  assigned_officer_name?: string | null;
  officer_active_caseload?: number;
  bottleneck_signals: string[];
}

export interface RecurringPatternItem {
  pattern_type: 'REPEATED_INCIDENT' | 'CHRONIC_INFRASTRUCTURE_PROBLEM';
  category: string;
  locality: string;
  department_name: string;
  distinct_incidents_count: number;
  total_reports_count: number;
  historical_count: number;
  root_incident_codes: string[];
  latest_reported_at: Date;
  explanation: string;
}

const MIN_HISTORICAL_SAMPLES = parseInt(process.env.SLA_MIN_HISTORICAL_SAMPLES || '3', 10);

// Singleton interval handle for background monitoring (safe across Next.js hot reloads)
const globalForMonitor = globalThis as unknown as {
  __slaMonitorIntervalStarted?: boolean;
  __slaMonitorRunning?: boolean;
};

export class SlaRiskService {
  /**
   * Builds explainable category & department resolution statistics from the 800-row
   * MockGrievanceHistory dataset without inventing numbers.
   */
  static async buildHistoricalBenchmarkMap(options?: { bypassCache?: boolean }): Promise<{
    byCategory: Map<string, HistoricalCategoryStats>;
    byDeptName: Map<string, HistoricalCategoryStats>;
  }> {
    const now = Date.now();
    const cached = !options?.bypassCache ? globalForSlaBenchmarks.__jansahayakSlaBenchmarks : undefined;
    if (cached && cached.expiresAt > now) {
      return { byCategory: cached.byCategory, byDeptName: cached.byDeptName };
    }

    const byCategory = new Map<string, HistoricalCategoryStats>();
    const byDeptName = new Map<string, HistoricalCategoryStats>();

    try {
      const records = await prisma.mockGrievanceHistory.findMany({
        select: {
          category: true,
          subcategory: true,
          department_directory: { select: { department_name: true } },
          sla_days: true,
          submission_date: true,
          resolution_date: true,
          status: true,
        },
      });

      const catBuckets = new Map<string, { durations: number[]; withinSla: number; total: number }>();
      const deptBuckets = new Map<string, { durations: number[]; withinSla: number; total: number }>();

      const pushBucket = (
        map: Map<string, { durations: number[]; withinSla: number; total: number }>,
        key: string,
        durationHours: number | null,
        within: boolean
      ) => {
        if (!key) return;
        const k = key.toLowerCase().trim();
        if (!map.has(k)) map.set(k, { durations: [], withinSla: 0, total: 0 });
        const b = map.get(k)!;
        b.total++;
        if (durationHours !== null) {
          b.durations.push(durationHours);
          if (within) b.withinSla++;
        }
      };

      for (const r of records) {
        let durationHours: number | null = null;
        let within = false;
        if (r.status === 'Resolved' && r.submission_date && r.resolution_date) {
          durationHours = Math.max(
            1,
            (r.resolution_date.getTime() - r.submission_date.getTime()) / (1000 * 3600)
          );
          const allowedHours = (r.sla_days || 3) * 24;
          within = durationHours <= allowedHours;
        }

        if (r.category) pushBucket(catBuckets, r.category, durationHours, within);
        if (r.subcategory) pushBucket(catBuckets, r.subcategory, durationHours, within);
        if (r.department_directory?.department_name) {
          pushBucket(deptBuckets, r.department_directory.department_name, durationHours, within);
        }
      }

      const summarize = (
        map: Map<string, { durations: number[]; withinSla: number; total: number }>
      ) => {
        const out = new Map<string, HistoricalCategoryStats>();
        map.forEach((b, k) => {
          const sorted = [...b.durations].sort((a, c) => a - c);
          const resolvedCount = sorted.length;
          if (resolvedCount < MIN_HISTORICAL_SAMPLES) {
            out.set(k, {
              key: k,
              sample_count: b.total,
              resolved_count: resolvedCount,
              avg_resolution_hours: null,
              p75_resolution_hours: null,
              compliance_rate_pct: null,
            });
            return;
          }
          const avg = sorted.reduce((s, v) => s + v, 0) / resolvedCount;
          const p75Idx = Math.min(resolvedCount - 1, Math.floor(resolvedCount * 0.75));
          out.set(k, {
            key: k,
            sample_count: b.total,
            resolved_count: resolvedCount,
            avg_resolution_hours: parseFloat(avg.toFixed(1)),
            p75_resolution_hours: parseFloat(sorted[p75Idx].toFixed(1)),
            compliance_rate_pct: parseFloat(((b.withinSla / resolvedCount) * 100).toFixed(1)),
          });
        });
        return out;
      };

      const result = {
        byCategory: summarize(catBuckets),
        byDeptName: summarize(deptBuckets),
      };
      if (result.byCategory.size > 0) {
        globalForSlaBenchmarks.__jansahayakSlaBenchmarks = {
          ...result,
          expiresAt: Date.now() + SLA_BENCHMARK_CACHE_TTL_MS,
        };
      }
      return result;
    } catch (err) {
      console.warn('Historical benchmark aggregation skipped:', err);
      return { byCategory, byDeptName };
    }
  }

  /**
   * Analyzes SLA progress AND predictive breach risk for a single complaint.
   */
  static analyzeComplaintSla(
    complaint: {
      id: string;
      complaint_id: string;
      category: string;
      subcategory?: string | null;
      location?: string;
      status: string;
      created_at: Date;
      updated_at?: Date;
      sla_deadline: Date;
      assigned_officer_id?: string | null;
      department_id?: string;
      department?: { name: string };
      assigned_officer?: { user: { name: string } } | null;
    },
    options?: {
      historicalStats?: HistoricalCategoryStats | null;
      officerCaseload?: number;
      hasPendingApproval?: boolean;
      nowMs?: number;
    }
  ): SlaRiskAnalysis {
    const isResolved = ['CLOSED', 'RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'CANCELLED_WITH_REASON'].includes(
      complaint.status
    );

    const createdTime = new Date(complaint.created_at).getTime();
    const deadlineTime = new Date(complaint.sla_deadline).getTime();
    const now = options?.nowMs ?? Date.now();

    const invalidSla = Number.isNaN(deadlineTime) || Number.isNaN(createdTime) || deadlineTime <= createdTime;
    const totalDurationMs = invalidSla ? 48 * 3600 * 1000 : Math.max(deadlineTime - createdTime, 3600 * 1000);
    const totalDurationHours = parseFloat((totalDurationMs / (1000 * 3600)).toFixed(1));

    const elapsedMs = Math.max(now - createdTime, 0);
    const elapsedHours = parseFloat((elapsedMs / (1000 * 3600)).toFixed(1));
    const remainingHours = parseFloat(Math.max(0, (deadlineTime - now) / (1000 * 3600)).toFixed(1));

    const percentageElapsed = invalidSla
      ? 0
      : Math.min(999, parseFloat(((elapsedMs / totalDurationMs) * 100).toFixed(1)));

    // 1. Preserve exact Rule-Based SLA Classification
    let riskLevel: SlaRiskLevel = 'LOW';
    let reason = invalidSla
      ? 'SLA deadline configuration missing or invalid; default 48h baseline applied.'
      : 'Complaint progress is well within the chartered SLA timeframe.';
    let escalationAlert = false;

    if (isResolved) {
      riskLevel = 'LOW';
      reason = `Grievance already reached '${complaint.status}'. SLA timer satisfied.`;
    } else if (!invalidSla && now > deadlineTime) {
      riskLevel = 'BREACHED';
      const overdueHours = parseFloat(((now - deadlineTime) / (1000 * 3600)).toFixed(1));
      reason = `SLA deadline has been BREACHED by ${overdueHours} hours. Immediate senior intervention required.`;
      escalationAlert = true;
    } else if (percentageElapsed >= 75) {
      riskLevel = 'HIGH';
      reason = `More than 75% (${percentageElapsed}%) of SLA duration has passed without resolution (Elapsed: ${elapsedHours}h of ${totalDurationHours}h). Status remains '${complaint.status}'.`;
      escalationAlert = true;
    } else if (percentageElapsed >= 50) {
      riskLevel = 'MEDIUM';
      reason = `Over 50% (${percentageElapsed}%) of SLA elapsed. Approaching critical window.`;
    }

    // 2. Predictive Intelligence Layer (Historical + Bottleneck Signals)
    const hist = options?.historicalStats || null;
    const officerCaseload = options?.officerCaseload ?? 0;
    const hasPendingApproval = options?.hasPendingApproval ?? complaint.status === 'APPROVAL_PENDING';
    const bottleneckSignals: string[] = [];

    const hasSufficientHistory = Boolean(
      hist && hist.resolved_count >= MIN_HISTORICAL_SAMPLES && hist.avg_resolution_hours !== null
    );
    const historicalExpectedHours = hasSufficientHistory ? hist!.avg_resolution_hours : null;

    let predictedCompletionHours: number | null = null;
    let predictedBreach = false;
    let predictiveScore = Math.min(100, Math.round(percentageElapsed * 0.7));
    let predictionNote = 'Insufficient historical data — using rule-based SLA classification.';

    if (!isResolved && !invalidSla) {
      if (!complaint.assigned_officer_id && percentageElapsed >= 25 && !['HUMAN_REVIEW_REQUIRED'].includes(complaint.status)) {
        bottleneckSignals.push('Unassigned beyond 25% of SLA window');
        predictiveScore += 12;
      }
      if (complaint.status === 'INSPECTION_PENDING' && percentageElapsed >= 45) {
        bottleneckSignals.push('Field inspection pending past 45% SLA');
        predictiveScore += 10;
      }
      if (hasPendingApproval && percentageElapsed >= 40) {
        bottleneckSignals.push('Pending executive sanction / approval');
        predictiveScore += 12;
      }
      if (complaint.status === 'WAITING_FOR_EXTERNAL_AGENCY') {
        bottleneckSignals.push('External agency coordination delay');
        predictiveScore += 10;
      }
      if (complaint.status === 'WAITING_FOR_CITIZEN_INFORMATION') {
        bottleneckSignals.push('Waiting for citizen clarification');
        predictiveScore += 6;
      }
      if (officerCaseload >= 5) {
        bottleneckSignals.push(`High assigned officer caseload (${officerCaseload} active cases)`);
        predictiveScore += 10;
      }

      if (hasSufficientHistory && historicalExpectedHours !== null) {
        // Factor in officer load conservatively (+10% per active case above 3)
        const loadMultiplier = officerCaseload > 3 ? 1 + Math.min(0.4, (officerCaseload - 3) * 0.1) : 1;
        const estimatedTotalNeeded = parseFloat((historicalExpectedHours * loadMultiplier).toFixed(1));
        const estimatedRemainingNeeded = Math.max(0.5, estimatedTotalNeeded - elapsedHours * 0.5);
        predictedCompletionHours = parseFloat((elapsedHours + estimatedRemainingNeeded).toFixed(1));

        // Early predictive warning if expected completion exceeds SLA deadline
        if (predictedCompletionHours > totalDurationHours && remainingHours < estimatedRemainingNeeded) {
          predictedBreach = true;
          predictiveScore = Math.max(predictiveScore, 78);
          predictionNote = `Early Breach Warning: Historical resolution averages ${historicalExpectedHours}h (${hist!.resolved_count} resolved cases); projected completion (${predictedCompletionHours}h) exceeds ${totalDurationHours}h SLA (${remainingHours}h remaining).`;
        } else {
          predictionNote = `Historical average resolution is ${historicalExpectedHours}h across ${hist!.resolved_count} cases; currently projected within SLA.`;
        }
      } else if (bottleneckSignals.length >= 2 && percentageElapsed >= 40) {
        predictedBreach = true;
        predictiveScore = Math.max(predictiveScore, 76);
        predictionNote = `Insufficient historical data, but ${bottleneckSignals.length} operational bottlenecks indicate elevated breach risk.`;
      }

      if (riskLevel === 'HIGH' || riskLevel === 'BREACHED') {
        predictedBreach = true;
        predictiveScore = Math.max(predictiveScore, riskLevel === 'BREACHED' ? 98 : 85);
        escalationAlert = true;
      }
    } else if (isResolved) {
      predictiveScore = 0;
      predictionNote = 'Case resolved/closed; no future SLA breach risk.';
    }

    predictiveScore = Math.max(0, Math.min(100, predictiveScore));

    // Recommended intervention tailored to complaint state & bottlenecks
    let recommendedIntervention = 'Continue routine SLA monitoring.';
    if (isResolved) {
      recommendedIntervention = 'No action required.';
    } else if (complaint.status === 'APPROVAL_PENDING') {
      recommendedIntervention = 'Review pending executive sanction (>₹25k / contractor gate).';
    } else if (complaint.status === 'WAITING_FOR_CITIZEN_INFORMATION') {
      recommendedIntervention = 'Request missing citizen information via SMS/WhatsApp reminder.';
    } else if (complaint.status === 'WAITING_FOR_EXTERNAL_AGENCY') {
      recommendedIntervention = 'Identify external agency dependencies and escalate liaison.';
    } else if (!complaint.assigned_officer_id) {
      recommendedIntervention = 'Assign eligible department field officer immediately.';
    } else if (officerCaseload >= 5) {
      recommendedIntervention = 'Reassign work if authorized to balance officer caseload.';
    } else if (['ASSIGNED', 'INSPECTION_PENDING'].includes(complaint.status)) {
      recommendedIntervention = 'Prioritize field inspection and submit ground verification checklist.';
    } else if (riskLevel === 'BREACHED' || predictedBreach) {
      recommendedIntervention = 'Expedite work order execution and alert Department Supervisor.';
    }

    return {
      complaint_db_id: complaint.id,
      internal_id: complaint.id,
      complaint_id: complaint.complaint_id,
      category: complaint.category,
      location: complaint.location || 'Municipal Area',
      status: complaint.status,
      sla_duration_hours: totalDurationHours,
      time_elapsed_hours: elapsedHours,
      remaining_hours: remainingHours,
      percentage_elapsed: percentageElapsed,
      risk_level: riskLevel,
      predicted_breach: predictedBreach,
      predictive_risk_score: predictiveScore,
      predicted_breach_probability: predictiveScore,
      historical_expected_hours: historicalExpectedHours,
      historical_avg_hours: historicalExpectedHours ?? Math.round(totalDurationHours * 0.85),
      predicted_completion_hours: predictedCompletionHours,
      historical_sample_count: hist?.resolved_count ?? 0,
      historical_recurrence_count: hist?.sample_count ?? 0,
      historical_evidence_status: hasSufficientHistory ? 'SUFFICIENT_DATA' : 'INSUFFICIENT_DATA',
      prediction_note: predictionNote,
      reason,
      recommended_intervention: recommendedIntervention,
      sla_deadline: complaint.sla_deadline,
      escalation_alert_created: escalationAlert,
      department_id: complaint.department_id,
      department_name: complaint.department?.name,
      assigned_officer_name: complaint.assigned_officer?.user?.name || null,
      officer_active_caseload: officerCaseload,
      bottleneck_signals: bottleneckSignals,
    };
  }

  /**
   * Detects recurring grievance patterns while distinguishing duplicate reports of a single
   * RootIncident from genuinely repeated or chronic infrastructure problems.
   */
  static async detectRecurringPatterns(departmentId?: string): Promise<RecurringPatternItem[]> {
    const where: any = {};
    if (departmentId && departmentId !== 'ALL') {
      where.department_id = departmentId;
    }

    const complaints = await prisma.complaint.findMany({
      where,
      include: {
        department: { select: { name: true } },
        root_incident: { select: { id: true, incident_code: true } },
      },
      orderBy: { created_at: 'desc' },
      take: 200,
    });

    const groups = new Map<
      string,
      {
        category: string;
        locality: string;
        departmentName: string;
        incidentKeys: Set<string>;
        rootCodes: Set<string>;
        totalReports: number;
        latest: Date;
      }
    >();

    for (const c of complaints) {
      const locality = (c.location || 'Unknown').split(',')[0].trim();
      const key = `${c.category.toLowerCase()}::${locality.toLowerCase()}`;
      if (!groups.has(key)) {
        groups.set(key, {
          category: c.category,
          locality,
          departmentName: c.department?.name || 'Municipal Dept',
          incidentKeys: new Set(),
          rootCodes: new Set(),
          totalReports: 0,
          latest: c.created_at,
        });
      }
      const g = groups.get(key)!;
      g.totalReports++;
      // Deduplicate reports belonging to the same RootIncident so one cluster counts as 1 incident
      g.incidentKeys.add(c.root_incident_id ? `ROOT:${c.root_incident_id}` : `SINGLE:${c.id}`);
      if (c.root_incident?.incident_code) g.rootCodes.add(c.root_incident.incident_code);
      if (c.created_at > g.latest) g.latest = c.created_at;
    }

    // Check historical recurrence in MockGrievanceHistory
    const histCounts = new Map<string, number>();
    try {
      const histRows = await prisma.mockGrievanceHistory.findMany({
        select: { category: true, broad_location_locality: true },
        take: 800,
      });
      for (const h of histRows) {
        if (!h.broad_location_locality) continue;
        const hk = `${(h.category || '').toLowerCase()}::${h.broad_location_locality.toLowerCase()}`;
        histCounts.set(hk, (histCounts.get(hk) || 0) + 1);
      }
    } catch {
      // ignore if empty
    }

    const patterns: RecurringPatternItem[] = [];
    groups.forEach((g) => {
      const distinctCount = g.incidentKeys.size;
      const histCount = histCounts.get(`${g.category.toLowerCase()}::${g.locality.toLowerCase()}`) || 0;
      if (distinctCount >= 2 || (distinctCount >= 1 && histCount >= 3)) {
        const isChronic = distinctCount >= 3 || histCount >= 4;
        patterns.push({
          pattern_type: isChronic ? 'CHRONIC_INFRASTRUCTURE_PROBLEM' : 'REPEATED_INCIDENT',
          category: g.category,
          locality: g.locality,
          department_name: g.departmentName,
          distinct_incidents_count: distinctCount,
          total_reports_count: g.totalReports,
          historical_count: histCount,
          root_incident_codes: Array.from(g.rootCodes),
          latest_reported_at: g.latest,
          explanation: isChronic
            ? `Chronic problem in ${g.locality}: ${distinctCount} distinct incidents (${g.totalReports} reports, ${histCount} historical precedents).`
            : `Repeated incident in ${g.locality}: ${distinctCount} distinct incidents (${g.totalReports} reports). Duplicate clusters counted once.`,
        });
      }
    });

    patterns.sort((a, b) => b.distinct_incidents_count - a.distinct_incidents_count);
    return patterns.slice(0, 20);
  }

  /**
   * Scans active complaints, computes SLA progress + predictive breach risks,
   * officer caseloads, and bottleneck metrics.
   */
  static async getDepartmentSlaRisks(departmentId?: string) {
    const where: any = {
      status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON'] },
    };
    if (departmentId && departmentId !== 'ALL') {
      where.department_id = departmentId;
    }

    const [complaints, benchmarks, pendingApprovals, officerCounts] = await Promise.all([
      prisma.complaint.findMany({
        where,
        include: {
          department: { select: { name: true } },
          assigned_officer: {
            include: { user: { select: { name: true } } },
          },
        },
        orderBy: { created_at: 'asc' },
        take: 150,
      }),
      this.buildHistoricalBenchmarkMap(),
      prisma.approval.groupBy({
        by: ['complaint_id'],
        where: { status: 'PENDING' },
        _count: { _all: true },
      }),
      prisma.complaint.groupBy({
        by: ['assigned_officer_id'],
        where: {
          assigned_officer_id: { not: null },
          status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON'] },
        },
        _count: { _all: true },
      }),
    ]);

    const pendingApprovalSet = new Set(pendingApprovals.map((a) => a.complaint_id));
    const caseloadMap = new Map<string, number>();
    for (const oc of officerCounts) {
      if (oc.assigned_officer_id) {
        caseloadMap.set(oc.assigned_officer_id, oc._count._all);
      }
    }

    const evaluated = complaints.map((c) => {
      const catKey = (c.subcategory || c.category || '').toLowerCase().trim();
      const deptKey = (c.department?.name || '').toLowerCase().trim();
      const hist =
        benchmarks.byCategory.get(catKey) ||
        benchmarks.byCategory.get((c.category || '').toLowerCase().trim()) ||
        benchmarks.byDeptName.get(deptKey) ||
        null;

      return this.analyzeComplaintSla(c, {
        historicalStats: hist,
        officerCaseload: c.assigned_officer_id ? caseloadMap.get(c.assigned_officer_id) || 0 : 0,
        hasPendingApproval: pendingApprovalSet.has(c.id),
      });
    });

    const breached = evaluated.filter((e) => e.risk_level === 'BREACHED');
    const high = evaluated.filter((e) => e.risk_level === 'HIGH');
    const medium = evaluated.filter((e) => e.risk_level === 'MEDIUM');
    const low = evaluated.filter((e) => e.risk_level === 'LOW');
    const predictedBreaches = evaluated.filter((e) => e.predicted_breach);

    return {
      total_active_monitored: evaluated.length,
      counts: {
        breached: breached.length,
        high: high.length,
        medium: medium.length,
        low: low.length,
        predicted_breach: predictedBreaches.length,
      },
      urgent_risks: evaluated.filter(
        (e) => e.risk_level === 'BREACHED' || e.risk_level === 'HIGH' || e.predicted_breach
      ),
      all_evaluations: evaluated,
    };
  }

  /**
   * Executes a persistent proactive monitoring cycle:
   * - Evaluates active complaints
   * - Creates deduplicated SlaRiskAlert records (idempotent via unique alert_key)
   * - Notifies department supervisor (once per alert)
   * - Writes ComplaintEvent, AuditLog, and MonitoringRun history
   */
  static async runMonitoringCycle(
    triggerType: 'SCHEDULED' | 'MANUAL' | 'POST_REGISTRATION' = 'MANUAL',
    departmentId?: string
  ) {
    const startMs = Date.now();
    const run = await prisma.monitoringRun.create({
      data: {
        trigger_type: triggerType,
        status: 'RUNNING',
      },
    });

    try {
      const [riskData, patterns] = await Promise.all([
        this.getDepartmentSlaRisks(departmentId),
        this.detectRecurringPatterns(departmentId),
      ]);

      let alertsCreated = 0;

      const alertCandidates = riskData.all_evaluations
        .filter((item) => item.predicted_breach || item.risk_level === 'HIGH' || item.risk_level === 'BREACHED')
        .map((item) => {
          const effectiveLevel =
            item.risk_level === 'BREACHED'
              ? 'BREACHED'
              : item.risk_level === 'HIGH'
              ? 'HIGH'
              : 'PREDICTED_BREACH';
          return {
            item,
            effectiveLevel,
            alertKey: `${item.complaint_db_id}:${effectiveLevel}`,
          };
        });

      const [existingAlerts, supervisorPool] =
        alertCandidates.length > 0
          ? await Promise.all([
              prisma.slaRiskAlert.findMany({
                where: { alert_key: { in: alertCandidates.map((c) => c.alertKey) } },
                select: { alert_key: true },
              }),
              prisma.user.findMany({
                where: { role: { in: ['DEPARTMENT_SUPERVISOR', 'SENIOR_OFFICER'] } },
                select: { id: true, role: true, department_id: true },
              }),
            ])
          : [[], []];

      const existingAlertKeys = new Set(existingAlerts.map((a) => a.alert_key));
      const anySupervisor = supervisorPool.find((u) => u.role === 'DEPARTMENT_SUPERVISOR') || null;
      const fallbackSenior = supervisorPool.find((u) => u.role === 'SENIOR_OFFICER') || null;

      for (const { item, effectiveLevel, alertKey } of alertCandidates) {
        if (existingAlertKeys.has(alertKey)) {
          continue; // Prevent duplicate alerts for the same risk event
        }
        existingAlertKeys.add(alertKey);

        const deptSupervisor =
          (item.department_id
            ? supervisorPool.find((u) => u.role === 'DEPARTMENT_SUPERVISOR' && u.department_id === item.department_id)
            : null) ||
          anySupervisor ||
          fallbackSenior;

        await prisma.$transaction(async (tx) => {
          await tx.slaRiskAlert.create({
            data: {
              complaint_id: item.complaint_db_id,
              complaint_token: item.complaint_id,
              department_id: item.department_id || 'UNKNOWN',
              risk_level: effectiveLevel,
              risk_score: item.predictive_risk_score,
              progress_pct: item.percentage_elapsed,
              predicted_breach: item.predicted_breach,
              reason: item.predicted_breach && item.risk_level !== 'HIGH' && item.risk_level !== 'BREACHED'
                ? item.prediction_note
                : item.reason,
              recommended_action: item.recommended_intervention,
              alert_key: alertKey,
              status: 'OPEN',
            },
          });

          await tx.complaintEvent.create({
            data: {
              complaint_id: item.complaint_db_id,
              event_type: 'SLA_PREDICTIVE_ALERT',
              actor_role: 'AGENT_05_PREDICTIVE_MONITOR',
              payload_json: JSON.stringify({
                risk_level: effectiveLevel,
                predictive_risk_score: item.predictive_risk_score,
                percentage_elapsed: item.percentage_elapsed,
                recommended_intervention: item.recommended_intervention,
              }),
              description: `[Agent 05] Proactive ${effectiveLevel} alert (${item.predictive_risk_score}/100): ${item.recommended_intervention}`,
            },
          });

          if (deptSupervisor) {
            await tx.notification.create({
              data: {
                user_id: deptSupervisor.id,
                complaint_id: item.complaint_db_id,
                channel: 'IN_APP',
                title: `[SLA Risk: ${effectiveLevel}] #${item.complaint_id}`,
                message: `${item.prediction_note} Recommended: ${item.recommended_intervention}`,
                is_read: false,
                delivery_status: 'DELIVERED',
              },
            });
          }

          await recordAiSystemAudit({
            action: 'SLA_PROACTIVE_ALERT',
            agent: 'SLA_AGENT',
            model: DETERMINISTIC_RULES_MODEL,
            deterministic: true,
            confidence: Number((item.predictive_risk_score / 100).toFixed(2)),
            complaintId: item.complaint_db_id,
            complaintToken: item.complaint_id,
            reasoning: `Proactive SLA ${effectiveLevel} alert triggered (${item.predictive_risk_score}/100, ${item.percentage_elapsed}% elapsed). Recommended: ${item.recommended_intervention}`,
            metadata: {
              effectiveLevel,
              score: item.predictive_risk_score,
              progress_pct: item.percentage_elapsed,
              predicted_breach: item.predicted_breach,
            },
            tx,
          });
        });

        alertsCreated++;

        await AgentToolExecutor.toolDispatchWebhook({
          complaintId: item.complaint_db_id,
          eventType: 'SLA_ESCALATION',
          webhookTarget: 'mock',
          idempotencyKey: `WH:${item.complaint_db_id}:SLA_ESCALATION:${alertKey}:mock`,
          customPayload: {
            risk_level: effectiveLevel,
            predictive_risk_score: item.predictive_risk_score,
            percentage_elapsed: item.percentage_elapsed,
            alert_key: alertKey,
          },
        }).catch((e) => console.warn('[SLA monitoring] escalation webhook notice:', e));

        if (triggerType !== 'POST_REGISTRATION') {
          await EmailService.notifyCitizenStatusChange({
            complaintId: item.complaint_db_id,
            fromStatus: item.status,
            toStatus: 'ESCALATED',
            isSlaEscalation: true,
            escalationEventId: `SLA_${effectiveLevel}`,
          }).catch(() => {});
        }
      }

      const completedRun = await prisma.monitoringRun.update({
        where: { id: run.id },
        data: {
          status: 'COMPLETED',
          scanned_count: riskData.total_active_monitored,
          high_risk_count: riskData.counts.high,
          predicted_breach_count: riskData.counts.predicted_breach,
          breached_count: riskData.counts.breached,
          alerts_created: alertsCreated,
          recurring_patterns_found: patterns.length,
          duration_ms: Date.now() - startMs,
          completed_at: new Date(),
        },
      });

      return {
        run: completedRun,
        risk_summary: riskData.counts,
        alerts_created: alertsCreated,
        recurring_patterns: patterns,
      };
    } catch (err: any) {
      await prisma.monitoringRun.update({
        where: { id: run.id },
        data: {
          status: 'FAILED',
          duration_ms: Date.now() - startMs,
          error_message: err?.message || 'Monitoring run failed',
          completed_at: new Date(),
        },
      });
      throw err;
    }
  }

  /**
   * Starts a safe in-process periodic scheduler for long-running Node servers.
   * Guarded by a singleton flag so restarts/hot-reloads never spawn duplicate timers.
   */
  static ensurePeriodicMonitoringStarted() {
    if (globalForMonitor.__slaMonitorIntervalStarted) return;
    if (process.env.DISABLE_SLA_SCHEDULER === 'true') return;
    globalForMonitor.__slaMonitorIntervalStarted = true;

    const intervalMs = Math.max(
      60_000,
      parseInt(process.env.SLA_MONITOR_INTERVAL_MS || '300000', 10)
    );

    const timer = setInterval(async () => {
      if (globalForMonitor.__slaMonitorRunning) return;
      globalForMonitor.__slaMonitorRunning = true;
      try {
        await this.runMonitoringCycle('SCHEDULED');
      } catch (e) {
        console.warn('Scheduled SLA monitoring cycle error:', e);
      } finally {
        globalForMonitor.__slaMonitorRunning = false;
      }
    }, intervalMs);

    if (typeof (timer as any).unref === 'function') {
      (timer as any).unref();
    }
  }

  /**
   * Real database bottleneck & SLA performance dashboard payload.
   */
  static async getDepartmentBottlenecks(departmentId?: string) {
    const [risks, historical, patterns, officers, pendingInspections, pendingApprovals, openAlerts, recentRuns] =
      await Promise.all([
        this.getDepartmentSlaRisks(departmentId),
        this.getHistoricalSlaAnalysis(),
        this.detectRecurringPatterns(departmentId),
        prisma.officer.findMany({
          where: departmentId && departmentId !== 'ALL' ? { department_id: departmentId } : undefined,
          include: {
            user: { select: { name: true } },
            department: { select: { name: true, code: true } },
            _count: {
              select: {
                complaints: { where: { status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON'] } } },
              },
            },
          },
        }),
        prisma.complaint.count({
          where: {
            status: 'INSPECTION_PENDING',
            ...(departmentId && departmentId !== 'ALL' ? { department_id: departmentId } : {}),
          },
        }),
        prisma.complaint.count({
          where: {
            status: 'APPROVAL_PENDING',
            ...(departmentId && departmentId !== 'ALL' ? { department_id: departmentId } : {}),
          },
        }),
        prisma.slaRiskAlert.findMany({
          where: {
            status: 'OPEN',
            ...(departmentId && departmentId !== 'ALL' ? { department_id: departmentId } : {}),
          },
          orderBy: { created_at: 'desc' },
          take: 25,
        }),
        prisma.monitoringRun.findMany({
          orderBy: { started_at: 'desc' },
          take: 10,
        }),
      ]);

    return {
      ...risks,
      pending_inspections: pendingInspections,
      pending_approvals: pendingApprovals,
      officer_workload: officers.map((o) => ({
        officer_id: o.id,
        name: o.user.name,
        designation: o.designation,
        department: o.department.name,
        department_code: o.department.code,
        is_available: o.is_available,
        active_caseload: o._count.complaints,
      })),
      recurring_patterns: patterns,
      historical_sla: historical,
      open_alerts: openAlerts,
      recent_monitoring_runs: recentRuns,
    };
  }

  /**
   * Analyzes SLA performance across the 800-record historical grievance dataset (mock_grievance_history).
   */
  static async getHistoricalSlaAnalysis() {
    try {
      const records = await prisma.mockGrievanceHistory.findMany({
        select: {
          grievance_id: true,
          department_id: true,
          category: true,
          sla_days: true,
          submission_date: true,
          resolution_date: true,
          status: true,
          ai_auto_closed: true,
          resolution_actor: true,
          data_origin: true,
        },
      });

      if (!records || records.length === 0) {
        return {
          total_records: 0,
          compliance_rate_pct: 0,
          avg_resolution_days: 0,
          resolved_count: 0,
          in_progress_count: 0,
          department_benchmarks: [],
          data_origin: 'SYNTHETIC_DEMO',
        };
      }

      let resolvedWithinSla = 0;
      let resolvedCount = 0;
      let inProgressCount = 0;
      let totalResolutionDays = 0;
      const deptBreakdown: Record<string, { total: number; resolved: number; totalDays: number }> = {};

      for (const r of records) {
        const deptId = r.department_id || 'UNKNOWN';
        if (!deptBreakdown[deptId]) {
          deptBreakdown[deptId] = { total: 0, resolved: 0, totalDays: 0 };
        }
        deptBreakdown[deptId].total++;

        if (r.status === 'Resolved' && r.submission_date && r.resolution_date) {
          resolvedCount++;
          deptBreakdown[deptId].resolved++;
          const durationDays = Math.max(
            0.1,
            (r.resolution_date.getTime() - r.submission_date.getTime()) / (1000 * 3600 * 24)
          );
          totalResolutionDays += durationDays;
          deptBreakdown[deptId].totalDays += durationDays;

          const allowedSlaDays = r.sla_days || 3;
          if (durationDays <= allowedSlaDays) {
            resolvedWithinSla++;
          }
        } else {
          inProgressCount++;
        }
      }

      const complianceRate = resolvedCount > 0 ? parseFloat(((resolvedWithinSla / resolvedCount) * 100).toFixed(1)) : 0;
      const avgResolutionDays = resolvedCount > 0 ? parseFloat((totalResolutionDays / resolvedCount).toFixed(1)) : 0;

      return {
        total_records: records.length,
        resolved_count: resolvedCount,
        in_progress_count: inProgressCount,
        compliance_rate_pct: complianceRate,
        avg_resolution_days: avgResolutionDays,
        department_benchmarks: Object.entries(deptBreakdown).map(([deptId, stats]) => ({
          department_id: deptId,
          total_cases: stats.total,
          resolved_cases: stats.resolved,
          avg_days: stats.resolved > 0 ? parseFloat((stats.totalDays / stats.resolved).toFixed(1)) : 0,
        })),
        data_origin: 'SYNTHETIC_DEMO',
      };
    } catch (err) {
      console.warn('Failed to compute historical SLA analysis:', err);
      return {
        total_records: 0,
        compliance_rate_pct: 0,
        avg_resolution_days: 0,
        resolved_count: 0,
        in_progress_count: 0,
        department_benchmarks: [],
        error: String(err),
        data_origin: 'SYNTHETIC_DEMO',
      };
    }
  }

  /**
   * Executes monitoring cycle and dispatches pre-emptive supervisor escalation notifications.
   */
  static async triggerPreemptiveEscalations(departmentId?: string) {
    const [cycle, risks, supervisor] = await Promise.all([
      this.runMonitoringCycle('MANUAL', departmentId),
      this.getDepartmentSlaRisks(departmentId),
      prisma.user.findFirst({
        where: { role: { in: ['DEPARTMENT_SUPERVISOR', 'SENIOR_OFFICER', 'ADMIN'] } },
      }),
    ]);

    const alertedCases = risks.urgent_risks.slice(0, 10).map((item) => ({
      complaint_id: item.complaint_id,
      risk_level: item.risk_level,
      probability: item.predictive_risk_score,
      reason: item.reason,
    }));

    return {
      alerts_dispatched: alertedCases.length,
      monitoring_run_id: cycle.run.id,
      supervisor_notified: supervisor?.email || 'supervisor-demo@municipal.gov',
      alerted_cases: alertedCases,
    };
  }
}
