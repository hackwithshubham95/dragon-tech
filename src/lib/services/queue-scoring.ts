// JanSahayak AI - Officer Queue Sentiment & Priority Scoring Helpers (T9)
// Priority Formula: 100 x (0.40 x severity + 0.35 x urgency + 0.25 x affected_population_factor)
// Each factor is normalized to [0, 1].
// Submission count, duplicate count, and upvotes are STRICTLY excluded from priority scoring.

export type SentimentClass =
  | 'DISTRESS_URGENT'
  | 'FRUSTRATED_NEGATIVE'
  | 'NEUTRAL_REPORTING'
  | 'CONSTRUCTIVE_POSITIVE';

export interface SentimentResult {
  sentiment: SentimentClass;
  sentiment_source: 'LIVE_AI_MODEL' | 'DETERMINISTIC_LEXICON';
}

export interface PriorityScoreBreakdown {
  score: number;
  severity: number;
  urgency: number;
  affected_population_factor: number;
  weights: {
    severity: 0.4;
    urgency: 0.35;
    affected_population: 0.25;
  };
  formula: string;
  inputs_display: string;
  excluded_factors_note: string;
}

const DISTRESS_REGEX =
  /emergency|danger|hazard|life\s*threat|spark|electrocution|collapse|assault|harassment|molest|violence|threat|flood|child|जीव धोक्यात|छेडछाड|धमकी|अपघात|आग|धोका|खतरा|हादसा|छेड़छाड़|जान को खतरा|करंट/i;

const FRUSTRATED_REGEX =
  /broken|pothole|stinking|pathetic|worst|angry|frustrated|multiple times|still pending|ignored|dirty|contaminated|overflow|leak|delay|corruption|bribe|त्रास|अजूनही नाही|वारंवार|घाण|दुर्गंधी|लाच|तुंब|फुट|परेशान|गंदा|बदबूदार|नहीं हुआ|लापरवाही/i;

const POSITIVE_REGEX =
  /please|kindly|request|thank|appreciate|grateful|विनंती|कृपया|आभार|धन्यवाद|कृपया|अनुरोध/i;

export function normalizeSentimentValue(raw?: string | null): SentimentClass | null {
  if (!raw) return null;
  const v = raw.trim().toUpperCase();
  if (v === 'DISTRESS_URGENT' || v === 'DISTRESS' || v === 'URGENT_DISTRESS') return 'DISTRESS_URGENT';
  if (v === 'FRUSTRATED_NEGATIVE' || v === 'NEGATIVE' || v === 'FRUSTRATED') return 'FRUSTRATED_NEGATIVE';
  if (v === 'NEUTRAL_REPORTING' || v === 'NEUTRAL') return 'NEUTRAL_REPORTING';
  if (v === 'CONSTRUCTIVE_POSITIVE' || v === 'POSITIVE' || v === 'POLITE') return 'CONSTRUCTIVE_POSITIVE';
  return null;
}

export function computeDeterministicSentiment(
  text?: string | null,
  urgency?: string | null,
  sensitiveFlag?: boolean
): SentimentResult {
  const clean = (text || '').trim();
  const urg = (urgency || '').toUpperCase();

  if (sensitiveFlag || urg === 'EMERGENCY' || DISTRESS_REGEX.test(clean)) {
    return { sentiment: 'DISTRESS_URGENT', sentiment_source: 'DETERMINISTIC_LEXICON' };
  }
  if (FRUSTRATED_REGEX.test(clean) || urg === 'HIGH') {
    return { sentiment: 'FRUSTRATED_NEGATIVE', sentiment_source: 'DETERMINISTIC_LEXICON' };
  }
  if (POSITIVE_REGEX.test(clean)) {
    return { sentiment: 'CONSTRUCTIVE_POSITIVE', sentiment_source: 'DETERMINISTIC_LEXICON' };
  }
  return { sentiment: 'NEUTRAL_REPORTING', sentiment_source: 'DETERMINISTIC_LEXICON' };
}

function normalizeSeverityFactor(input: {
  severity?: string | null;
  priority?: string | null;
  sensitiveFlag?: boolean;
  publicSafetyFlag?: boolean;
  text?: string | null;
}): number {
  const sevMap: Record<string, number> = {
    CRITICAL: 1.0,
    SEVERE: 0.95,
    HIGH: 0.78,
    MEDIUM: 0.5,
    LOW: 0.25,
  };
  const explicitSev = (input.severity || '').trim().toUpperCase();
  const prioKey = (input.priority || '').trim().toUpperCase();
  let val = sevMap[explicitSev] ?? sevMap[prioKey] ?? 0.5;

  if (input.sensitiveFlag || input.publicSafetyFlag || DISTRESS_REGEX.test(input.text || '')) {
    val = Math.min(1.0, Math.max(val, 0.75) + 0.15);
  }
  return Number(Math.max(0, Math.min(1, val)).toFixed(2));
}

