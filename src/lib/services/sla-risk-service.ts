// JanSahayak AI - SLA Risk Service
// Calculates and tracks SLA progression against Maharashtra Municipal Charters.
// Transparent Rule:
// IF 75% or more of the SLA duration has passed AND the complaint is not resolved:
// THEN risk = HIGH AND create an escalation alert.

import { prisma } from '@/lib/prisma';

export type SlaRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'BREACHED';

export interface SlaRiskAnalysis {
  complaint_id: string;
  category: string;
  status: string;
  sla_duration_hours: number;
  time_elapsed_hours: number;
  percentage_elapsed: number;
  risk_level: SlaRiskLevel;
  reason: string;
  sla_deadline: Date;
  escalation_alert_created: boolean;
  department_id?: string;
  department_name?: string;
  assigned_officer_name?: string | null;
}

export class SlaRiskService {
  /**
   * Analyzes the SLA risk for a single complaint using transparent civic formulas.
   */
  static analyzeComplaintSla(complaint: {
    id: string;
    complaint_id: string;
    category: string;
    status: string;
    created_at: Date;
    sla_deadline: Date;
    department_id?: string;
    department?: { name: string };
    assigned_officer?: { user: { name: string } } | null;
  }): SlaRiskAnalysis {
    const isResolved = ['CLOSED', 'RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'CANCELLED_WITH_REASON'].includes(
      complaint.status
    );

    const createdTime = new Date(complaint.created_at).getTime();
    const deadlineTime = new Date(complaint.sla_deadline).getTime();
    const now = Date.now();

    const totalDurationMs = Math.max(deadlineTime - createdTime, 1000 * 60 * 60); // At least 1 hr
    const totalDurationHours = parseFloat((totalDurationMs / (1000 * 60 * 60)).toFixed(1));

    const elapsedMs = Math.max(now - createdTime, 0);
    const elapsedHours = parseFloat((elapsedMs / (1000 * 60 * 60)).toFixed(1));

    const percentageElapsed = Math.min(
      999,
      parseFloat(((elapsedMs / totalDurationMs) * 100).toFixed(1))
    );

    let riskLevel: SlaRiskLevel = 'LOW';
    let reason = 'Complaint progress is well within the chartered SLA timeframe.';
    let escalationAlert = false;

    if (isResolved) {
      riskLevel = 'LOW';
      reason = `Grievance already reached '${complaint.status}'. SLA timer satisfied.`;
    } else if (now > deadlineTime) {
      riskLevel = 'BREACHED';
      const overdueHours = parseFloat(((now - deadlineTime) / (1000 * 60 * 60)).toFixed(1));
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

    return {
      complaint_id: complaint.complaint_id,
      category: complaint.category,
      status: complaint.status,
      sla_duration_hours: totalDurationHours,
      time_elapsed_hours: elapsedHours,
      percentage_elapsed: percentageElapsed,
      risk_level: riskLevel,
      reason,
      sla_deadline: complaint.sla_deadline,
      escalation_alert_created: escalationAlert,
      department_id: complaint.department_id,
      department_name: complaint.department?.name,
      assigned_officer_name: complaint.assigned_officer?.user?.name,
    };
  }

  /**
   * Scans department or all active complaints and retrieves prioritized SLA risks.
   */
  static async getDepartmentSlaRisks(departmentId?: string) {
    const where: any = {
      status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON'] },
    };
    if (departmentId && departmentId !== 'ALL') {
      where.department_id = departmentId;
    }

    const complaints = await prisma.complaint.findMany({
      where,
      include: {
        department: { select: { name: true } },
        assigned_officer: {
          include: { user: { select: { name: true } } },
        },
      },
      orderBy: { created_at: 'asc' },
      take: 100,
    });

    const evaluated = complaints.map((c) => this.analyzeComplaintSla(c));

    // Group by risk level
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
      urgent_risks: [...breached, ...high],
      all_evaluations: evaluated,
    };
  }

  /**
   * Analyzes SLA performance across the 800-record historical grievance dataset (mock_grievance_history).
   * Generates benchmark SLA metrics and compliance percentages for demo dashboards.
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
