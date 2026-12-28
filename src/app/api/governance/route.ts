import { NextRequest, NextResponse } from 'next/server';
import {
  createPolicyKeyword,
  createRagDocument,
  deletePolicyKeyword,
  deleteRagDocument,
  getGovernanceStore,
  updateAiGovernanceSettings,
  updateRagDocument,
} from '@/lib/portal-store';
import { requirePermission, requireStaff } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  const data = await getGovernanceStore();
  return NextResponse.json(data);
}

export async function PUT(req: NextRequest) {
  try {
    const auth = requirePermission(req, 'CONFIG_MANAGE');
    if ('response' in auth) return auth.response;

    const b = await req.json();

    if (b.kind === 'document') {
      const updated = await updateRagDocument(b.id, {
        ...(b.status !== undefined ? { status: b.status } : {}),
        ...(b.chunks !== undefined ? { chunks: Number(b.chunks) } : {}),
        ...(b.version !== undefined ? { version: b.version } : {}),
        ...(b.title !== undefined ? { title: b.title } : {}),
      });
      if (updated) {
        return NextResponse.json(updated);
      }
      return NextResponse.json({ error: 'Document not found' }, { status: 404 });
    }

    const updated = await updateAiGovernanceSettings({
      ...(b.confidence_threshold !== undefined ? { confidence_threshold: Number(b.confidence_threshold) } : {}),
      ...(b.auto_close_enabled !== undefined ? { auto_close_enabled: !!b.auto_close_enabled } : {}),
      ...(b.auto_triage_enabled !== undefined ? { auto_triage_enabled: !!b.auto_triage_enabled } : {}),
      ...(b.rag_citations_required !== undefined ? { rag_citations_required: !!b.rag_citations_required } : {}),
      ...(b.fallback_role !== undefined ? { fallback_role: b.fallback_role } : {}),
      ...(b.updated_by !== undefined ? { updated_by: b.updated_by } : {}),
    });
    return NextResponse.json(updated);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requirePermission(req, 'CONFIG_MANAGE');
    if ('response' in auth) return auth.response;

    const b = await req.json();

    if (b.kind === 'keyword') {
      const entry = await createPolicyKeyword({
        keyword: String(b.keyword || '').trim().toLowerCase(),
        category: b.category || 'vigilance',
        blocks_auto_close: b.blocks_auto_close !== false,
      });
      return NextResponse.json(entry, { status: 201 });
    }

    const doc = await createRagDocument({
      title: b.title || 'Untitled Document',
      doc_type: b.doc_type || 'bylaw',
      version: b.version || 'v1.0',
      pages: Number(b.pages) || 1,
      file_url: b.file_url || null,
      uploaded_by: b.uploaded_by || 'Administrator',
    });
    return NextResponse.json(doc, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = requirePermission(req, 'CONFIG_MANAGE');
    if ('response' in auth) return auth.response;

    const b = await req.json();
    if (b.kind === 'keyword') {
      await deletePolicyKeyword(b.id);
    } else {
      await deleteRagDocument(b.id);
    }
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
