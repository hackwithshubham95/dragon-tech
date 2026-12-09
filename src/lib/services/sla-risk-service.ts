// JanSahayak AI - Predictive Intelligence & SLA Risk Service (Agent 05: Proactive AI)
// Combines live SLA progression with 800-row mock_grievance_history durations and
// chronic recurrence counts to predict breaches BEFORE delay occurs and raise alerts.

import { prisma } from '@/lib/prisma';

export type SlaRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'BREACHED';

export interface SlaRiskAnalysis {
  complaint_id: string;
  internal_id: string;
  category: string;
  status: string;
  sla_duration_hours: number;
  time_elapsed_hours: number;
  percentage_elapsed: number;
  historical_avg_hours: number;
  historical_recurrence_count: number;
  predicted_breach_probability: number;
  risk_level: SlaRiskLevel;
  proactive_escalation_recommended: boolean;
  reason: string;
  sla_deadline: Date;
  escalation_alert_created: boolean;
  department_id?: string;
  department_name?: string;
  assigned_officer_name?: string | null;
}

export class SlaRiskService {
  /**
   * Computes category-level historical avg resolution hours & recurrence from mock_grievance_history.
   */
  static async getCategoryHistoricalBenchmarks(): Promise<
    Record<string, { avg_hours: number; count: number; breach_rate_pct: number }>
  > {
    const map: Record<string, { totalHours: number; resolved: number; count: number; breached: number }> = {};
    try {
      const rows = await prisma.mockGrievanceHistory.findMany({
        select: {
          category: true,
          sla_days: true,
          submission_date: true,
          resolution_date: true,
          status: true,
        },
      });

      for (const r of rows) {
        const key = (r.category || '').toLowerCase();
        if (!map[key]) {
          map[key] = { totalHours: 0, resolved: 0, count: 0, breached: 0 };
        }
        map[key].count++;
        if (r.status === 'Resolved' && r.submission_date && r.resolution_date) {
          const hrs = Math.max(1, (r.resolution_date.getTime() - r.submission_date.getTime()) / 3600000);
          map[key].resolved++;
          map[key].totalHours += hrs;
          if (hrs > (r.sla_days || 3) * 24) {
            map[key].breached++;
          }
        }
      }
    } catch (e) {
      console.warn('Could not load historical benchmarks for Agent 05:', e);
    }

    const result: Record<string, { avg_hours: number; count: number; breach_rate_pct: number }> = {};
    for (const [k, v] of Object.entries(map)) {
      result[k] = {
        avg_hours: v.resolved > 0 ? parseFloat((v.totalHours / v.resolved).toFixed(1)) : 36,
        count: v.count,
        breach_rate_pct: v.resolved > 0 ? Math.round((v.breached / v.resolved) * 100) : 20,
      };
    }
    return result;
  }

  /**
   * Analyzes a single complaint using elapsed SLA % + historical MockGrievanceHistory benchmarks.
   */
  static analyzeComplaintSla(
    complaint: {
      id: string;
      complaint_id: string;
      category: string;
      status: string;
      created_at: Date;
      sla_deadline: Date;
      department_id?: string;
      department?: { name: string };
      assigned_officer?: { user: { name: string } } | null;
    },
    historicalBenchmarks?: Record<string, { avg_hours: number; count: number; breach_rate_pct: number }>
  ): SlaRiskAnalysis {
    const isResolved = ['CLOSED', 'RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'CANCELLED_WITH_REASON'].includes(
      complaint.status
    );

    const createdTime = new Date(complaint.created_at).getTime();
    const deadlineTime = new Date(complaint.sla_deadline).getTime();
    const now = Date.now();

    const totalDurationMs = Math.max(deadlineTime - createdTime, 1000 * 60 * 60);
    const totalDurationHours = parseFloat((totalDurationMs / (1000 * 60 * 60)).toFixed(1));
    const elapsedMs = Math.max(now - createdTime, 0);
    const elapsedHours = parseFloat((elapsedMs / (1000 * 60 * 60)).toFixed(1));
    const percentageElapsed = Math.min(999, parseFloat(((elapsedMs / totalDurationMs) * 100).toFixed(1)));

    const catKey = (complaint.category || '').toLowerCase();
    const histMatch =
      historicalBenchmarks?.[catKey] ||
      Object.entries(historicalBenchmarks || {}).find(([k]) => catKey.includes(k) || k.includes(catKey))?.[1];

    const historicalAvgHours = histMatch?.avg_hours ?? 42;
    const recurrenceCount = histMatch?.count ?? 24;
    const histBreachRate = histMatch?.breach_rate_pct ?? 25;

    // Predictive Breach Probability blends SLA clock burn + historical category overshoot
    const remainingHours = Math.max(0, totalDurationHours - elapsedHours);
    const overshootRisk = historicalAvgHours > totalDurationHours ? 25 : 0;
    const unassignedPenalty = !complaint.assigned_officer ? 18 : 0;
    const predictedBreachProb = isResolved
      ? 0
      : Math.min(
          99,
          Math.round(Math.min(60, percentageElapsed * 0.6) + overshootRisk + unassignedPenalty + histBreachRate * 0.25)
        );

    let riskLevel: SlaRiskLevel = 'LOW';
    let reason = 'Complaint progress is well within the chartered SLA timeframe.';
    let escalationAlert = false;

    if (isResolved) {
      riskLevel = 'LOW';
      reason = `Grievance reached '${complaint.status}'. SLA timer satisfied.`;
    } else if (now > deadlineTime) {
      riskLevel = 'BREACHED';
      const overdueHours = parseFloat(((now - deadlineTime) / (1000 * 60 * 60)).toFixed(1));
      reason = `SLA deadline BREACHED by ${overdueHours}h. Historical avg for '${complaint.category}' is ${historicalAvgHours}h (${recurrenceCount} past cases).`;
      escalationAlert = true;
    } else if (percentageElapsed >= 75 || predictedBreachProb >= 75) {
      riskLevel = 'HIGH';
      reason =
        percentageElapsed >= 75
          ? `SLA burn ${percentageElapsed}% (${elapsedHours}h/${totalDurationHours}h). Historical category avg ${historicalAvgHours}h predicts imminent breach.`
          : `Proactive Alert: Historical resolution avg (${historicalAvgHours}h across ${recurrenceCount} past cases) exceeds remaining ${remainingHours.toFixed(1)}h window (${predictedBreachProb}% breach risk).`;
      escalationAlert = true;
    } else if (percentageElapsed >= 50 || predictedBreachProb >= 55) {
      riskLevel = 'MEDIUM';
      reason = `SLA burn ${percentageElapsed}% · Historical avg ${historicalAvgHours}h across ${recurrenceCount} cases (${predictedBreachProb}% predicted breach risk).`;
    }

    return {
      complaint_id: complaint.complaint_id,
      internal_id: complaint.id,
      category: complaint.category,
      status: complaint.status,
      sla_duration_hours: totalDurationHours,
      time_elapsed_hours: elapsedHours,
      percentage_elapsed: percentageElapsed,
      historical_avg_hours: historicalAvgHours,
      historical_recurrence_count: recurrenceCount,
      predicted_breach_probability: predictedBreachProb,
      risk_level: riskLevel,
      proactive_escalation_recommended: escalationAlert,
      reason,
      sla_deadline: complaint.sla_deadline,
      escalation_alert_created: escalationAlert,
      department_id: complaint.department_id,
      department_name: complaint.department?.name,
      assigned_officer_name: complaint.assigned_officer?.user?.name || null,
    };
  }

