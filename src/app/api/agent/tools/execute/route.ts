import { NextRequest, NextResponse } from 'next/server';
import { AgentToolExecutor } from '@/lib/services/agent-tool-executor';
import { prisma } from '@/lib/prisma';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, complaintId, params = {} } = body;

    let targetComplaintId = complaintId;

    // If no complaint ID specified, pick the latest registered grievance for demo convenience
    if (!targetComplaintId) {
      const latest = await prisma.complaint.findFirst({
        orderBy: { created_at: 'desc' },
      });
      targetComplaintId = latest?.complaint_id || latest?.id;
    }

    if (!targetComplaintId) {
      return NextResponse.json(
        { error: 'No complaint found to execute tool actions against.' },
        { status: 400 }
      );
    }

    let result = null;

    switch (action) {
      case 'RUN_PIPELINE':
        result = await AgentToolExecutor.executeAutonomousBackendPipeline(targetComplaintId);
        break;

      case 'UPDATE_DB':
        result = await AgentToolExecutor.toolUpdateDatabaseState({
          complaintId: targetComplaintId,
          toStatus: params.toStatus || 'TRIAGED',
          remarks: params.remarks,
        });
        break;

      case 'ASSIGN':
        result = await AgentToolExecutor.toolAutonomousAssignment({
          complaintId: targetComplaintId,
          targetDepartmentId: params.targetDepartmentId,
          targetOfficerId: params.targetOfficerId,
        });
        break;

      case 'WEBHOOK':
        result = await AgentToolExecutor.toolDispatchWebhook({
          complaintId: targetComplaintId,
          eventType: params.eventType,
          webhookTarget: params.webhookTarget || 'n8n',
          customPayload: params.customPayload,
        });
        break;

      case 'NOTIFICATION':
        result = await AgentToolExecutor.toolSendMultichannelNotification({
          complaintId: targetComplaintId,
          channels: params.channels || ['WHATSAPP', 'EMAIL'],
          customMessage: params.customMessage,
        });
        break;

      default:
        return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      action,
      complaintId: targetComplaintId,
      result,
      recentLogs: AgentToolExecutor.getRecentLogs(10),
    });
  } catch (error: any) {
    console.error('Agent tool execution error:', error);
    return NextResponse.json(
      { error: error.message || 'Tool execution failed' },
      { status: 500 }
    );
  }
}
