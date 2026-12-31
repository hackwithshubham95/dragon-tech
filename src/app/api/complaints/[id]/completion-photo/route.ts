import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';
import { requireMutableStaff } from '@/lib/server-auth';
import { verifyAndSaveEvidence } from '@/lib/services/evidence-verifier';
import { parseAndValidateImagePayload, storeEvidenceImage } from '@/lib/services/image-storage';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Officer uploads a work-completion (AFTER) photo directly inside the Case File.
 * Automatically extracts EXIF metadata + hashes and compares against the citizen's BEFORE photo.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = requireMutableStaff(req);
  if ('response' in auth) return auth.response;
  const user = auth.user;

  try {
    const body = await req.json().catch(() => ({}));
    const rawBase64 = typeof body?.fileBase64 === 'string' ? body.fileBase64.trim() : '';
    const fileName = typeof body?.fileName === 'string' ? body.fileName.trim() : 'completion.jpg';
    const contentType = String(body?.contentType || 'image/jpeg').trim().toLowerCase();
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 600) : '';

    if (!rawBase64) {
      return NextResponse.json({ ok: false, error: 'Please choose a completion photo.' }, { status: 400 });
    }
    if (!ALLOWED_MIMES.has(contentType)) {
      return NextResponse.json(
        { ok: false, error: 'Only JPG, PNG, and WEBP images are allowed.' },
        { status: 400 }
      );
    }

    const base64Body = rawBase64.replace(/^data:[^;]+;base64,/i, '');
    const buffer = Buffer.from(base64Body, 'base64');
    if (buffer.length < 100) {
      return NextResponse.json({ ok: false, error: 'Uploaded image appears empty or invalid.' }, { status: 400 });
    }
    if (buffer.length > MAX_BYTES) {
      return NextResponse.json({ ok: false, error: 'Image must be 5 MB or smaller.' }, { status: 413 });
    }

    const dataUrl = `data:${contentType};base64,${base64Body}`;
    let validated;
    try {
      validated = parseAndValidateImagePayload(dataUrl, contentType);
    } catch (e: any) {
      return NextResponse.json(
        { ok: false, error: e?.message || 'Invalid image file content.' },
        { status: 400 }
      );
    }
    const effectiveMime = validated.detected.mime;
    const normalizedDataUrl = `data:${effectiveMime};base64,${validated.buffer.toString('base64')}`;

    const key = String(params.id || '').trim();
    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id: key }, { complaint_id: key }, { complaint_id: key.toUpperCase() }] },
      include: {
        assigned_officer: { select: { user_id: true } },
      },
    });
    if (!complaint) {
      return NextResponse.json({ ok: false, error: 'Complaint not found.' }, { status: 404 });
    }

    if (
      (user.role === 'FIELD_OFFICER' || user.role === 'DEPARTMENT_SUPERVISOR') &&
      user.department_id &&
      complaint.department_id !== user.department_id &&
      complaint.assigned_officer?.user_id !== user.id
    ) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: complaint belongs to another department.' },
        { status: 403 }
      );
    }
    if (
      SecurityGuard.isSensitiveComplaintRecord(complaint) &&
      !SecurityGuard.isAuthorizedSensitiveViewer(user, complaint)
    ) {
      return NextResponse.json({ ok: false, error: 'Forbidden: restricted sensitive case.' }, { status: 403 });
    }

    const actorById = await prisma.user.findUnique({ where: { id: user.id }, select: { id: true } });
    const actorByEmail =
      !actorById && user.email
        ? await prisma.user.findFirst({ where: { email: user.email.toLowerCase() }, select: { id: true } })
        : null;
    const safeActorId = actorById?.id || actorByEmail?.id || null;

    // Persist bytes via secure image storage (Vercel Blob if configured, else protected local dir)
    let persistedUrl = '';
    try {
      const stored = await storeEvidenceImage(normalizedDataUrl, effectiveMime);
      persistedUrl = stored.url;
    } catch {
      persistedUrl = normalizedDataUrl;
    }

    // Extract EXIF metadata, hashes, duplicate check, and AI Vision comparison against BEFORE photo
    const saved = await verifyAndSaveEvidence({
      complaintId: complaint.id,
      role: 'AFTER',
      fileName,
      dataBase64OrUrl: normalizedDataUrl,
      note: note || 'Officer work completion photo',
      uploadedById: safeActorId,
    });

    // Update file_url to the stored URL (avoids bloating PostgreSQL with giant inline base64 when stored on Blob/disk)
    if (persistedUrl && !persistedUrl.startsWith('data:')) {
      await prisma.complaintEvidence.update({
        where: { id: saved.evidence.id },
        data: { file_url: persistedUrl },
      });
    }

    await prisma.complaintEvent.create({
      data: {
        complaint_id: complaint.id,
        event_type: 'COMPLETION_PHOTO_UPLOADED',
        actor_id: safeActorId,
        actor_role: user.role,
        payload_json: JSON.stringify({
          evidence_id: saved.evidence.id,
          verdict: saved.verification.verdict,
          distance_km: saved.verification.distanceKm,
          ai_verdict: saved.verification.aiVision?.ai_verdict || null,
        }),
        description: `Officer (${user.name}) uploaded work completion photo. AI & metadata check: ${saved.verification.verdict}. ${saved.verification.summary}`,
      },
    });

    await prisma.auditLog.create({
      data: {
        user_id: safeActorId,
        actor_type: 'HUMAN',
        complaint_id: complaint.id,
        action: 'UPLOAD_COMPLETION_PHOTO',
        entity_type: 'ComplaintEvidence',
        entity_id: saved.evidence.id,
        new_values: JSON.stringify({
          verdict: saved.verification.verdict,
          requiresHumanReview: saved.verification.requiresHumanReview,
          distanceKm: saved.verification.distanceKm,
          sha256: saved.verification.sha256.slice(0, 16),
        }),
      },
    });

    await prisma.notification.create({
      data: {
        user_id: complaint.citizen_id,
        complaint_id: complaint.id,
        channel: 'IN_APP',
        title: `Work Completion Photo Uploaded · #${complaint.complaint_id}`,
        message: `An officer uploaded a completion photo for your complaint (verification: ${saved.verification.verdict}).${note ? ` Note: ${note}` : ''}`,
        is_read: false,
        delivery_status: 'DELIVERED',
      },
    });

    return NextResponse.json({
      ok: true,
      evidence: {
        ...saved.evidence,
        file_url: persistedUrl,
      },
      verification: saved.verification,
    });
  } catch (err: any) {
    console.error('[POST completion-photo]', err?.message || err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'Could not upload or verify completion photo.' },
      { status: 500 }
    );
  }
}
