// JanSahayak AI - Agent 05: Predictive Intelligence & SLA Risk Radar API
// GET: Returns active SLA risk evaluations, predictive breach candidates, bottlenecks,
// recurring patterns, and 800-row mock_grievance_history benchmarks.
// POST: Runs SLA monitoring + pre-emptive escalation alerts, or acknowledges alerts.

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { SlaRiskService } from '@/lib/services/sla-risk-service';
import { requireStaff } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = requireStaff(req);
    if ('response' in auth) return auth.response;

    SlaRiskService.ensurePeriodicMonitoringStarted();

    const { searchParams } = new URL(req.url);
    const department_id = searchParams.get('department_id') || undefined;

    const [data, historical] = await Promise.all([
      SlaRiskService.getDepartmentBottlenecks(department_id),
      SlaRiskService.getHistoricalSlaAnalysis(),
    ]);

    return NextResponse.json({
      success: true,
      ...data,
      historical_benchmarks: historical,
    });
  } catch (error: any) {
    console.error('SLA risk fetch error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireStaff(req);
    if ('response' in auth) return auth.response;

    const body = await req.json().catch(() => ({}));
    const { action = 'PREEMPTIVE_ESCALATION', department_id, alertId } = body;

    if (action === 'ACKNOWLEDGE_ALERT') {
      const sessionUser = auth.user;
      if (!alertId) {
        return NextResponse.json({ error: 'alertId is required' }, { status: 400 });
      }
      const updated = await prisma.slaRiskAlert.update({
        where: { id: alertId },
        data: {
          status: 'ACKNOWLEDGED',
          acknowledged_by_id: sessionUser.id,
          acknowledged_at: new Date(),
        },
      });
      await prisma.auditLog.create({
        data: {
          user_id: sessionUser.id,
          action: 'SLA_ALERT_ACKNOWLEDGED',
          entity_type: 'SlaRiskAlert',
          entity_id: alertId,
          new_values: JSON.stringify({ status: 'ACKNOWLEDGED', by: sessionUser.email }),
        },
      });
      return NextResponse.json({ success: true, alert: updated });
    }

    if (action === 'RUN_MONITORING') {
      const result = await SlaRiskService.runMonitoringCycle('MANUAL', department_id);
      return NextResponse.json({ success: true, ...result });
    }

    const result = await SlaRiskService.triggerPreemptiveEscalations(department_id);
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('SLA monitoring execution error:', error);
    return NextResponse.json({ error: error.message || 'Monitoring execution failed' }, { status: 500 });
  }
}
