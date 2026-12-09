// JanSahayak AI - Predictive SLA Risk Radar API (Agent 05: Proactive AI)
// GET: Evaluates active grievances against elapsed SLA + 800-row mock_grievance_history benchmarks
// POST: Triggers pre-emptive supervisor escalation alerts before deadlines breach.

import { NextRequest, NextResponse } from 'next/server';
import { SlaRiskService } from '@/lib/services/sla-risk-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const department_id = searchParams.get('department_id') || undefined;

    const [data, historical] = await Promise.all([
      SlaRiskService.getDepartmentSlaRisks(department_id),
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
    const department_id = body.department_id || undefined;
    const result = await SlaRiskService.triggerPreemptiveEscalations(department_id);
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('SLA proactive escalation error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
