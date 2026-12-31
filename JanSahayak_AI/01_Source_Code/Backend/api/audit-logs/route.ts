import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/server-auth';
import { SecurityGuard } from '@/lib/security';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = requireStaff(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const limit = Math.min(parseInt(searchParams.get('limit') || '50', 10), 200);
    const actorFilter = (searchParams.get('actor') || '').trim().toUpperCase();
    const agentFilter = (searchParams.get('agent') || '').trim().toUpperCase();
    const complaintIdFilter = (searchParams.get('complaintId') || '').trim();

    const auditWhere: any = {};
    if (actorFilter === 'AI_SYSTEM') {
      auditWhere.actor_type = 'AI_SYSTEM';
    } else if (actorFilter === 'HUMAN') {
      auditWhere.OR = [{ actor_type: null }, { actor_type: 'HUMAN' }];
    }
    if (agentFilter) {
      auditWhere.agent_name = agentFilter;
    }
    if (complaintIdFilter) {
      auditWhere.OR = [
        ...(auditWhere.OR || []),
        { complaint_id: complaintIdFilter },
        { entity_id: complaintIdFilter },
      ];
    }

    const eventWhere: any = {};
    if (actorFilter === 'AI_SYSTEM') {
      eventWhere.event_type = {
        in: [
          'RAG_CASE_MEMORY_RETRIEVED',
          'RAG_CASE_MEMORY_LINKED',
          'ROOT_INCIDENT_LINKED',
          'SLA_PREDICTIVE_ALERT',
          'TOOL_DATABASE_MUTATION',
          'TOOL_AUTONOMOUS_ASSIGNMENT',
          'MOCK_WEBHOOK_DISPATCHED',
          'EXTERNAL_WEBHOOK_DISPATCHED',
          'MULTICHANNEL_NOTIFICATION_DISPATCHED',
        ],
      };
    }
    if (complaintIdFilter) {
      eventWhere.complaint_id = complaintIdFilter;
    }

    const [auditLogs, agentEvents] = await Promise.all([
      prisma.auditLog.findMany({
        where: auditWhere,
        include: { user: { select: { name: true, role: true } } },
        orderBy: { created_at: 'desc' },
        take: limit,
      }),
      prisma.complaintEvent.findMany({
        where: eventWhere,
        include: { complaint: { select: { complaint_id: true, category: true, status: true } } },
        orderBy: { created_at: 'desc' },
        take: limit,
      }),
    ]);

    const canViewSensitive = SecurityGuard.canAccessSensitiveDetails(auth.user, true);
    // Approved privacy rule: mask ALL sensitive and identity-protected cases in logs, including for ADMIN.
    const sensitiveIds = new Set(
      (
        await prisma.complaint.findMany({
          where: { OR: [{ sensitive_flag: true }, { identity_protection_flag: true }] },
          select: { id: true, complaint_id: true },
        })
      ).flatMap((c) => [c.id, c.complaint_id])
    );

    const normalizedRecords = auditLogs.map((row) => {
      let parsed: any = {};
      try {
        parsed = row.new_values ? JSON.parse(row.new_values) : {};
      } catch {}
      const isSensitiveEntry =
        sensitiveIds.has(String(row.complaint_id || '')) ||
        sensitiveIds.has(String(row.entity_id || '')) ||
        sensitiveIds.has(String(parsed.complaint_id || '')) ||
        Boolean(parsed.sensitive) ||
        Boolean(parsed.identity_protection_required);
      return {
        id: row.id,
        actor: row.actor_type || parsed.actor || (row.user_id ? 'HUMAN' : 'SYSTEM'),
        agent_name: row.agent_name || parsed.agent || null,
        model: row.model_name || parsed.model || null,
        confidence: row.confidence ?? parsed.confidence ?? null,
        timestamp: row.created_at.toISOString(),
        reasoning: isSensitiveEntry ? '[REDACTED - PROTECTED]' : row.reasoning || parsed.reasoning || null,
        complaint_id: row.complaint_id || parsed.complaint_id || null,
        complaint_token: parsed.complaint_token || null,
        action: row.action,
        entity_type: row.entity_type,
        entity_id: row.entity_id,
        metadata: isSensitiveEntry ? { sensitive: true, redacted: true } : parsed,
      };
    });

    const redactedRawAuditLogs = canViewSensitive
      ? auditLogs.map((row) => {
          let parsed: any = {};
          try {
            parsed = row.new_values ? JSON.parse(row.new_values) : {};
          } catch {}
          const isSensitiveEntry =
            sensitiveIds.has(String(row.complaint_id || '')) ||
            sensitiveIds.has(String(row.entity_id || '')) ||
            sensitiveIds.has(String(parsed.complaint_id || '')) ||
            Boolean(parsed.sensitive) ||
            Boolean(parsed.identity_protection_required);
          return isSensitiveEntry
            ? {
                ...row,
                reasoning: '[REDACTED - PROTECTED]',
                old_values: row.old_values ? '[REDACTED - PROTECTED]' : null,
                new_values: JSON.stringify({ sensitive: true, redacted: true }),
              }
            : row;
        })
      : [];

    const visibleEvents = agentEvents.map((ev) =>
      sensitiveIds.has(String(ev.complaint_id || ''))
        ? {
            ...ev,
            description: '[REDACTED - PROTECTED]',
            payload_json: null,
            complaint: ev.complaint ? { ...ev.complaint, category: 'Restricted' } : ev.complaint,
          }
        : ev
    );

    return NextResponse.json({
      success: true,
      actor_filter: actorFilter || 'ALL',
      audit_logs: redactedRawAuditLogs,
      ai_system_records: actorFilter === 'AI_SYSTEM'
        ? normalizedRecords
        : normalizedRecords.filter((r) => r.actor === 'AI_SYSTEM'),
      records: normalizedRecords,
      agent_and_workflow_events: visibleEvents,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