function normalizeUrgencyFactor(urgency?: string | null, priority?: string | null): number {
  const u = (urgency || priority || '').trim().toUpperCase();
  if (u === 'EMERGENCY' || u === 'CRITICAL') return 1.0;
  if (u === 'HIGH') return 0.75;
  if (u === 'MEDIUM') return 0.5;
  if (u === 'LOW') return 0.25;
  return 0.5;
}

export function normalizeAffectedPopulationFactor(affectedPopulation?: string | null, description?: string | null): number {
  const raw = `${affectedPopulation || ''} ${description || ''}`.trim();
  if (!raw) return 0.35;

  const numMatch = raw.match(/\b(\d{2,6})\s*(?:\+|residents|families|people|citizens|households|students|commuters|लोका|कुटुंब|नागरिक|परिवार|लोग)?/i);
  if (numMatch) {
    const count = Number(numMatch[1]);
    if (!Number.isNaN(count) && count > 0) {
      // Logarithmic saturation from 10 people (~0.35) up to 2000+ people (1.0)
      if (count >= 2000) return 1.0;
      if (count >= 1000) return 0.9;
      if (count >= 500) return 0.8;
      if (count >= 200) return 0.7;
      if (count >= 50) return 0.55;
      if (count >= 10) return 0.4;
      return 0.25;
    }
  }

  const lower = raw.toLowerCase();
  if (/entire\s*(city|ward|town|village)|whole\s*ward|multiple\s*wards|hundreds|thousands|सर्व प्रभाग|संपूर्ण प्रभाग|संपूर्ण शहर|पूरा वार्ड|सभी लोग/.test(lower)) {
    return 0.9;
  }
  if (/locality|colony|neighborhood|neighbourhood|street|market|school|hospital|highway|junction|ward\s*residents|परिसर|वस्ती|शाळा|रुग्णालय|चौक|रस्ता|कॉलोनी|मोहल्ला|बाजार/.test(lower)) {
    return 0.65;
  }
  if (/building|apartment|society|block|lane|गल्ली|इमारत|सोसायटी|अपार्टमेंट/.test(lower)) {
    return 0.45;
  }
  if (/single|individual|my\s*house|household|family|one\s*home|माझ्या घर|वैयक्तिक|मेरा घर|व्यक्तिगत/.test(lower)) {
    return 0.25;
  }
  return 0.4;
}

/**
 * Computes transparent Officer Queue Priority Score in [0, 100]:
 *   100 * (0.40 * severity + 0.35 * urgency + 0.25 * affected_population_factor)
 * Duplicates, upvotes, and total report counts are explicitly ignored.
 */
export function computeOfficerPriorityScore(input: {
  priority?: string | null;
  urgency?: string | null;
  severity?: string | null;
  sensitiveFlag?: boolean;
  publicSafetyFlag?: boolean;
  affectedPopulation?: string | null;
  description?: string | null;
}): PriorityScoreBreakdown {
  const severity = normalizeSeverityFactor({
    severity: input.severity,
    priority: input.priority,
    sensitiveFlag: input.sensitiveFlag,
    publicSafetyFlag: input.publicSafetyFlag,
    text: input.description,
  });
  const urgency = normalizeUrgencyFactor(input.urgency, input.priority);
  const affected_population_factor = normalizeAffectedPopulationFactor(
    input.affectedPopulation,
    input.description
  );

  const score = Number((100 * (0.4 * severity + 0.35 * urgency + 0.25 * affected_population_factor)).toFixed(1));

  return {
    score,
    severity,
    urgency,
    affected_population_factor,
    weights: {
      severity: 0.4,
      urgency: 0.35,
      affected_population: 0.25,
    },
    formula: '100 x (0.40 x severity + 0.35 x urgency + 0.25 x affected_population)',
    inputs_display: `Sev ${severity.toFixed(2)} | Urg ${urgency.toFixed(2)} | Pop ${affected_population_factor.toFixed(2)}`,
    excluded_factors_note: 'Submission count & upvotes excluded',
  };
}
