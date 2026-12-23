/**
 * Normalizes voice/text input across Hinglish, Hindi, English, and Bengali.
 * Handles compound splitting, negation detection, and question-vs-command filtering.
 */

export function normalizeCommandText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[.,!?;:।]+$/g, '')
    .replace(/\s+/g, ' ');
}

const COMPOUND_SPLIT_REGEX =
  /\s*(?:\band then\b|\band also\b|\bthen\b|\balso\b|\band\b|\baur uske baad\b|\buske baad\b|\bsaath mein\b|\bsath mein\b|\baur\b|,\s*|\s*और\s*|\s*फिर\s*|\s*এবং\s*|\s*তারপর\s*)\s*/i;

export function splitCompoundCommand(raw: string): string[] {
  const normalized = normalizeCommandText(raw);
  if (!normalized) return [];
  const parts = normalized
    .split(COMPOUND_SPLIT_REGEX)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  return parts.length > 0 ? parts : [normalized];
}

const NEGATION_PATTERNS: RegExp[] = [
  /\bmat\b/i,
  /\bnahi\b/i,
  /\bnah\b/i,
  /\bnahin\b/i,
  /\bna\s+(?:lagao|lagana|karo|karna|badlo|badalna|switch|change|set|enable|activate)\b/i,
  /\bdon't\b/i,
  /\bdo not\b/i,
  /\bnot\b(?:\s+(?:change|switch|activate|enable|turn on|set|use|apply|put))?/i,
  /\bavoid\b/i,
  /\bnever\b/i,
  /\bno\s+(?:theme|voice|font|mode|hologram)\s+(?:change|switch)\b/i,
  /मत/i,
  /नहीं/i,
  /ना\s*(?:लगाना|करना|बदलना)/i,
  /করো না|করবেন না|লাগিও না/i,
];

export function isNegatedSegment(segment: string): boolean {
  const s = segment.trim();
  if (!s) return false;
  // Exceptions where "not" / "no" describes disabling something intentionally (e.g., "no animations" / "no sound effects")
  if (/\b(?:no sound effects|no animation|no japanese accent)\b/i.test(s)) {
    return false;
  }
  return NEGATION_PATTERNS.some((re) => re.test(s));
}

const QUESTION_PATTERNS: RegExp[] = [
  /\?$/,
  /\b(?:what is|what's|which|how to|how do|why|difference between|compare|explain|tell me about|list all|show options)\b/i,
  /\b(?:kya hai|kya hota|kya farak|farak kya|difference kya|kaunsa|kaunsi|kaun sa|kaun si|batao na difference|kaise change|available hain|kitne hain)\b/i,
  /\b(?:क्या है|क्या फर्क|कौनसा|कौनसी|कैसे बदलें)\b/i,
  /\b(?:কী|কি পার্থক্য|কোনটা|কীভাবে)\b/i,
];

/**
 * Distinguishes pure informational questions from executable commands.
 * Allows direct status queries like "kaunsa brain active hai?" to pass through as query actions.
 */
export function isInformationalQuestion(raw: string): boolean {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return false;

  // Explicit active-state status questions are handled as provider_status_query, not ignored
  if (
    /\b(?:kaunsa|kaun sa|which)\s+(?:brain|provider|model)\s+(?:active|running|chal|use)\b/i.test(trimmed) ||
    /\bwhich\s+ai\s+is\s+(?:active|running|responding)\b/i.test(trimmed) ||
    /\b(?:primary|secondary|backup)\s+brain\s+(?:status|ready|active)\b/i.test(trimmed)
  ) {
    return false;
  }

  // If sentence literally asks for difference/comparison/explanation, treat as question
  if (
    /\b(?:difference|farak|compare|explain|meaning|matlab|kya hai|kya hota|what is|which is better)\b/i.test(trimmed)
  ) {
    return true;
  }

  // If it ends with ? and has no imperative command verb, treat as question
  if (trimmed.endsWith('?')) {
    const hasImperative = /\b(?:change|switch|set|enable|disable|activate|turn on|turn off|lagao|laga do|karo|kar do|badlo|badal do|undo|reset)\b/i.test(trimmed);
    if (!hasImperative) return true;
  }

  return QUESTION_PATTERNS.some((re) => re.test(trimmed)) && !/\b(?:karo|kar do|lagao|laga do|badlo|switch|set|enable|disable|activate|turn on|turn off)\b/i.test(trimmed);
}
