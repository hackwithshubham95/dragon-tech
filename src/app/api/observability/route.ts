// JanSahayak AI - Agent-to-Agent Observability Status API (Langfuse)

import { NextResponse } from 'next/server';
import { getObservabilityStatus } from '@/lib/observability/agent-tracer';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    success: true,
    ...getObservabilityStatus(),
  });
}