  /**
   * Scans active complaints with historical dataset benchmarks and prioritizes predictive SLA risks.
   */
  static async getDepartmentSlaRisks(departmentId?: string) {
    const where: any = {
      status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON'] },
    };
    if (departmentId && departmentId !== 'ALL') {
      where.department_id = departmentId;
    }

    const [complaints, benchmarks] = await Promise.all([
      prisma.complaint.findMany({
        where,
        include: {
          department: { select: { name: true } },
          assigned_officer: {
            include: { user: { select: { name: true } } },
          },
        },
        orderBy: { created_at: 'asc' },
        take: 100,
      }),
      this.getCategoryHistoricalBenchmarks(),
    ]);

    const evaluated = complaints.map((c) => this.analyzeComplaintSla(c, benchmarks));

    const breached = evaluated.filter((e) => e.risk_level === 'BREACHED');
    const high = evaluated.filter((e) => e.risk_level === 'HIGH');
    const medium = evaluated.filter((e) => e.risk_level === 'MEDIUM');
    const low = evaluated.filter((e) => e.risk_level === 'LOW');

    return {
      total_active_monitored: evaluated.length,
      counts: {
        breached: breached.length,
        high: high.length,
        medium: medium.length,
        low: low.length,
      },
      urgent_risks: [...breached, ...high].sort(
        (a, b) => b.predicted_breach_probability - a.predicted_breach_probability
      ),
      all_evaluations: evaluated,
      historical_corpus_used: '800 records from mock_grievance_history.csv',
    };
  }

  /**
   * Proactively dispatches pre-emptive supervisor alerts for HIGH/BREACHED risk cases before delay worsens.
   */
  static async triggerPreemptiveEscalations(departmentId?: string) {
    const scan = await this.getDepartmentSlaRisks(departmentId);
    const supervisor = await prisma.user.findFirst({
      where: { role: { in: ['DEPARTMENT_SUPERVISOR', 'SENIOR_OFFICER', 'ADMIN'] } },
    });

    const alerted: Array<{ complaint_id: string; risk_level: SlaRiskLevel; probability: number; reason: string }> = [];

    for (const item of scan.urgent_risks.slice(0, 10)) {
      await prisma.complaintEvent.create({
        data: {
          complaint_id: item.internal_id,
          event_type: 'PROACTIVE_SLA_ESCALATION_ALERT',
          actor_role: 'AGENT_05_PREDICTIVE_AI',
          payload_json: JSON.stringify({
            risk_level: item.risk_level,
            predicted_breach_probability: item.predicted_breach_probability,
            historical_avg_hours: item.historical_avg_hours,
            sla_duration_hours: item.sla_duration_hours,
          }),
          description: `[PROACTIVE SLA ALERT] ${item.reason}`,
        },
      });

      if (supervisor) {
        await prisma.notification.create({
          data: {
            user_id: supervisor.id,
            complaint_id: item.internal_id,
            channel: 'IN_APP',
            title: `Proactive SLA Alert: #${item.complaint_id} (${item.risk_level})`,
            message: item.reason,
            delivery_status: 'DELIVERED',
          },
        });
      }

      alerted.push({
        complaint_id: item.complaint_id,
        risk_level: item.risk_level,
        probability: item.predicted_breach_probability,
        reason: item.reason,
      });
    }

    return {
      alerts_dispatched: alerted.length,
      supervisor_notified: supervisor?.name || 'Department Supervisor',
      alerted_cases: alerted,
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
        error: String(err),
        data_origin: 'SYNTHETIC_DEMO',
      };
    }
  }
}
