// JanSahayak AI - Hardened Excel Upload Preview API (ADMIN only, zero writes)
import { NextRequest, NextResponse } from 'next/server';
import { requireRoles } from '@/lib/server-auth';
import { previewExcelImport } from '@/lib/excel/importer';
import { EXCEL_LIMITS } from '@/lib/excel/security';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireRoles(req, ['ADMIN']);
  if ('response' in auth) return auth.response;

  try {
    const formData = await req.formData();
    const file = formData.get('file');
    if (!file || typeof file === 'string') {
      return NextResponse.json({ error: 'Please attach an .xlsx file under field "file".' }, { status: 400 });
    }
    const fileName = String((file as File).name || '').toLowerCase();
    if (!fileName.endsWith('.xlsx')) {
      return NextResponse.json({ error: 'Only .xlsx Excel files are accepted.' }, { status: 400 });
    }
    if ((file as File).size > EXCEL_LIMITS.MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: `File exceeds maximum size of ${Math.round(EXCEL_LIMITS.MAX_UPLOAD_BYTES / (1024 * 1024))} MB.` },
        { status: 400 }
      );
    }

    let languageOverrides: unknown = {};
    const rawOverrides = formData.get('language_overrides');
    if (typeof rawOverrides === 'string' && rawOverrides.trim()) {
      try {
        languageOverrides = JSON.parse(rawOverrides);
      } catch {
        return NextResponse.json({ error: 'Invalid language_overrides JSON.' }, { status: 400 });
      }
    }

    const buf = Buffer.from(await (file as File).arrayBuffer());
    const result = await previewExcelImport(buf, languageOverrides);
    return NextResponse.json(result);
  } catch (err: any) {
    const msg = String(err?.message || 'Failed to validate Excel file.');
    const isClientError = /^(Rejected|Sheet|Invalid|Formula|Error)/i.test(msg);
    return NextResponse.json({ error: msg }, { status: isClientError ? 400 : 500 });
  }
}
