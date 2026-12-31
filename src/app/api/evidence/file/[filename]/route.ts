import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser, isStaffRole } from '@/lib/server-auth';
import { readStoredLocalEvidence, SAFE_FILENAME_RE } from '@/lib/services/image-storage';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ filename: string }> | { filename: string } }
) {
  try {
    const params = await Promise.resolve(context.params);
    const filename = String(params?.filename || '').trim();

    if (!SAFE_FILENAME_RE.test(filename)) {
      return NextResponse.json({ error: 'Invalid evidence filename.' }, { status: 400 });
    }

    const expectedUrl = `/api/evidence/file/${filename}`;
    const evidence = await prisma.complaintEvidence.findFirst({
      where: { file_url: expectedUrl },
      include: {
        complaint: {
          select: {
            id: true,
            citizen_id: true,
            sensitive_flag: true,
            identity_protection_flag: true,
          },
        },
      },
    });

    const user = getAuthenticatedUser(req);
    if (evidence?.complaint) {
      const c = evidence.complaint;
      const isSensitive = Boolean(c.sensitive_flag || c.identity_protection_flag);
      const isOwner = Boolean(user && c.citizen_id === user.id);
      const isAuthorizedStaff = Boolean(user && isStaffRole(user.role));

      if (isSensitive && !isOwner && (!isAuthorizedStaff || !['ADMIN', 'SENIOR_OFFICER', 'DEPARTMENT_SUPERVISOR'].includes(user!.role))) {
        return NextResponse.json({ error: 'Forbidden: Sensitive complaint evidence is restricted.' }, { status: 403 });
      }
      if (!user && isSensitive) {
        return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
      }
    }

    const file = readStoredLocalEvidence(filename);
    if (!file) {
      return NextResponse.json({ error: 'Evidence file not found.' }, { status: 404 });
    }

    return new NextResponse(new Uint8Array(file.buffer), {
      status: 200,
      headers: {
        'Content-Type': file.contentType,
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to read evidence file.' }, { status: 500 });
  }
}
