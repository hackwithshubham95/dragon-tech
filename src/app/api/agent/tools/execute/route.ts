import { NextRequest, NextResponse } from 'next/server';
import { AgentToolExecutor } from '@/lib/services/agent-tool-executor';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { createCorrelationId, flushAgentTraces, traceAgentStep } from '@/lib/observability/agent-tracer';

export async function POST(req: NextRequest) {
  try {
    const sessionUser = getAuthenticatedUser(req);
    if (!sessionUser || sessionUser.role === 'CITIZEN') {
      return NextResponse.json(
        {
          error:
            'Authorization required: Citizens cannot invoke autonomous backend tools. Switch to a Municipal Staff or Admin role.',
        },
        { status: sessionUser ? 403 : 401 }
      );
    }

    const body = await req.json();
    const { action, complaintId, params = {} } = body;

    let targetComplaintId = complaintId;
    if (!targetComplaintId) {
      // Pick the latest non-closed routine complaint for 1-click evaluator convenience
      const latest =
        (await prisma.complaint.findFirst({
          where: { status: { in: ['REGISTERED', 'TRIAGED', 'ASSIGNED'] }, sensitive_flag: false },
          orderBy: { created_at: 'desc' },
        })) ||
        (await prisma.complaint.findFirst({
          orderBy: { created_at: 'desc' },
        }));
      targetComplaintId = latest?.complaint_id || latest?.id;
    }

    if (!targetComplaintId) {
      return NextResponse.json(
        { error: 'No complaint found to execute tool actions against.' },
        { status: 400 }
      );
    }

    const correlationId = createCorrelationId('TOOLS');
    let result: any = null;

    switch (action) {
      case 'RUN_PIPELINE':
        result = await traceAgentStep(
          {
            traceName: 'Agent06_AutonomousBackendPipeline',
            runType: 'tool',
            fromAgent: 'AGENTS_HUB',
            toAgent: 'AGENT_06',
            correlationId,
            complaintToken: targetComplaintId,
          },
          { targetComplaintId, params },
          () => AgentToolExecutor.executeAutonomousBackendPipeline(targetComplaintId)
        );
        break;

      case 'UPDATE_DB':
        result = await traceAgentStep(
          {
            traceName: 'Agent06_ToolUpdateDatabaseState',
            runType: 'tool',
            fromAgent: 'AGENTS_HUB',
            toAgent: 'AGENT_06_DB',
            correlationId,
            complaintToken: targetComplaintId,
          },
          { targetComplaintId, toStatus: params.toStatus || 'TRIAGED' },
          () =>
            AgentToolExecutor.toolUpdateDatabaseState({
              complaintId: targetComplaintId,
              toStatus: params.toStatus || 'TRIAGED',
              remarks: params.remarks,
              actorId: sessionUser.id,
              actorRole: sessionUser.role,
            })
        );
        break;

      case 'ASSIGN':
        result = await traceAgentStep(
          {
            traceName: 'Agent06_ToolAutonomousAssignment',
            runType: 'tool',
            fromAgent: 'AGENTS_HUB',
            toAgent: 'AGENT_06_ASSIGN',
            correlationId,
            complaintToken: targetComplaintId,
          },
          { targetComplaintId, params },
          () =>
            AgentToolExecutor.toolAutonomousAssignment({
              complaintId: targetComplaintId,
              targetDepartmentId: params.targetDepartmentId,
              targetOfficerId: params.targetOfficerId,
              actorId: sessionUser.id,
              actorRole: sessionUser.role,
              reassign: Boolean(params.reassign),
            })
        );
        break;

      case 'WEBHOOK':
        result = await traceAgentStep(
          {
            traceName: 'Agent06_ToolDispatchWebhook',
            runType: 'tool',
            fromAgent: 'AGENTS_HUB',
            toAgent: 'AGENT_06_WEBHOOK',
            correlationId,
            complaintToken: targetComplaintId,
          },
          { targetComplaintId, webhookTarget: params.webhookTarget || 'n8n' },
          () =>
            AgentToolExecutor.toolDispatchWebhook({
              complaintId: targetComplaintId,
              eventType: params.eventType,
              webhookTarget: params.webhookTarget || 'n8n',
              idempotencyKey: params.idempotencyKey,
              simulateFailure: Boolean(params.simulateFailure),
              customPayload: params.customPayload,
            })
        );
        break;

      case 'NOTIFICATION':
        result = await traceAgentStep(
          {
            traceName: 'Agent06_ToolSendNotification',
            runType: 'tool',
            fromAgent: 'AGENTS_HUB',
            toAgent: 'AGENT_06_NOTIFY',
            correlationId,
            complaintToken: targetComplaintId,
          },
          { targetComplaintId, channels: params.channels || ['WHATSAPP', 'EMAIL'] },
          () =>
            AgentToolExecutor.toolSendMultichannelNotification({
              complaintId: targetComplaintId,
              channels: params.channels || ['WHATSAPP', 'EMAIL'],
              eventType: params.eventType || 'COMPLAINT_REGISTRATION',
              language: params.language,
              customMessage: params.customMessage,
              idempotencyKey: params.idempotencyKey,
              simulateFailure: Boolean(params.simulateFailure),
            })
        );
        break;

      default:
        return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
    }

    const recentLogs = await AgentToolExecutor.getRecentLogs(15);

    const isSuccess = result && 'success' in result ? result.success !== false : true;
    return NextResponse.json({
      success: isSuccess,
      trace_id: correlationId,
      action,
      complaintId: targetComplaintId,
      result,
      recentLogs,
      error: result && 'error' in result ? result.error : undefined,
    });
  } catch (error: any) {
    console.error('Agent tool execution error:', error);
    return NextResponse.json(
      { error: error.message || 'Tool execution failed' },
      { status: 500 }
    );
  } finally {
    await flushAgentTraces();
  }
}
