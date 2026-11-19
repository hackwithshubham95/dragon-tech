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
}
