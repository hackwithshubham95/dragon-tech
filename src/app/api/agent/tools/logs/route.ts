import { NextRequest, NextResponse } from 'next/server';
import { AgentToolExecutor } from '@/lib/services/agent-tool-executor';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = requireStaff(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const toolName = searchParams.get('toolName') || undefined;
    const status = searchParams.get('status') || undefined;
    const limit = Math.min(parseInt(searchParams.get('limit') || '50', 10), 100);

    const sensitiveComplaints = await prisma.complaint.findMany({
      where: { OR: [{ sensitive_flag: true }, { identity_protection_flag: true }] },
      select: { id: true, complaint_id: true },
    });
    const sensitiveIds = new Set(sensitiveComplaints.flatMap((c) => [c.id, c.complaint_id]));

    const containsSensitiveRef = (val: unknown, depth = 0): boolean => {
      if (depth > 5 || val === null || val === undefined) return false;
      if (typeof val === 'string') return sensitiveIds.has(val);
      if (Array.isArray(val)) return val.some((item) => containsSensitiveRef(item, depth + 1));
      if (typeof val === 'object') {
        return Object.entries(val as Record<string, unknown>).some(
          ([k, v]) =>
            (typeof v === 'string' &&
              /complaint|ticket|token|ref|entity/i.test(k) &&
              sensitiveIds.has(v)) ||
            containsSensitiveRef(v, depth + 1)
        );
      }
      return false;
    };

    const rawLogs = await AgentToolExecutor.getRecentLogs(limit, { toolName, status });
    const logs = rawLogs.map((log) => {
      if (containsSensitiveRef(log.inputPayload) || containsSensitiveRef(log.outputPayload)) {
        return {
          ...log,
          inputPayload: { sensitive: true, redacted: true },
          outputPayload: { sensitive: true, redacted: true },
          description: '[REDACTED - PROTECTED]',
        };
      }
      return log;
    });

    const rawDbEvents = await prisma.complaintEvent.findMany({
      where: {
        event_type: {
          in: [
            'TOOL_DATABASE_MUTATION',
            'TOOL_AUTONOMOUS_ASSIGNMENT',
            'MOCK_WEBHOOK_DISPATCHED',
            'EXTERNAL_WEBHOOK_DISPATCHED',
            'MULTICHANNEL_NOTIFICATION_DISPATCHED',
            'SLA_PREDICTIVE_ALERT',
            'ROOT_INCIDENT_LINKED',
            'COMPLAINT_REGISTERED',
          ],
        },
      },
      include: {
        complaint: {
          select: { complaint_id: true, category: true, status: true, location: true },
        },
      },
      orderBy: { created_at: 'desc' },
      take: 25,
    });

    const dbEvents = rawDbEvents.map((ev) =>
      sensitiveIds.has(String(ev.complaint_id || ''))
        ? {
            ...ev,
            description: '[REDACTED - PROTECTED]',
            payload_json: null,
            complaint: ev.complaint
              ? { ...ev.complaint, category: 'Restricted', location: '[REDACTED]' }
              : ev.complaint,
          }
        : ev
    );

    const [webhookCount, notificationCount, assignmentCount, totalPersistedLogs, failedToolCount] =
      await Promise.all([
        prisma.complaintEvent.count({
          where: { event_type: { in: ['MOCK_WEBHOOK_DISPATCHED', 'EXTERNAL_WEBHOOK_DISPATCHED'] } },
        }),
        prisma.notification.count(),
        prisma.complaintAssignment.count(),
        prisma.agentToolExecutionLog.count(),
        prisma.agentToolExecutionLog.count({ where: { status: 'FAILED' } }),
      ]);

    return NextResponse.json({
      success: true,
      logs,
      dbEvents,
      metrics: {
        totalWebhooksDispatched: webhookCount,
        totalNotificationsDelivered: notificationCount,
        totalAutonomousAssignments: assignmentCount,
        totalPersistedToolLogs: totalPersistedLogs,
        failedToolExecutions: failedToolCount,
        agentExecutionStatus: 'ONLINE / ACTIVE (PERSISTENT DB)',
      },
    });
  } catch (error: any) {
    console.error('Agent tool logs error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
