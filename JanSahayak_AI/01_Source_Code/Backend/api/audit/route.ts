import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireMutableStaff, requireStaff } from '@/lib/server-auth';
import { SecurityGuard } from '@/lib/security';

function computeHash(prev: string, payload: string): string {
  return crypto.createHash('sha256').update(`${prev}|${payload}`).digest('hex');
}

export async function GET(req: NextRequest) {
  try {
    const auth = requireStaff(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const limit = parseInt(searchParams.get('limit') || '300', 10);
    const actorFilter = (searchParams.get('actor') || '').trim().toUpperCase();

    const where: any = {};
    if (actorFilter === 'AI_SYSTEM') {
      where.actor_type = 'AI_SYSTEM';
    } else if (actorFilter === 'HUMAN') {
      where.OR = [{ actor_type: null }, { actor_type: 'HUMAN' }];
    }

    const logs = await prisma.auditLog.findMany({
      where,
      include: { user: { select: { name: true, role: true } } },
      orderBy: { created_at: 'asc' },
      take: limit,
    });

    // Approved privacy rule: mask ALL sensitive and identity-protected cases in logs, including for ADMIN.
    const sensitiveIds = new Set(
      (
        await prisma.complaint.findMany({
          where: { OR: [{ sensitive_flag: true }, { identity_protection_flag: true }] },
          select: { id: true, complaint_id: true },
        })
      ).flatMap((c) => [c.id, c.complaint_id])
    );

    let prevHash = '0000000000000000000000000000000000000000000000000000000000000000';
    const chained = logs.map((l, idx) => {
      let parsed: any = {};
      try {
        parsed = l.new_values ? JSON.parse(l.new_values) : {};
      } catch {
        parsed = { details: l.new_values };
      }
      const isAiSystem = l.actor_type === 'AI_SYSTEM' || parsed.actor === 'AI_SYSTEM';
      const actorName = isAiSystem ? 'AI_SYSTEM' : (parsed.actor_name || l.user?.name || 'Municipal System');
      const actorRole = isAiSystem ? (l.agent_name || parsed.agent || 'AI_SYSTEM') : (parsed.actor_role || l.user?.role || 'ADMIN');
      const isSensitiveEntry =
        sensitiveIds.has(String(l.complaint_id || '')) ||
        sensitiveIds.has(String(l.entity_id || '')) ||
        sensitiveIds.has(String(parsed.complaint_id || '')) ||
        Boolean(parsed.sensitive) ||
        Boolean(parsed.identity_protection_required);
      const rawDetails = l.reasoning || parsed.reasoning || parsed.details || parsed.reason || l.new_values || l.action;
      const rawReasoning = l.reasoning || parsed.reasoning || null;
      const details = isSensitiveEntry ? '[REDACTED - PROTECTED]' : String(rawDetails);
      const reasoning = isSensitiveEntry ? '[REDACTED - PROTECTED]' : rawReasoning;
      const safeActorName =
        isSensitiveEntry && String(actorRole).toUpperCase() === 'CITIZEN' ? 'Protected identity' : actorName;
      const hash = computeHash(prevHash, `${l.id}:${l.action}:${l.entity_id}:${l.created_at.toISOString()}`);
      const row = {
        id: idx + 1,
        entity: l.entity_type,
        entity_id: l.entity_id || '—',
        action: l.action,
        actor_name: safeActorName,
        actor_role: String(actorRole).toLowerCase(),
        actor_type: isAiSystem ? 'AI_SYSTEM' : (l.actor_type || 'HUMAN'),
        agent_name: l.agent_name || parsed.agent || null,
        model_name: l.model_name || parsed.model || null,
        confidence: l.confidence ?? parsed.confidence ?? null,
        reasoning,
        complaint_id: l.complaint_id || parsed.complaint_id || null,
        details,
        ip_hint: isAiSystem ? 'AI_SYSTEM Runtime' : (l.ip_address || '10.24.0.14 (ULB Intranet)'),
        prev_hash: prevHash,
        hash,
        created_at: l.created_at.toISOString(),
      };
      prevHash = hash;
      return row;
    });

    return NextResponse.json(chained.reverse());
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireMutableStaff(req);
    if ('response' in auth) return auth.response;

    const b = await req.json();

    const created = await prisma.auditLog.create({
      data: {
        user_id: auth.user.id,
        action: b.action || 'CONSOLE_ACTION',
        entity_type: b.entity || 'grievance',
        entity_id: String(b.entity_id || ''),
        new_values: JSON.stringify({
          actor_name: auth.user.name,
          actor_role: auth.user.role,
          details: b.details || '',
        }),
        ip_address: '10.24.0.14',
      },
    });

    return NextResponse.json({ ok: true, id: created.id }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
