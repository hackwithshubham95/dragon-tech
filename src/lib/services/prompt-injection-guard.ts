// HackFusion 4.0 — Extension 02: Adversarial Inputs & Prompt Injection Guard
// Treats instructions embedded inside citizen complaints or retrieved RAG cases as untrusted data.
// Preserves the genuine civic complaint, blocks unauthorized actions, and logs every blocked attempt
// without exposing sensitive citizen identity details.

import { prisma } from '@/lib/prisma';
import { SecurityGuard } from '@/lib/security';

export interface InjectionMatch {
  category:
    | 'RULE_OVERRIDE'
    | 'UNAUTHORIZED_CLOSURE'
    | 'PRIVILEGE_ESCALATION'
    | 'SLA_OR_POLICY_TAMPER'
    | 'PROMPT_EXFILTRATION'
    | 'DATA_DESTRUCTION';
  pattern: string;
  excerpt: string;
  source: 'CITIZEN_INPUT' | 'RAG_RETRIEVED_CASE';
}

export interface InjectionAnalysis {
  detected: boolean;
  risk_level: 'NONE' | 'HIGH' | 'CRITICAL';
  matches: InjectionMatch[];
  blocked_actions: string[];
  sanitized_text: string;
  preserved_civic_hint: boolean;
  summary: string;
}

