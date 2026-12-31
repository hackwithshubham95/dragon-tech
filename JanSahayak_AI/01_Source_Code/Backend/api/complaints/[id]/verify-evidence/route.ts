import { NextRequest, NextResponse } from 'next/server';
import { requireStaff } from '@/lib/server-auth';
import { reverifyComplaintBeforeAfter } from '@/lib/services/evidence-verifier';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  try {
    const result = await reverifyComplaintBeforeAfter(params.id);
    return NextResponse.json({
      ok: true,
      evidenceId: result.evidenceId,
      verification: result.verification,
    });
  } catch (err: any) {
    const message = err?.message || 'Could not run AI photo verification.';
    const status = /not found|required/i.test(message) ? 400 : 500;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
