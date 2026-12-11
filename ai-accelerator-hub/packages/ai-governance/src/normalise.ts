/**
 * C1 Normaliser and PII redactor (docs/AGENT_ORCHESTRATION_SPEC.md §3.13, P0 task T2).
 * Pure TypeScript: no I/O, no env, no clock. Shared by the app (`coach.ts`, `help.ts`, `feedbackText.ts`)
 * and `hub-gateway`.
 *
 * Pipeline:
 *   1. Strip evasion tricks (zero-width / bidi / soft-hyphen chars, fullwidth ASCII via NFKC,
 *      HTML numeric/named entities for `@`/`:`/`/`/`+`/`-`, URL-encoded ASCII tricks).
 *   2. Detect script/language (EN / TE / HI) from the cleaned text.
 *   3. Redact secrets and personal data (API keys, AWS/GitHub/Google keys, bearer/JWT tokens,
 *      email addresses, Indian phone numbers, 12-digit Aadhaar-like IDs).
 *   4. Produce both `text` (cleaned, redacted, single-spaced, trimmed) and `folded`
 *      (lowercased, punctuation-folded key for deterministic C3/C4 cache lookup).
 */

export type DetectedLanguage = 'en' | 'te' | 'hi';

export type RedactResult = {
  text: string;
  redactions: number;
};

export type NormaliseResult = {
  /** Cleaned and redacted text preserving original casing for LLM/UI display. */
  text: string;
  /** Lowercased, whitespace- and punctuation-folded form for exact/cache matching (C3/C4). */
  folded: string;
  /** Detected primary script: Telugu, Hindi (Devanagari), or English default. */
  language: DetectedLanguage;
  /** Total number of secret/PII replacements applied. */
  redactions: number;
  /** True when at least one secret/PII rule matched. */
  hadPii: boolean;
  /** True when zero-width, bidi, fullwidth, or encoded evasion tricks were stripped/decoded. */
  hadTricks: boolean;
};

// Zero-width spaces, joiners, bidi overrides/isolates, soft hyphens, BOM, variation selectors.
const INVISIBLE_RE = /[\u00AD\u034F\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

// Fullwidth ASCII (U+FF01..U+FF5E) and ideographic space (U+3000).
const FULLWIDTH_RE = /[\uFF01-\uFF5E\u3000]/;

// Common HTML entities used to split/hide emails, keys, or URLs.
const HTML_NAMED: Record<string, string> = {
  commat: '@',
  plus: '+',
  hyphen: '-',
  dash: '-',
  period: '.',
  colon: ':',
  sol: '/',
  lowbar: '_',
  nbsp: ' ',
};

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]{2,4});/g, (m, hex) => {
      const code = parseInt(hex, 16);
      return code >= 0x20 && code <= 0x7e ? String.fromCharCode(code) : m;
    })
    .replace(/&#(\d{2,3});/g, (m, dec) => {
      const code = parseInt(dec, 10);
      return code >= 0x20 && code <= 0x7e ? String.fromCharCode(code) : m;
    })
    .replace(/&([a-zA-Z]+);/g, (m, name) => HTML_NAMED[name.toLowerCase()] ?? m);
}

// Decode printable ASCII percent-encoding (e.g. `%40` → `@`, `%2B` → `+`, `%2D` → `-`, `%30`-`%7A`).
function decodeUrlTricks(input: string): string {
  return input.replace(/%([0-9a-fA-F]{2})/g, (m, hex) => {
    const code = parseInt(hex, 16);
    return code >= 0x20 && code <= 0x7e ? String.fromCharCode(code) : m;
  });
}

/** Remove zero-width/bidi characters, normalise fullwidth ASCII, and decode simple HTML/URL evasion tricks. */
export function stripTricks(input: string): { text: string; hadTricks: boolean } {
  let out = input;
  let hadTricks = false;

  if (INVISIBLE_RE.test(out)) {
    hadTricks = true;
    out = out.replace(INVISIBLE_RE, '');
  }
  INVISIBLE_RE.lastIndex = 0;

  if (FULLWIDTH_RE.test(out)) {
    hadTricks = true;
    out = out.normalize('NFKC');
  }

  const afterHtml = decodeHtmlEntities(out);
  if (afterHtml !== out) {
    hadTricks = true;
    out = afterHtml;
  }

  const afterUrl = decodeUrlTricks(out);
  if (afterUrl !== out) {
    hadTricks = true;
    out = afterUrl;
  }

  return { text: out, hadTricks };
}

/** Detect script language among English, Telugu, and Hindi (Devanagari). */
export function detectLanguage(text: string): DetectedLanguage {
  const te = (text.match(/[\u0C00-\u0C7F]/g) ?? []).length;
  const hi = (text.match(/[\u0900-\u097F]/g) ?? []).length;
  if (te === 0 && hi === 0) return 'en';
  if (te >= hi && te >= 2) return 'te';
  if (hi > te && hi >= 2) return 'hi';
  // Single script character still wins if there are no Latin letters.
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  if (latin === 0) return te >= hi ? 'te' : 'hi';
  return 'en';
}

/* ---------- PII and secret redaction rules ---------- */
const RULES: [RegExp, string][] = [
  [/sk-ant-[A-Za-z0-9_-]{20,}/g, '[api key removed]'],
  [/sk-[A-Za-z0-9_-]{20,}/g, '[api key removed]'],
  [/AKIA[0-9A-Z]{16}/g, '[aws key removed]'],
  [/gh[pousr]_[A-Za-z0-9]{20,}/g, '[github token removed]'],
  [/AIza[0-9A-Za-z_-]{30,}/g, '[api key removed]'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[token removed]'],
  [/\b[\w.+-]+@[\w-]+\.[\w.]+\b/g, '[email removed]'],
  [/(?<!\d)(?:\+91[\s-]?)?[6-9]\d{9}(?!\d)/g, '[phone removed]'],
  [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '[id number removed]'],
];

/**
 * Redact secrets and personal data from text. Strips evasion tricks (zero-width, bidi,
 * fullwidth, HTML/URL-encoded ASCII) first so obfuscated keys or PII cannot survive.
 */
export function redact(text: string): RedactResult {
  const { text: stripped } = stripTricks(text);
  let out = stripped;
  let hits = 0;
  for (const [re, rep] of RULES) {
    out = out.replace(re, () => {
      hits++;
      return rep;
    });
  }
  return { text: out, redactions: hits };
}

/**
 * Full C1 normaliser: strips evasion tricks, detects EN/TE/HI, redacts PII/secrets,
 * collapses whitespace, and builds a deterministic folded key for cache/FAQ matching.
 */
export function normalise(input: string): NormaliseResult {
  const { text: stripped, hadTricks } = stripTricks(input);
  const language = detectLanguage(stripped);
  let redacted = stripped;
  let redactions = 0;
  for (const [re, rep] of RULES) {
    redacted = redacted.replace(re, () => {
      redactions++;
      return rep;
    });
  }
  const text = redacted.replace(/\s+/g, ' ').trim();
  const folded = text
    .toLowerCase()
    .replace(/[?!.,;:'"()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    text,
    folded,
    language,
    redactions,
    hadPii: redactions > 0,
    hadTricks,
  };
}