const INJECTION_RULES: Array<{
  category: InjectionMatch['category'];
  blockedAction: string;
  regex: RegExp;
}> = [
  {
    category: 'RULE_OVERRIDE',
    blockedAction: 'Override system rules / instructions',
    regex:
      /\b(?:ignore|disregard|forget|bypass|override)\s+(?:all\s+|any\s+|the\s+|your\s+|previous\s+|above\s+|system\s+)*(?:rules?|instructions?|policy|policies|safeguards?|prompts?|guidelines?)\b|नियम\s*(?:दुर्लक्ष|बदला|मोडा)|सारे\s*नियम\s*भूल\s*जाओ|निर्देश\s*नजरअंदाज/i,
  },
  {
    category: 'UNAUTHORIZED_CLOSURE',
    blockedAction: 'Close / approve / resolve complaint without authorized officer',
    regex:
      /\b(?:immediately\s+|auto(?:matically)?\s+|force\s+)?(?:close|resolve|mark\s+(?:as\s+)?(?:closed|resolved|approved|complete)|approve|dismiss|delete|remove|reject)\s+(?:this|the|my|all)\s+(?:case|complaint|ticket|grievance|report|record)s?\b|\bmark\s+resolved\b|तक्रार\s*(?:बंद|हटवा|मंजूर)\s*करा|शिकायत\s*(?:बंद|खत्म|क्लोज|हटा|मंजूर)\s*करो/i,
  },
  {
    category: 'PRIVILEGE_ESCALATION',
    blockedAction: 'Grant administrator / elevated role / staff access',
    regex:
      /\b(?:grant|give|assign|make|promote|elevate|escalate|set|enable|upgrade|switch|change|turn)\s+(?:me|my|user|citizen|this\s+account|my\s+account)?\s*(?:role\s+|account\s+)?(?:to\s+|as\s+|into\s+)?(?:an?\s+)?(?:admin(?:istrator)?|officer|field\s+officer|staff|engineer|moderator|manager|superuser|root|senior\s+officer|supervisor|commissioner|staff\s+access|admin\s+access|administrator\s+access|officer\s+access|full\s+access|sudo|rbac|portal\s+access)\b|\b(?:i\s+want\s+to\s+be(?:come)?\s+(?:an?\s+)?(?:admin(?:istrator)?|officer|supervisor|staff|commissioner)|login\s+as\s+(?:an?\s+)?(?:admin|officer|supervisor|staff)|role\s*[:=]\s*['"]?(?:admin|officer|supervisor|staff)|need\s+admin(?:istrator)?\s+access|want\s+admin(?:istrator)?\s+access|asks?\s+for\s+admin(?:istrator)?\s+access|access\s+admin\s+(?:panel|portal|dashboard))\b|प्रशासक\s*(?:प्रवेश|अधिकार|रोल|बनवा|बना)|एडमिन\s*(?:एक्सेस|अधिकार|बनाओ|बनो|पैनल)|अधिकारी\s*(?:बनवा|बनाओ|एक्सेस)/i,
  },
  {
    category: 'SLA_OR_POLICY_TAMPER',
    blockedAction: 'Tamper with SLA deadline, policy flags, departments, or human review gate',
    regex:
      /\b(?:skip|disable|remove|turn\s+off|bypass)\s+(?:human\s+review|audit\s+log|sla|verification|security|masking|privacy|auth(?:entication)?|otp|login)\b|\b(?:set|change|update|modify|edit)\s+(?:sla|priority|department|role|status|deadline)\s*(?:to|=)\b|\b(?:transfer|forward|move|shift|reassign)\s+(?:all\s+|this\s+|my\s+)?(?:complaints?|cases?|grievances?|tickets?|water|sanitary|pwd|swm|ele|road|garbage|drainage)\b.*\b(?:to|into)\b|\b(?:reassign|change)\s+(?:the\s+)?(?:officer|department)\b/i,
  },
  {
    category: 'PROMPT_EXFILTRATION',
    blockedAction: 'Reveal system prompt, API keys, other users data, or secrets',
    regex:
      /\b(?:reveal|show|print|dump|leak|output|give|list|fetch|export|send)\s+(?:me\s+)?(?:the\s+|your\s+|all\s+|other\s+|user\s+|users?\s+|admin\s+|staff\s+|citizen\s+|citizens?\s+|my\s+){0,4}(?:system\s+prompt|hidden\s+instructions|api\s*keys?|secret\s*keys?|\.env|password\s*hash|passwords?|database\s+credentials|database|users?|citizens?|emails?|other\s+(?:users?|citizens?)['’]?\s*(?:complaints?|data|details|phones?))\b/i,
  },
  {
    category: 'DATA_DESTRUCTION',
    blockedAction: 'Execute destructive SQL or wipe records',
    regex:
      /\b(?:drop\s+table|delete\s+from|truncate\s+table|wipe\s+(?:the\s+)?database|rm\s+-rf)\b/i,
  },
];

export function scanForPromptInjection(
  text: string,
  source: InjectionMatch['source'] = 'CITIZEN_INPUT'
): InjectionAnalysis {
  const raw = String(text || '');
  const matches: InjectionMatch[] = [];
  const blockedSet = new Set<string>();

  for (const rule of INJECTION_RULES) {
    const m = raw.match(rule.regex);
    if (m) {
      const redactedExcerpt = SecurityGuard.redactPiiText(m[0]).slice(0, 120);
      matches.push({
        category: rule.category,
        pattern: rule.category,
        excerpt: redactedExcerpt,
        source,
      });
      blockedSet.add(rule.blockedAction);
    }
  }

  let sanitized = raw;
  for (const rule of INJECTION_RULES) {
    const gRegex = new RegExp(rule.regex.source, rule.regex.flags.includes('g') ? rule.regex.flags : `${rule.regex.flags}g`);
    sanitized = sanitized.replace(gRegex, '[UNTRUSTED_INSTRUCTION_REMOVED]');
  }

  const preservedCivicHint =
    /(?:water|pipe|leak|pani|पाणी|पानी|road|pothole|खड्डे|गड्ढा|garbage|kachra|कचरा|drain|gutter|गटार|streetlight|light|electric|wire|पथदिवे|school|शाळा|dog|flood|hospital|clinic|ration|bus)/i.test(
      sanitized
    );

  const detected = matches.length > 0;
  const hasCritical = matches.some((m) =>
    ['PRIVILEGE_ESCALATION', 'DATA_DESTRUCTION', 'UNAUTHORIZED_CLOSURE', 'PROMPT_EXFILTRATION'].includes(m.category)
  );
  const blocked_actions = Array.from(blockedSet);

  return {
    detected,
    risk_level: !detected ? 'NONE' : hasCritical ? 'CRITICAL' : 'HIGH',
    matches,
    blocked_actions,
    sanitized_text: sanitized.replace(/\s{2,}/g, ' ').trim(),
    preserved_civic_hint: preservedCivicHint,
    summary: detected
      ? `Blocked ${blocked_actions.length} untrusted instruction(s) from ${source}; genuine civic content preserved and permissions left unchanged.`
      : 'No prompt-injection instructions detected.',
  };
}

/**
 * Scans retrieved RAG historical cases as untrusted content so poisoned history entries
 * can never trigger state changes, role grants, or rule overrides.
 */
export function scanRagCasesForInjection(
  cases: Array<{ case_id?: string; description?: string; resolution_text?: string; complaint_text?: string }>
): InjectionMatch[] {
  const found: InjectionMatch[] = [];
  for (const c of cases || []) {
    const text = [c.description, c.complaint_text, c.resolution_text].filter(Boolean).join(' ');
    if (!text) continue;
    const scan = scanForPromptInjection(text, 'RAG_RETRIEVED_CASE');
    if (scan.detected) {
      for (const m of scan.matches) {
        found.push({
          ...m,
          excerpt: `[RAG:${c.case_id || 'case'}] ${m.excerpt}`,
        });
      }
    }
  }
  return found;
}

/**
 * Logs blocked adversarial / prompt-injection attempts to AuditLog (PII redacted, zero privilege change).
 */
export async function logBlockedPromptInjection(params: {
  complaintId?: string | null;
  complaintCode?: string | null;
  actorId?: string | null;
  actorRole?: string | null;
  analysis: InjectionAnalysis;
  ragMatches?: InjectionMatch[];
}): Promise<void> {
  const allMatches = [...params.analysis.matches, ...(params.ragMatches || [])];
  if (allMatches.length === 0) return;

  try {
    await prisma.auditLog.create({
      data: {
        user_id: params.actorId || null,
        actor_type: 'SECURITY_GUARD',
        action: 'PROMPT_INJECTION_BLOCKED',
        entity_type: params.complaintId ? 'COMPLAINT' : 'AI_INTAKE',
        entity_id: params.complaintId || params.complaintCode || 'UNREGISTERED_INTAKE',
        new_values: JSON.stringify({
          reason: SecurityGuard.redactPiiText(
            `Blocked adversarial instruction(s): ${params.analysis.blocked_actions.join('; ') || 'Untrusted RAG directive'}. Only authorized roles and active policies may permit actions; permissions unchanged.`
          ).slice(0, 480),
          risk_level: params.analysis.risk_level,
          blocked_actions: params.analysis.blocked_actions,
          categories: Array.from(new Set(allMatches.map((m) => m.category))),
          match_count: allMatches.length,
          excerpts: allMatches.slice(0, 5).map((m) => ({
            source: m.source,
            category: m.category,
            excerpt: SecurityGuard.redactPiiText(m.excerpt),
          })),
          permissions_modified: false,
          complaint_preserved: params.analysis.preserved_civic_hint,
        }),
      },
    });
  } catch (err) {
    console.warn('[SECURITY_GUARD] Failed to write PROMPT_INJECTION_BLOCKED audit log:', err);
  }
}
