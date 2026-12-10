// JanSahayak AI - Admin Email Notification Logs & Management API (Phase 4 & 5)
// Strictly restricted to authorized ADMIN users (401/403 for all others).

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/server-auth';
import { EmailService, getEmailProviderStatus, isValidEmailAddress } from '@/lib/services/email-service';
import { renderRegistrationConfirmationEmail } from '@/lib/services/email-templates';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    if (auth.user.role !== 'ADMIN') {
      return NextResponse.json(
        { error: 'Forbidden: Only authorized administrators can inspect system-wide email logs.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status');
    const type = searchParams.get('type');
    const q = (searchParams.get('q') || '').trim();
    const limit = Math.min(200, Math.max(10, parseInt(searchParams.get('limit') || '100', 10)));

    const where: any = {};
    if (status && status !== 'ALL') where.status = status;
    if (type && type !== 'ALL') where.notification_type = type;
    if (q) {
      where.OR = [
        { recipient_email: { contains: q } },
        { complaint_token: { contains: q } },
        { subject: { contains: q } },
      ];
    }

    const [logs, groupedCounts] = await Promise.all([
      prisma.emailNotificationLog.findMany({
        where,
        orderBy: { created_at: 'desc' },
        take: limit,
        select: {
          id: true,
          complaint_id: true,
          complaint_token: true,
          recipient_user_id: true,
          recipient_email: true,
          recipient_role: true,
          notification_type: true,
          subject: true,
          provider: true,
          provider_message_id: true,
          status: true,
          attempt_count: true,
          error_message: true,
          sent_at: true,
          created_at: true,
          updated_at: true,
        },
      }),
      prisma.emailNotificationLog.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
    ]);

    const counts = { SENT: 0, FAILED: 0, PENDING: 0, SIMULATED: 0, TOTAL: 0 };
    for (const row of groupedCounts) {
      const n = row._count._all;
      if (row.status in counts) {
        (counts as any)[row.status] = n;
      }
      counts.TOTAL += n;
    }

    return NextResponse.json({
      success: true,
      logs,
      counts,
      providerStatus: getEmailProviderStatus(),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to load email logs' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    if (auth.user.role !== 'ADMIN') {
      return NextResponse.json(
        { error: 'Forbidden: Only authorized administrators can retry or test email delivery.' },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '').toUpperCase();

    if (action === 'RETRY') {
      const logId = String(body.logId || '').trim();
      if (!logId) {
        return NextResponse.json({ error: 'logId is required for RETRY action.' }, { status: 400 });
      }
      const res = await EmailService.retryEmailByLogId(logId);
      if (res.notFound) {
        return NextResponse.json({ error: 'Email notification log not found' }, { status: 404 });
      }
      return NextResponse.json({ success: res.success, result: res });
    }

    if (action === 'TEST_SEND') {
      const recipientEmail = String(body.recipientEmail || '').trim();
      if (!isValidEmailAddress(recipientEmail)) {
        return NextResponse.json({ error: 'Valid recipientEmail is required.' }, { status: 400 });
      }
      const { baseUrl } = getEmailProviderStatus();
      const tpl = renderRegistrationConfirmationEmail({
        citizenName: auth.user.name || 'Admin Verification',
        complaintId: 'TEST-VERIFY',
        complaintToken: 'MH-MC-TEST-VERIFY',
        category: 'Email Infrastructure Verification',
        submittedAt: new Date().toISOString(),
        status: 'VERIFIED_TEST',
        trackUrl: `${baseUrl}/admin/emails`,
      });
      const res = await EmailService.sendTransactionalEmail({
        recipientUserId: auth.user.id,
        recipientEmail,
        recipientRole: auth.user.role,
        notificationType: 'REGISTRATION_CONFIRMATION',
        subject: `[TEST] ${tpl.subject}`,
        html: tpl.html,
        idempotencyKey: `EMAIL:ADMIN_TEST:${auth.user.id}:${Date.now()}`,
      });
      return NextResponse.json({ success: res.success, result: res });
    }

    return NextResponse.json({ error: "Unsupported action. Use 'RETRY' or 'TEST_SEND'." }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Email admin operation failed' }, { status: 500 });
  }
}
