// JanSahayak AI — Authenticated Server-Sent Events (SSE) Real-Time Stream
// Pushes real workflow events (scoped by role, department & citizen ownership)
// with initial DB unread-notification catch-up and automatic heartbeat keepalive.

import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser, isStaffRole } from '@/lib/server-auth';
import {
  getRecentRealtimeEvents,
  subscribeRealtimeEvents,
  type RealtimePayload,
} from '@/lib/realtime-bus';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function canReceiveEvent(
  user: { id: string; role: string; department_id?: string | null },
  event: RealtimePayload
): boolean {
  // Admins, Senior Officers, Desk Operators & Auditors see citywide governance updates
  if (
    ['ADMIN', 'SENIOR_OFFICER', 'GRIEVANCE_DESK_OPERATOR', 'AUDITOR'].includes(user.role)
  ) {
    return true;
  }
  // Department Supervisors & Field Officers see events targeting them or their department
  if (user.role === 'DEPARTMENT_SUPERVISOR' || user.role === 'FIELD_OFFICER') {
    if (event.targetUserId && event.targetUserId === user.id) return true;
    if (event.targetDepartmentId && user.department_id && event.targetDepartmentId === user.department_id) {
      return true;
    }
    if (!event.targetUserId && !event.targetDepartmentId && event.type !== 'NOTIFICATION_CREATED') {
      return true;
    }
    return false;
  }
  // Citizens only receive events belonging to their own account or complaints
  if (event.citizenId && event.citizenId === user.id) return true;
  if (event.targetUserId && event.targetUserId === user.id) return true;
  return false;
}

export async function GET(req: NextRequest) {
  const user = getAuthenticatedUser(req);
  if (!user) {
    return new Response(JSON.stringify({ error: 'Authentication required.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const encoder = new TextEncoder();
  const lastEventId = req.headers.get('last-event-id') || new URL(req.url).searchParams.get('since');

  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const safeSend = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };

      // 1. Send initial connection + authoritative DB unread count for catch-up sync
      let unreadCount = 0;
      try {
        unreadCount = await prisma.notification.count({
          where: isStaffRole(user.role)
            ? user.role === 'ADMIN'
              ? { is_read: false }
              : { user_id: user.id, is_read: false }
            : { user_id: user.id, is_read: false },
        });
      } catch {}

      safeSend(
        `event: connected\ndata: ${JSON.stringify({
          userId: user.id,
          role: user.role,
          unreadCount,
          serverTime: new Date().toISOString(),
        })}\n\n`
      );

      // 2. Replay missed events if client reconnected with `since` / `Last-Event-ID`
      if (lastEventId) {
        const missed = getRecentRealtimeEvents(lastEventId);
        for (const ev of missed) {
          if (canReceiveEvent(user, ev)) {
            safeSend(`id: ${ev.timestamp}\nevent: governance\ndata: ${JSON.stringify(ev)}\n\n`);
          }
        }
      }

      // 3. Subscribe to live governance events
      const unsubscribe = subscribeRealtimeEvents((ev) => {
        if (canReceiveEvent(user, ev)) {
          safeSend(`id: ${ev.timestamp}\nevent: governance\ndata: ${JSON.stringify(ev)}\n\n`);
        }
      });

      // 4. Keepalive heartbeat every 20s so proxies/browsers keep SSE open
      const heartbeat = setInterval(() => {
        safeSend(`: heartbeat ${Date.now()}\n\n`);
      }, 20_000);

      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {}
      };

      req.signal.addEventListener('abort', () => {
        cleanup?.();
      });
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
