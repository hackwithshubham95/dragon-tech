// JanSahayak AI - AI_SYSTEM Audit Logger (T3)
// Single shared helper recording every AI or autonomous agent action in AuditLog
// with actor "AI_SYSTEM", honest model name, confidence, timestamp, PII-redacted reasoning, and complaint link.

import { prisma } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';

export type AiAuditAgentName =
  | 'INTAKE_AGENT'
  | 'POLICY_AGENT'
  | 'RAG_AGENT'
  | 'DUPLICATE_AGENT'
  | 'SLA_AGENT'
  | 'TOOL_ASSIGNMENT'
  | 'TOOL_WEBHOOK'
  | 'TOOL_NOTIFICATION'
  | 'AUTO_RESOLVE_AGENT';

export interface AiSystemAuditInput {
  action: string;
  agent: AiAuditAgentName | string;
  model: string;
  deterministic?: boolean;
  confidence?: number | null;
  reasoning: string;
  complaintId?: string | null;
  complaintToken?: string | null;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  isProtected?: boolean;
  timestamp?: Date;
  tx?: any;
}

export const DETERMINISTIC_RULES_MODEL = 'deterministic-rules-v1';

/**
 * Ensures deterministic workflow steps never falsely claim a generative Gemini model name.
 */
export function resolveHonestAuditModel(model: string | undefined | null, deterministic?: boolean): string {
  const trimmed = (model || '').trim();
  if (deterministic) {
    if (!trimmed || /gemini/i.test(trimmed)) {
      return DETERMINISTIC_RULES_MODEL;
    }
    return trimmed;
  }
  return trimmed || DETERMINISTIC_RULES_MODEL;
}

export function sanitizeAuditReasoning(rawReasoning: string): string {
  const cleaned = SecurityGuard.redactPiiText(SecurityGuard.sanitizeCivicText(rawReasoning || ''));
  return cleaned.slice(0, 600);
}

function sanitizeMetadata(meta?: Record<string, unknown>, isProtected = false): Record<string, unknown> {
  if (!meta) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (typeof v === 'string') {
      if (isProtected && /text|description|remark|comment|finding|recommendation|reason|location|address|name|citizen|email|phone/i.test(k)) {
        out[k] = '[REDACTED - PROTECTED]';
      } else {
        out[k] = SecurityGuard.redactPiiText(v);
      }
    } else {
      out[k] = v;
    }
  }
  return out;
}

export async function recordAiSystemAudit(input: AiSystemAuditInput) {
  const ts = input.timestamp || new Date();
  const safeModel = resolveHonestAuditModel(input.model, input.deterministic);
  const normalizedConfidence =
    typeof input.confidence === 'number' && !Number.isNaN(input.confidence)
      ? Math.max(0, Math.min(1, Number(input.confidence.toFixed(4))))
      : null;
  const cleanReasoning = input.isProtected
    ? '[REDACTED - PROTECTED]'
    : sanitizeAuditReasoning(input.reasoning);
  const safeMeta = sanitizeMetadata(input.metadata, Boolean(input.isProtected));
  const entityType = input.entityType || (input.complaintId ? 'Complaint' : 'AIWorkflow');
  const entityId = input.entityId || input.complaintId || input.complaintToken || String(input.agent);

  const structuredPayload = {
    actor: 'AI_SYSTEM',
    agent: input.agent,
    model: safeModel,
    confidence: normalizedConfidence,
    timestamp: ts.toISOString(),
    reasoning: cleanReasoning,
    complaint_id: input.complaintId || null,
    complaint_token: input.complaintToken || null,
    ...safeMeta,
  };

  const client = input.tx || prisma;
  try {
    return await client.auditLog.create({
      data: {
        user_id: null,
        actor_type: 'AI_SYSTEM',
        agent_name: String(input.agent),
        model_name: safeModel,
        confidence: normalizedConfidence,
        reasoning: cleanReasoning,
        complaint_id: input.complaintId || null,
        action: input.action,
        entity_type: entityType,
        entity_id: entityId,
        new_values: JSON.stringify(structuredPayload),
        created_at: ts,
      },
    });
  } catch (err: any) {
    console.warn(`[AI_SYSTEM_AUDIT_WARN] Failed to persist ${input.action}:`, err?.message || err);
    return null;
  }
}
