// JanSahayak AI - Blank Master Excel Template Download (ADMIN only)
import { NextRequest, NextResponse } from 'next/server';
import { requireRoles } from '@/lib/server-auth';
import { generateBlankMasterTemplateBuffer } from '@/lib/excel/template';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireRoles(req, ['ADMIN']);
  if ('response' in auth) return auth.response;

  try {
    const buffer = await generateBlankMasterTemplateBuffer();
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="JanSahayak_AI_Master_Template.xlsx"',
        'Content-Length': String(buffer.length),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to generate Excel template.' },
      { status: 500 }
    );
  }
}
