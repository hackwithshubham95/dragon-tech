import { NextRequest, NextResponse } from 'next/server';
import { AgentToolExecutor } from '@/lib/services/agent-tool-executor';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  try {
    const logs = AgentToolExecutor.getRecentLogs(50);

    // Also fetch the most recent tool events from the database for historical persistence
    const dbEvents = await prisma.complaintEvent.findMany({
      where: {
        event_type: {
          in: [
            'TOOL_DATABASE_MUTATION',
            'TOOL_AUTONOMOUS_ASSIGNMENT',
            'MOCK_WEBHOOK_DISPATCHED',
            'MULTICHANNEL_NOTIFICATION_DISPATCHED',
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
      take: 20,
    });

    // Counts
    const webhookCount = await prisma.complaintEvent.count({
      where: { event_type: 'MOCK_WEBHOOK_DISPATCHED' },
    });
    const notificationCount = await prisma.notification.count();
    const assignmentCount = await prisma.complaintAssignment.count();

    return NextResponse.json({
      success: true,
      logs,
      dbEvents,
      metrics: {
        totalWebhooksDispatched: webhookCount,
        totalNotificationsDelivered: notificationCount,
        totalAutonomousAssignments: assignmentCount,
        agentExecutionStatus: 'ONLINE / ACTIVE',
      },
    });
  } catch (error: any) {
    console.error('Agent tool logs error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
