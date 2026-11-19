// JanSahayak AI - Decision Trace & Audit API
// Returns structured decision trace for a complaint in Officer, Admin, or Public Masked view.

import { NextRequest, NextResponse } from 'next/server';
import { DecisionTraceService } from '@/lib/services/decision-trace';

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { id } = params;
    const { searchParams } = new URL(req.url);
    const view = (searchParams.get('view') as 'OFFICER' | 'ADMIN' | 'PUBLIC_MASKED') || 'OFFICER';

    const auditPkg = await DecisionTraceService.getComplaintAuditPackage(id, view);

    if (!auditPkg) {
      return NextResponse.json({ error: 'Grievance not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      audit: auditPkg,
    });
  } catch (error: any) {
    console.error('Audit trace fetch error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
