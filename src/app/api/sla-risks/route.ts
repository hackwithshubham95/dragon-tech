// JanSahayak AI - SLA Risk Radar API
// Returns active grievances classified by SLA risk level (BREACHED, HIGH, MEDIUM, LOW)
// with transparent civic calculations (e.g., >75% time elapsed without resolution).

import { NextRequest, NextResponse } from 'next/server';
import { SlaRiskService } from '@/lib/services/sla-risk-service';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const department_id = searchParams.get('department_id') || undefined;

    const data = await SlaRiskService.getDepartmentSlaRisks(department_id);

    return NextResponse.json({
      success: true,
      ...data,
    });
  } catch (error: any) {
    console.error('SLA risk fetch error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
