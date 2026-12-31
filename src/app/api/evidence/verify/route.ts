import { NextRequest, NextResponse } from 'next/server';
import { isReadOnlyStaffRole, requireAuth } from '@/lib/server-auth';
import { ALLOWED_IMAGE_MIME_TYPES, storeEvidenceImage } from '@/lib/services/image-storage';
import { verifyComplaintImage, type SmartSeverityLevel } from '@/lib/services/smart-severity';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;
    if (isReadOnlyStaffRole(auth.user.role)) {
      return NextResponse.json(
        { error: `Forbidden: Role '${auth.user.role}' is read-only and cannot upload evidence.` },
        { status: 403 }
      );
    }

    const body = await req.json();
    const complaintText = String(body.complaintText || '').trim();
    const category = typeof body.category === 'string' ? body.category.trim() : undefined;
    const rawSeverity = String(body.severity || 'MEDIUM').trim().toUpperCase();
    const severity: SmartSeverityLevel =
      rawSeverity === 'CRITICAL' ? 'CRITICAL' : rawSeverity === 'LOW' ? 'LOW' : 'MEDIUM';

    let fileUrl = typeof body.fileUrl === 'string' ? body.fileUrl.trim() : '';
    const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64.trim() : '';
    const contentType = typeof body.contentType === 'string' ? body.contentType.trim().toLowerCase() : '';

    if (fileBase64) {
      if (contentType && !ALLOWED_IMAGE_MIME_TYPES.has(contentType)) {
        return NextResponse.json(
          { error: 'Only JPG, JPEG, PNG, and WEBP images are allowed.' },
          { status: 400 }
        );
      }
      const stored = await storeEvidenceImage(fileBase64, contentType || undefined);
      fileUrl = stored.url;
    }

    if (!fileUrl) {
      return NextResponse.json(
        { error: 'Provide either fileUrl or fileBase64 image payload.' },
        { status: 400 }
      );
    }

    const verification = await verifyComplaintImage({
      fileUrl,
      contentType: contentType || undefined,
      complaintText: complaintText || category || 'Civic grievance photo evidence',
      category,
      severity,
    });

    return NextResponse.json({
      success: true,
      fileUrl,
      verification,
    });
  } catch (err: any) {
    const msg = err?.message || 'Image verification failed.';
    const isValidation = /only jpg|5 mb|corrupted|invalid image|missing image|unsupported/i.test(msg);
    return NextResponse.json({ error: msg }, { status: isValidation ? 400 : 500 });
  }
}
