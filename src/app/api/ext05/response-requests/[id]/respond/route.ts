import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server-auth';
import { recordCitizenResponse } from '@/lib/services/ext05-service';

export const dynamic = 'force-dynamic';

/**
 * POST /api/ext05/response-requests/[id]/respond
 * Strictly allows only the owning citizen to submit the requested information.
 * Immediately stops further reminders for that request.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = requireAuth(req);
  if ('response' in auth) return auth.response;

  try {
    const b = await req.json().catch(() => ({}));
    const responseText = String(b?.response || b?.responseText || '').trim();
    if (responseText.length < 2) {
      return NextResponse.json(
        { ok: false, error: 'Please enter your response (at least 2 characters).' },
        { status: 400 }
      );
    }

    const request = await recordCitizenResponse({
      requestId: params.id,
      citizenId: auth.user.id,
      responseText,
    });

    return NextResponse.json({ ok: true, request });
  } catch (err: any) {
    const status = Number(err?.status) || (String(err?.message || '').includes('not found') ? 404 : 400);
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to record response.' },
      { status }
    );
  }
}
