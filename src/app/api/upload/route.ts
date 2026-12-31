import { NextRequest, NextResponse } from 'next/server';
import { isReadOnlyStaffRole, requireAuth } from '@/lib/server-auth';
import { ALLOWED_IMAGE_MIME_TYPES, storeEvidenceImage } from '@/lib/services/image-storage';

export async function POST(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;
    if (isReadOnlyStaffRole(auth.user.role)) {
      return NextResponse.json(
        { error: `Forbidden: Role '${auth.user.role}' is read-only and cannot upload files.` },
        { status: 403 }
      );
    }

    const b = await req.json();
    const contentType = String(b.contentType || 'image/jpeg').trim().toLowerCase();
    if (!ALLOWED_IMAGE_MIME_TYPES.has(contentType)) {
      return NextResponse.json(
        { error: 'Only JPG, JPEG, PNG, and WEBP images are allowed.' },
        { status: 400 }
      );
    }

    const base64 = String(b.fileBase64 || '').trim();
    if (!base64) {
      return NextResponse.json({ error: 'Missing image payload.' }, { status: 400 });
    }

    const stored = await storeEvidenceImage(base64, contentType);
    return NextResponse.json({
      url: stored.url,
      contentType: stored.contentType,
      sizeBytes: stored.sizeBytes,
      sha256: stored.sha256,
      storageBackend: stored.storageBackend,
    });
  } catch (err: any) {
    const msg = err?.message || 'Upload failed.';
    const isValidation = /only jpg|5 mb|corrupted|invalid image|missing image/i.test(msg);
    return NextResponse.json({ error: msg }, { status: isValidation ? 400 : 500 });
  }
}
