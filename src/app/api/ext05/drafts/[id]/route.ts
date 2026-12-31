import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server-auth';
import {
  deleteCitizenDraft,
  getCitizenDraft,
  upsertComplaintDraft,
} from '@/lib/services/ext05-service';

export const dynamic = 'force-dynamic';

/**
 * GET /api/ext05/drafts/[id]
 * Resumes a specific draft belonging strictly to the authenticated citizen.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = requireAuth(req);
  if ('response' in auth) return auth.response;

  try {
    const draft = await getCitizenDraft(auth.user.id, params.id);
    if (!draft) {
      return NextResponse.json({ ok: false, error: 'Draft not found.' }, { status: 404 });
    }
    return NextResponse.json({ ok: true, draft });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Failed to load draft.' }, { status: 500 });
  }
}

/**
 * PATCH /api/ext05/drafts/[id]
 * Updates an owned draft with optional optimistic version check.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = requireAuth(req);
  if ('response' in auth) return auth.response;

  try {
    const existing = await getCitizenDraft(auth.user.id, params.id);
    if (!existing) {
      return NextResponse.json({ ok: false, error: 'Draft not found.' }, { status: 404 });
    }
    const b = await req.json().catch(() => ({}));
    const result = await upsertComplaintDraft({
      citizenId: auth.user.id,
      sessionKey: existing.session_key,
      source: b?.source === 'FORM' ? 'FORM' : existing.source,
      description: typeof b?.description === 'string' ? b.description : existing.description,
      category: typeof b?.category === 'string' ? b.category : existing.category,
      departmentId: typeof b?.department_id === 'string' ? b.department_id : existing.department_id,
      departmentName: typeof b?.department_name === 'string' ? b.department_name : existing.department_name,
      location: typeof b?.location === 'string' ? b.location : existing.location,
      ward: typeof b?.ward === 'string' ? b.ward : existing.ward,
      landmark: typeof b?.landmark === 'string' ? b.landmark : existing.landmark,
      additionalInfo: b?.additional_info ?? b?.additionalInfo ?? null,
      attachmentRefs: Array.isArray(b?.attachment_refs || b?.attachmentRefs) ? (b?.attachment_refs || b?.attachmentRefs) : null,
      chatContext: b?.chat_context ?? b?.chatContext ?? null,
      expectedVersion: typeof b?.expectedVersion === 'number' ? b.expectedVersion : null,
    });
    if (result.conflict) {
      return NextResponse.json({ ok: false, conflict: true, draft: result.draft }, { status: 409 });
    }
    return NextResponse.json({ ok: true, draft: result.draft });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Failed to update draft.' }, { status: 500 });
  }
}

/**
 * DELETE /api/ext05/drafts/[id]
 * Deletes an unfinished draft belonging strictly to the authenticated citizen.
 * Never affects any already submitted grievance record.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = requireAuth(req);
  if ('response' in auth) return auth.response;

  try {
    const deleted = await deleteCitizenDraft(auth.user.id, params.id);
    if (!deleted) {
      return NextResponse.json(
        { ok: false, error: 'Draft not found or already submitted.' },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true, deleted: true });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Failed to delete draft.' }, { status: 500 });
  }
}
