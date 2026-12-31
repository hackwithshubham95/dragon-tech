// JanSahayak AI - Agent 05: Predictive Intelligence & SLA Risk Radar API
// GET: Returns active SLA risk evaluations, predictive breach candidates, bottlenecks,
// recurring patterns, and 800-row mock_grievance_history benchmarks.
// POST: Runs SLA monitoring + pre-emptive escalation alerts, or acknowledges alerts.

import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { SlaRiskService } from '@/lib/services/sla-risk-service';
import { requireMutableStaff, requireStaff } from '@/lib/server-auth';
import { createCorrelationId, flushAgentTraces, traceAgentStep } from '@/lib/observability/agent-tracer';

function verifyCronSecretHeader(req: NextRequest): { provided: boolean; valid: boolean } {
  const headerVal = req.headers.get('x-cron-secret')?.trim() || '';
  const authHeader = req.headers.get('authorization')?.trim() || '';
  const bearerVal = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const candidate = headerVal || bearerVal;
  if (!candidate) return { provided: false, valid: false };

  const expected = (process.env.CRON_SECRET || '').trim();
  if (!expected) return { provided: true, valid: false };

  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return { provided: true, valid: false };
  return { provided: true, valid: crypto.timingSafeEqual(a, b) };
}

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
    const cronCheck = verifyCronSecretHeader(req);
    let sessionUser: { id: string; email: string; role: string } | null = null;
    let isCronCaller = false;

    if (cronCheck.provided) {
      if (!cronCheck.valid) {
        return NextResponse.json({ error: 'Unauthorized: Invalid CRON_SECRET header.' }, { status: 401 });
      }
      isCronCaller = true;
    } else {
      const auth = requireMutableStaff(req);
      if ('response' in auth) return auth.response;
      sessionUser = auth.user;
    }

    const body = await req.json().catch(() => ({}));
    const { action = 'PREEMPTIVE_ESCALATION', department_id, alertId } = body;

    if (action === 'ACKNOWLEDGE_ALERT') {
      if (isCronCaller || !sessionUser) {
        return NextResponse.json(
          { error: 'Forbidden: Alert acknowledgement requires an authenticated municipal staff session.' },
          { status: 403 }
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

    if (action === 'RUN_MONITORING' || isCronCaller) {
      const triggerType = isCronCaller ? 'SCHEDULED' : 'MANUAL';
      const correlationId = createCorrelationId('SLA');
      const result = await traceAgentStep(
        {
          traceName: 'Agent05_RunMonitoringCycle',
          runType: 'chain',
          fromAgent: isCronCaller ? 'CRON_SCHEDULER' : 'SUPERVISOR_RADAR',
          toAgent: 'AGENT_05',
          correlationId,
        },
        { trigger_type: triggerType, department_id },
        () => SlaRiskService.runMonitoringCycle(triggerType, department_id)
      );
      return NextResponse.json({ success: true, trigger_type: triggerType, trace_id: correlationId, ...result });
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
