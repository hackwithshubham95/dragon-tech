// JanSahayak AI - Agent 05: Predictive Intelligence & SLA Risk Radar API
// Returns active SLA risk evaluations, predictive breach candidates, bottlenecks,
// recurring patterns, and supports manual monitoring execution & alert acknowledgment.

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { SlaRiskService } from '@/lib/services/sla-risk-service';
import { getAuthenticatedUser } from '@/lib/server-auth';

export async function GET(req: NextRequest) {
  try {
    SlaRiskService.ensurePeriodicMonitoringStarted();

    const { searchParams } = new URL(req.url);
    const department_id = searchParams.get('department_id') || undefined;

    const data = await SlaRiskService.getDepartmentBottlenecks(department_id);

    return NextResponse.json({
      success: true,
      ...data,
    });
  } catch (error: any) {
    console.error('SLA risk fetch error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = getAuthenticatedUser(req);
    if (!sessionUser || sessionUser.role === 'CITIZEN') {
      return NextResponse.json(
        { error: 'Authorization required: Only municipal staff can run SLA monitoring or acknowledge alerts.' },
        { status: sessionUser ? 403 : 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const { action = 'RUN_MONITORING', department_id, alertId } = body;

    if (action === 'ACKNOWLEDGE_ALERT') {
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

    const result = await SlaRiskService.runMonitoringCycle('MANUAL', department_id);
    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    console.error('SLA monitoring execution error:', error);
    return NextResponse.json({ error: error.message || 'Monitoring execution failed' }, { status: 500 });
  }
}
