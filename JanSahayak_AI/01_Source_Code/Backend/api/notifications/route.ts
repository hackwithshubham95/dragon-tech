import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isStaffRole, requireAuth } from '@/lib/server-auth';

export async function GET(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    const { searchParams } = new URL(req.url);
    const requestedUserId = searchParams.get('user_id');

    const where: any = {};
    if (!isStaffRole(auth.user.role)) {
      if (requestedUserId && requestedUserId !== auth.user.id) {
        return NextResponse.json({ error: 'Forbidden: cannot access another user notifications.' }, { status: 403 });
      }
      where.user_id = auth.user.id;
    } else if (requestedUserId) {
      if (requestedUserId !== auth.user.id && auth.user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Forbidden: only ADMIN can query another user inbox.' }, { status: 403 });
      }
      where.user_id = requestedUserId;
    }

    const [notifications, unreadCount, emailLogs] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { created_at: 'desc' },
        take: 50,
      }),
      prisma.notification.count({
        where: { ...where, is_read: false },
      }),
      prisma.emailNotificationLog.findMany({
        where: { recipient_user_id: where.user_id || auth.user.id },
        orderBy: { created_at: 'desc' },
        take: 30,
        select: {
          id: true,
          complaint_id: true,
          complaint_token: true,
          recipient_email: true,
          notification_type: true,
          subject: true,
          provider: true,
          status: true,
          error_message: true,
          sent_at: true,
          created_at: true,
        },
      }),
    ]);

    return NextResponse.json({ notifications, unreadCount, emailLogs });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    const body = await req.json();
    const { id, user_id, mark_all_read } = body;

    if (mark_all_read) {
      const targetUserId = user_id ? String(user_id) : auth.user.id;
      if (targetUserId !== auth.user.id && auth.user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Forbidden: cannot modify another user notifications.' }, { status: 403 });
      }
      await prisma.notification.updateMany({
        where: { user_id: targetUserId, is_read: false },
        data: { is_read: true },
      });
      return NextResponse.json({ success: true, message: 'All marked as read' });
    }

    if (id) {
      const existing = await prisma.notification.findUnique({ where: { id: String(id) } });
      if (!existing) {
        return NextResponse.json({ error: 'Notification not found' }, { status: 404 });
      }
      if (existing.user_id !== auth.user.id && auth.user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Forbidden: cannot modify another user notification.' }, { status: 403 });
      }
      const updated = await prisma.notification.update({
        where: { id: existing.id },
        data: { is_read: true },
      });
      return NextResponse.json({ success: true, notification: updated });
    }

    return NextResponse.json({ error: 'id or mark_all_read is required' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
