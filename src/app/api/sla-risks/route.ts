// JanSahayak AI - Agent 05: Predictive Intelligence & SLA Risk Radar API
// GET: Returns active SLA risk evaluations, predictive breach candidates, bottlenecks,
// recurring patterns, and 800-row mock_grievance_history benchmarks.
// POST: Runs SLA monitoring + pre-emptive escalation alerts, or acknowledges alerts.

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { SlaRiskService } from '@/lib/services/sla-risk-service';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { createCorrelationId, flushAgentTraces, traceAgentStep } from '@/lib/observability/agent-tracer';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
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
    const body = await req.json().catch(() => ({}));
    const { action = 'PREEMPTIVE_ESCALATION', department_id, alertId } = body;

    if (action === 'ACKNOWLEDGE_ALERT') {
      const sessionUser = getAuthenticatedUser(req);
      if (!sessionUser || sessionUser.role === 'CITIZEN') {
        return NextResponse.json(
          { error: 'Authorization required: Only municipal staff can acknowledge SLA alerts.' },
          { status: sessionUser ? 403 : 401 }
        );
      }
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
      const correlationId = createCorrelationId('SLA');
      const result = await traceAgentStep(
        {
          traceName: 'Agent05_RunMonitoringCycle',
          runType: 'chain',
          fromAgent: 'SUPERVISOR_RADAR',
          toAgent: 'AGENT_05',
          correlationId,
        },
        { department_id },
        () => SlaRiskService.runMonitoringCycle('MANUAL', department_id)
      );
      return NextResponse.json({ success: true, trace_id: correlationId, ...result });
    }

    const correlationId = createCorrelationId('SLA');
    const result = await traceAgentStep(
      {
        traceName: 'Agent05_PreemptiveEscalation',
        runType: 'chain',
        fromAgent: 'AGENT_05',
        toAgent: 'SUPERVISOR_ESCALATION',
        correlationId,
      },
      { department_id },
      () => SlaRiskService.triggerPreemptiveEscalations(department_id)
    );
    return NextResponse.json({ success: true, trace_id: correlationId, ...result });
  } catch (error: any) {
    console.error('SLA monitoring execution error:', error);
    return NextResponse.json({ error: error.message || 'Monitoring execution failed' }, { status: 500 });
  } finally {
    await flushAgentTraces();
  }
}
