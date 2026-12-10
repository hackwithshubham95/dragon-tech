import { NextRequest, NextResponse } from 'next/server';
import { readGovStore, writeGovStore } from '@/lib/gov-store';
import { requirePermission, requireStaff } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  const store = readGovStore();
  return NextResponse.json({
    settings: store.ai_settings,
    documents: store.rag_documents,
    keywords: store.keywords,
  });
}

export async function PUT(req: NextRequest) {
  try {
    const auth = requirePermission(req, 'CONFIG_MANAGE');
    if ('response' in auth) return auth.response;

    const b = await req.json();
    const store = readGovStore();

    if (b.kind === 'document') {
      const idx = store.rag_documents.findIndex((d) => String(d.id) === String(b.id));
      if (idx >= 0) {
        store.rag_documents[idx] = {
          ...store.rag_documents[idx],
          ...(b.status !== undefined ? { status: b.status } : {}),
          ...(b.chunks !== undefined ? { chunks: Number(b.chunks) } : {}),
          ...(b.version !== undefined ? { version: b.version } : {}),
          ...(b.title !== undefined ? { title: b.title } : {}),
          indexed_at: new Date().toISOString(),
        };
        writeGovStore(store);
        return NextResponse.json(store.rag_documents[idx]);
      }
      return NextResponse.json({ error: 'Document not found' }, { status: 404 });
    }

    store.ai_settings = {
      ...store.ai_settings,
      ...(b.confidence_threshold !== undefined ? { confidence_threshold: Number(b.confidence_threshold) } : {}),
      ...(b.auto_close_enabled !== undefined ? { auto_close_enabled: !!b.auto_close_enabled } : {}),
      ...(b.auto_triage_enabled !== undefined ? { auto_triage_enabled: !!b.auto_triage_enabled } : {}),
      ...(b.rag_citations_required !== undefined ? { rag_citations_required: !!b.rag_citations_required } : {}),
      ...(b.fallback_role !== undefined ? { fallback_role: b.fallback_role } : {}),
      ...(b.updated_by !== undefined ? { updated_by: b.updated_by } : {}),
      updated_at: new Date().toISOString(),
    };
    writeGovStore(store);
    return NextResponse.json(store.ai_settings);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requirePermission(req, 'CONFIG_MANAGE');
    if ('response' in auth) return auth.response;

    const b = await req.json();
    const store = readGovStore();

    if (b.kind === 'keyword') {
      const entry = {
        id: Date.now(),
        keyword: String(b.keyword || '').trim().toLowerCase(),
        category: b.category || 'vigilance',
        blocks_auto_close: b.blocks_auto_close !== false,
      };
      store.keywords.push(entry);
      writeGovStore(store);
      return NextResponse.json(entry, { status: 201 });
    }

    const doc = {
      id: Date.now(),
      title: b.title || 'Untitled Document',
      doc_type: b.doc_type || 'bylaw',
      version: b.version || 'v1.0',
      pages: Number(b.pages) || 1,
      chunks: 0,
      status: 'uploaded',
      file_url: b.file_url || null,
      uploaded_by: b.uploaded_by || 'Administrator',
      created_at: new Date().toISOString(),
      indexed_at: null,
    };
    store.rag_documents.unshift(doc);
    writeGovStore(store);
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
    const store = readGovStore();
    if (b.kind === 'keyword') {
      store.keywords = store.keywords.filter((k) => String(k.id) !== String(b.id));
    } else {
      store.rag_documents = store.rag_documents.filter((d) => String(d.id) !== String(b.id));
    }
    writeGovStore(store);
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
