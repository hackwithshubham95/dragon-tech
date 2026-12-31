import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server-auth';
import {
  listCitizenDrafts,
  upsertComplaintDraft,
} from '@/lib/services/ext05-service';

export const dynamic = 'force-dynamic';

/**
 * GET /api/ext05/drafts
 * Returns ONLY the authenticated citizen's own saved drafts.
 */
export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if ('response' in auth) return auth.response;

  try {
    const statusParam = req.nextUrl.searchParams.get('status') === 'ALL' ? 'ALL' : 'DRAFT';
    const drafts = await listCitizenDrafts(auth.user.id, statusParam);
    return NextResponse.json({ ok: true, drafts });
  } catch (err: any) {
    console.error('[GET /api/ext05/drafts]', err?.message || err);
    return NextResponse.json({ ok: false, error: err?.message || 'Failed to load drafts.' }, { status: 500 });
  }
}

/**
 * POST /api/ext05/drafts
 * Creates or updates a persistent complaint draft scoped to (citizen_id, session_key).
 * Never creates an official Complaint record or official MH-MC token.
 */
export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if ('response' in auth) return auth.response;

  try {
    const b = await req.json().catch(() => ({}));
    const sessionKey = String(b?.session_key || b?.sessionKey || '').trim();
    if (!sessionKey) {
      return NextResponse.json({ ok: false, error: 'sessionKey is required.' }, { status: 400 });
    }

    const result = await upsertComplaintDraft({
      citizenId: auth.user.id,
      sessionKey,
      source: b?.source === 'FORM' ? 'FORM' : 'CHATBOT',
      description: typeof b?.description === 'string' ? b.description : '',
      category: typeof b?.category === 'string' ? b.category : null,
      departmentId: typeof b?.department_id === 'string' ? b.department_id : typeof b?.departmentId === 'string' ? b.departmentId : null,
      departmentName: typeof b?.department_name === 'string' ? b.department_name : typeof b?.departmentName === 'string' ? b.departmentName : null,
      location: typeof b?.location === 'string' ? b.location : null,
      ward: typeof b?.ward === 'string' ? b.ward : null,
      landmark: typeof b?.landmark === 'string' ? b.landmark : null,
      additionalInfo: b?.additional_info || b?.additionalInfo || null,
      attachmentRefs: Array.isArray(b?.attachment_refs || b?.attachmentRefs) ? (b?.attachment_refs || b?.attachmentRefs) : null,
      chatContext: b?.chat_context ?? b?.chatContext ?? null,
      expectedVersion: typeof b?.expectedVersion === 'number' ? b.expectedVersion : null,
    });

    if (result.conflict) {
      return NextResponse.json(
        {
          ok: false,
          conflict: true,
          error: 'Draft was updated from another session/device. Reloaded latest version.',
          draft: result.draft,
        },
        { status: 409 }
      );
    }

    return NextResponse.json({ ok: true, draft: result.draft });
  } catch (err: any) {
    console.error('[POST /api/ext05/drafts]', err?.message || err);
    return NextResponse.json({ ok: false, error: err?.message || 'Failed to save draft.' }, { status: 500 });
  }
}
