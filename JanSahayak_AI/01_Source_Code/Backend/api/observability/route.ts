// JanSahayak AI - Agent-to-Agent Observability Status API (Langfuse)

import { NextRequest, NextResponse } from 'next/server';
import { getObservabilityStatus } from '@/lib/observability/agent-tracer';
import { requireStaff } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  return NextResponse.json({
    success: true,
    ...getObservabilityStatus(),
  });
}
