// JanSahayak AI - Admin Email Notification Logs, Manual Send Now & Safe Retry API (Feature 4)
// Strictly restricted to authorized ADMIN users (401 anonymous, 403 non-admin).

import { NextRequest, NextResponse } from 'next/server';
import { prisma, containsInsensitive } from '@/lib/prisma';
import { requireAuth } from '@/lib/server-auth';
import {
  EmailService,
  getAdminNotificationEmail,
  getEmailProviderStatus,
  isValidEmailAddress,
} from '@/lib/services/email-service';
import { renderNewComplaintAdminEmail } from '@/lib/services/email-templates';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    if (auth.user.role !== 'ADMIN') {
      return NextResponse.json(
        { error: 'Forbidden: Only authorized administrators can inspect email notification logs.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status');
    const type = searchParams.get('type');
    const complaintId = searchParams.get('complaint_id');
    const q = (searchParams.get('q') || '').trim();
    const limit = Math.min(200, Math.max(10, parseInt(searchParams.get('limit') || '100', 10)));

    const where: any = {};
    if (status && status !== 'ALL') where.status = status;
    if (type && type !== 'ALL') where.notification_type = type;
    if (complaintId) where.complaint_id = complaintId;
    if (q) {
      where.OR = [
        { recipient_email: containsInsensitive(q) },
        { cc: containsInsensitive(q) },
        { complaint_token: containsInsensitive(q) },
        { subject: containsInsensitive(q) },
      ];
    }

    const countWhere = complaintId ? { complaint_id: complaintId } : undefined;

    const [logs, groupedCounts, capUsage] = await Promise.all([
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
          cc: true,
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
        ...(countWhere ? { where: countWhere } : {}),
        _count: { _all: true },
      }),
      EmailService.getSendCapUsage(),
    ]);

    const counts = { SENT: 0, FAILED: 0, PENDING: 0, SIMULATED: 0, SKIPPED_NO_OFFICER: 0, TOTAL: 0 };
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
      capUsage,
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
        { error: 'Forbidden: Only authorized administrators can retry or send notifications.' },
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

    if (action === 'SEND_NOW') {
      const complaintId = String(body.complaintId || '').trim();
      if (!complaintId) {
        return NextResponse.json({ error: 'complaintId is required for SEND_NOW action.' }, { status: 400 });
      }
      const complaint = await prisma.complaint.findUnique({
        where: { id: complaintId },
        select: { id: true, department_id: true, assigned_officer_id: true },
      });
      if (!complaint) {
        return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });
      }
      const mode = complaint.assigned_officer_id ? 'ASSIGN_OFFICER' : 'ASSIGN_DEPARTMENT';
      const res = await EmailService.notifyAssignment({
        complaintId: complaint.id,
        departmentId: complaint.department_id,
        officerId: complaint.assigned_officer_id,
        mode,
        manualSendNow: true,
      });
      return NextResponse.json({ success: res.success, result: res });
    }

    if (action === 'TEST_SEND') {
      const adminTarget = getAdminNotificationEmail();
      if (!isValidEmailAddress(adminTarget)) {
        return NextResponse.json(
          { error: 'ADMIN_NOTIFICATION_EMAIL is not configured in .env.' },
          { status: 400 }
        );
      }
      const statusInfo = getEmailProviderStatus();
      const tpl = renderNewComplaintAdminEmail({
        complaintToken: 'MH-MC-TEST-VERIFY',
        category: 'Email Infrastructure Verification',
        description: 'Automated test sent only to ADMIN_NOTIFICATION_EMAIL.',
        priority: 'MEDIUM',
        dashboardUrl: `${statusInfo.baseUrl}/admin/emails`,
        sensitive: false,
        simulated: statusInfo.mode !== 'real',
      });
      const res = await EmailService.sendTransactionalEmail({
        recipientUserId: auth.user.id,
        recipientEmail: adminTarget,
        recipientRole: 'ADMIN',
        notificationType: 'NEW_COMPLAINT',
        subject: `[TEST] ${tpl.subject}`,
        html: tpl.html,
        idempotencyKey: `EMAIL:ADMIN_TEST:${auth.user.id}:${Date.now()}`,
      });
      return NextResponse.json({ success: res.success, result: res });
    }

    return NextResponse.json(
      { error: "Unsupported action. Use 'RETRY', 'SEND_NOW', or 'TEST_SEND'." },
      { status: 400 }
    );
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Email admin operation failed' }, { status: 500 });
  }
}
