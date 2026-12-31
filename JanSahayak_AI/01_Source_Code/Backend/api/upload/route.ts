import { NextRequest, NextResponse } from 'next/server';
import { isReadOnlyStaffRole, requireAuth } from '@/lib/server-auth';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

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
    const contentType = b.contentType || 'image/jpeg';
    if (!ALLOWED_TYPES.includes(contentType)) {
      return NextResponse.json({ error: 'Only JPEG, PNG, and WEBP images are allowed' }, { status: 400 });
    }
    const base64 = String(b.fileBase64 || '');
    if (!base64) {
      return NextResponse.json({ error: 'Missing image payload' }, { status: 400 });
    }
    const approxBytes = (base64.length * 3) / 4;
    if (approxBytes > 5 * 1024 * 1024) {
      return NextResponse.json({ error: 'File exceeds 5 MB limit' }, { status: 400 });
    }
    return NextResponse.json({ url: `data:${contentType};base64,${base64}` });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
