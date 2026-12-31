// JanSahayak AI - Langfuse Agent-to-Agent (A2A) Observability Tracer
// Traces parent/child agent handoffs into Langfuse (OpenTelemetry SDK v4+)
// while recording a redacted local A2A hop log and guarding whistleblower/sensitive PII.

import { startActiveObservation } from '@langfuse/tracing';
import { trace } from '@opentelemetry/api';
import { SecurityGuard } from '@/lib/security';

export type A2ARunType = 'agent' | 'chain' | 'llm' | 'retriever' | 'tool';

export interface A2ASpanOptions {
  traceName: string;
  runType?: A2ARunType;
  fromAgent?: string;
  toAgent?: string;
  correlationId?: string;
  complaintToken?: string;
  isSensitive?: boolean;
  metadata?: Record<string, unknown>;
}

export interface A2AHandoffRecord {
  id: string;
  correlationId: string;
  traceName: string;
  fromAgent: string;
  toAgent: string;
  runType: A2ARunType;
  status: 'SUCCESS' | 'ERROR';
  durationMs: number;
  sensitiveRedacted: boolean;
  langfuseEnabled: boolean;
  timestamp: string;
  error?: string;
}

const MAX_RECENT_HOPS = 60;
const recentHops: A2AHandoffRecord[] = [];

function isLangfuseConfigured(): boolean {
  return Boolean(process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY);
}

export function createCorrelationId(prefix = 'A2A'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}

/**
 * Redacts citizen identity & contact PII across ALL traced payloads (both string values via
 * SecurityGuard.redactPiiText and identity fields, with stricter masking on sensitive cases).
 */
function redactSensitivePayload(payload: unknown, isSensitive?: boolean): unknown {
  if (payload == null) return payload;
  if (typeof payload === 'string') {
    return SecurityGuard.redactPiiText(payload);
  }
  if (typeof payload !== 'object') return payload;
  try {
    const clone = JSON.parse(JSON.stringify(payload));
    const redactObject = (obj: any) => {
      if (!obj || typeof obj !== 'object') return;
      if (Array.isArray(obj)) {
        for (let i = 0; i < obj.length; i++) {
          if (typeof obj[i] === 'string') {
            obj[i] = SecurityGuard.redactPiiText(obj[i]);
          } else if (typeof obj[i] === 'object') {
            redactObject(obj[i]);
          }
        }
        return;
      }
      for (const key of Object.keys(obj)) {
        const lower = key.toLowerCase();
        if (
          lower.includes('phone') ||
          lower.includes('email') ||
          lower.includes('citizen_name') ||
          lower === 'full_name' ||
          lower === 'citizenid' ||
          lower === 'citizen_id'
        ) {
          obj[key] = '[REDACTED_SENSITIVE_PII]';
        } else if (isSensitive && (lower === 'description' || lower === 'original_text' || lower === 'location' || lower === 'location_text')) {
          obj[key] = '[REDACTED_SENSITIVE_CASE]';
        } else if (typeof obj[key] === 'string') {
          obj[key] = SecurityGuard.redactPiiText(obj[key]);
        } else if (typeof obj[key] === 'object') {
          redactObject(obj[key]);
        }
      }
    };
    redactObject(clone);
    return clone;
  } catch {
    return '[REDACTED_SENSITIVE_OBJECT]';
  }
}

function recordHop(hop: A2AHandoffRecord) {
  recentHops.unshift(hop);
  if (recentHops.length > MAX_RECENT_HOPS) {
    recentHops.length = MAX_RECENT_HOPS;
  }
}

function mapToLangfuseType(runType: A2ARunType): 'agent' | 'chain' | 'generation' | 'retriever' | 'tool' {
  if (runType === 'llm') return 'generation';
  return runType;
}

/**
 * Executes an agent invocation or inter-agent handoff inside nested Langfuse OpenTelemetry spans.
 * Falls back cleanly to local telemetry tracking when Langfuse API keys are not set.
 */
export async function traceAgentStep<TInput, TOutput>(
  opts: A2ASpanOptions,
  input: TInput,
  fn: (rawInput: TInput) => Promise<TOutput>
): Promise<TOutput> {
  const start = Date.now();
  const runType = opts.runType || 'chain';
  const correlationId = opts.correlationId || createCorrelationId();
  const fromAgent = opts.fromAgent || 'ORCHESTRATOR';
  const toAgent = opts.toAgent || opts.traceName;
  const langfuseOn = isLangfuseConfigured();
  const safeInput = redactSensitivePayload(input, opts.isSensitive);

  const sharedMetadata: Record<string, unknown> = {
    from_agent: fromAgent,
    to_agent: toAgent,
    correlation_id: correlationId,
    complaint_token: opts.complaintToken || null,
    sensitive_redacted: Boolean(opts.isSensitive),
    pii_masked: true,
    ...(redactSensitivePayload(opts.metadata || {}, opts.isSensitive) as Record<string, unknown>),
  };

  try {
    let output: TOutput;

    if (langfuseOn) {
      output = await startActiveObservation(
        opts.traceName,
        async (obs: any) => {
          obs.update?.({
            input: safeInput,
            metadata: sharedMetadata,
          });
          try {
            const res = await fn(input);
            obs.update?.({
              output: redactSensitivePayload(res, opts.isSensitive),
            });
            return res;
          } catch (err: any) {
            obs.update?.({
              level: 'ERROR',
              statusMessage: SecurityGuard.redactPiiText(err?.message || 'Agent step error'),
            });
            throw err;
          }
        },
        { asType: mapToLangfuseType(runType) } as any
      );
    } else {
      output = await fn(input);
    }

    recordHop({
      id: `hop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      correlationId,
      traceName: opts.traceName,
      fromAgent,
      toAgent,
      runType,
      status: 'SUCCESS',
      durationMs: Date.now() - start,
      sensitiveRedacted: Boolean(opts.isSensitive),
      langfuseEnabled: langfuseOn,
      timestamp: new Date().toISOString(),
    });

    return output;
  } catch (error: any) {
    recordHop({
      id: `hop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      correlationId,
      traceName: opts.traceName,
      fromAgent,
      toAgent,
      runType,
      status: 'ERROR',
      durationMs: Date.now() - start,
      sensitiveRedacted: Boolean(opts.isSensitive),
      langfuseEnabled: langfuseOn,
      timestamp: new Date().toISOString(),
      error: error?.message || String(error),
    });
    throw error;
  }
}

/** Flushes active OpenTelemetry spans so Langfuse receives traces promptly on short requests. */
export async function flushAgentTraces(): Promise<void> {
  if (!isLangfuseConfigured()) return;
  try {
    const provider = trace.getTracerProvider() as any;
    const delegate = typeof provider?.getDelegate === 'function' ? provider.getDelegate() : provider;
    if (typeof delegate?.forceFlush === 'function') {
      await delegate.forceFlush();
    }
  } catch {
    // Non-fatal flush guard
  }
}

export function getObservabilityStatus() {
  return {
    langfuse: {
      configured: isLangfuseConfigured(),
      baseUrl: process.env.LANGFUSE_BASE_URL || 'https://cloud.langfuse.com',
      envKeysRequired: ['LANGFUSE_PUBLIC_KEY', 'LANGFUSE_SECRET_KEY'],
    },
    recentHopsCount: recentHops.length,
    recentHops: recentHops.slice(0, 25),
  };
}
