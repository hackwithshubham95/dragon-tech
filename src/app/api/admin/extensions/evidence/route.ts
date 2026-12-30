import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireMutableStaff, requireStaff } from '@/lib/server-auth';
import { verifyAndSaveEvidence } from '@/lib/services/evidence-verifier';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  try {
    const complaintId = new URL(req.url).searchParams.get('complaintId');
    let where: any = {};
    if (complaintId) {
      const c = await prisma.complaint.findFirst({
        where: { OR: [{ id: complaintId }, { complaint_id: complaintId }] },
      });
      if (c) where = { complaint_id: c.id };
    }
    const items = await prisma.complaintEvidence.findMany({
      where,
      include: { complaint: { select: { complaint_id: true, evidence_mode: true } } },
      orderBy: { created_at: 'desc' },
      take: 40,
    });
    return NextResponse.json({
      evidence: items.map((e) => ({
        ...e,
        verification: e.verification_json ? JSON.parse(e.verification_json) : null,
      })),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = requireMutableStaff(req);
  if ('response' in auth) return auth.response;

  try {
    const body = await req.json();
    const { complaintId, role, fileName, dataBase64OrUrl, capturedAt, exifLat, exifLng, width, height, note } = body;
    if (!complaintId || !dataBase64OrUrl) {
      return NextResponse.json({ error: 'complaintId and dataBase64OrUrl are required.' }, { status: 400 });
    }
    const result = await verifyAndSaveEvidence({
      complaintId: String(complaintId),
      role: role || 'AFTER',
      fileName,
      dataBase64OrUrl: String(dataBase64OrUrl),
      capturedAt: capturedAt || null,
      exifLat: exifLat !== undefined && exifLat !== '' && exifLat !== null ? Number(exifLat) : null,
      exifLng: exifLng !== undefined && exifLng !== '' && exifLng !== null ? Number(exifLng) : null,
      width: width ? Number(width) : null,
      height: height ? Number(height) : null,
      note: note || null,
      uploadedById: auth.user.id,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
