'use strict';

// Removes credentials and personal data from evidence text. Runs before evidence reaches any
// provider and before anything is written to a report. Pattern-based: it cannot recognise
// a person's name or a case number with no fixed format.

const PATTERNS = [
  // Order matters: specific token formats before the generic long-token rule.
  { name: 'PRIVATE_KEY', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
  { name: 'JWT', re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  { name: 'BEARER', re: /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi },
  { name: 'ANTHROPIC_KEY', re: /\bsk-ant-[A-Za-z0-9_-]{10,}/g },
  // "(?!\[REDACTED)" keeps redaction idempotent: running it twice changes nothing.
  // Whole header lines: a cookie header holds several name=value pairs, an Authorization header a scheme and a credential.
  { name: 'COOKIE_HEADER', re: /\b((?:set-)?cookie\s*["']?\s*:\s*["']?)(?![\s"']*\[REDACTED)[^\n"']+/gi, keepGroups: 1 },
  { name: 'AUTH_HEADER', re: /\b((?:proxy-)?authorization\s*["']?\s*:\s*["']?)(?![\s"']*\[REDACTED)[^\n"']+/gi, keepGroups: 1 },
  { name: 'SECRET_ASSIGNMENT', re: /\b(password|passwd|pwd|secret|token|access_token|refresh_token|id_token|recaptcha_token|api[_-]?key|api[_-]?secret|access[_-]?key|client[_-]?secret|private[_-]?key|cookie|set-cookie|session(?:id)?|authorization)(\s*["']?\s*[:=]\s*["']?)(?!\[REDACTED)([^\s"',;&]{3,})/gi, keepGroups: 2 },
  { name: 'URL_CREDENTIALS', re: /(\b[a-z][a-z0-9+.-]*:\/\/)[^\s:/@]+:[^\s/@]+@/gi, keepGroups: 1 },
  { name: 'URL_SECRET_PARAM', re: /([?&](?:token|access_token|refresh_token|id_token|recaptcha_token|code|key|api_key|apikey|client_secret|sig|signature|password|session|auth|jwt)=)(?!\[REDACTED)[^&\s"']+/gi, keepGroups: 1 },
  { name: 'EMAIL', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { name: 'SSN', re: /\b\d{3}-\d{2}-\d{4}\b/g },
  { name: 'CARD', re: /\b(?:\d[ -]?){13,16}\b/g, test: luhn },
  { name: 'PHONE', re: /(?<![\w-])(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?![\w-])/g },
  { name: 'DOB', re: /\b(?:DOB|Date of Birth|Birth ?Date)\s*[:\-]?\s*\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/gi },
  // Opaque tokens (API keys, session ids). Hyphens and slashes are excluded so Playwright's
  // hyphenated output folder names and file paths are left alone.
  { name: 'LONG_TOKEN', re: /\b(?=[A-Za-z0-9+_]*\d)(?=[A-Za-z0-9+_]*[A-Za-z])[A-Za-z0-9+_]{40,}={0,2}/g },
];

function luhn(match) {
  const digits = match.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 16) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/**
 * Values that must never leave the machine whatever they look like: the pipeline's own
 * credentials. Short values are skipped so a 3-letter username cannot blank out common words.
 */
function secretValuesFromEnv(env = process.env) {
  const names = ['TEST_PASSWORD', 'TEST_USERNAME', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'SYSTEM_ACCESSTOKEN', 'PERSONAL_ACCESS_TOKEN'];
  return names.map((n) => env[n]).filter((v) => typeof v === 'string' && v.length >= 4);
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * @returns {{ text: string, counts: Record<string, number> }}
 */
function redact(input, { secretValues = secretValuesFromEnv() } = {}) {
  let text = String(input ?? '');
  const counts = {};
  const bump = (name) => {
    counts[name] = (counts[name] || 0) + 1;
  };

  for (const value of secretValues) {
    text = text.replace(new RegExp(escapeRe(value), 'g'), () => {
      bump('KNOWN_SECRET');
      return '[REDACTED:KNOWN_SECRET]';
    });
  }
  for (const { name, re, keepGroups, test } of PATTERNS) {
    text = text.replace(re, (...args) => {
      const match = args[0];
      if (test && !test(match)) return match;
      bump(name);
      const kept = keepGroups ? args.slice(1, keepGroups + 1).join('') : '';
      return `${kept}[REDACTED:${name}]`;
    });
  }
  return { text, counts };
}

/** Redacts every string inside an object (deep), summing the counts. */
function redactDeep(value, options) {
  const counts = {};
  const merge = (c) => {
    for (const [k, v] of Object.entries(c)) counts[k] = (counts[k] || 0) + v;
  };
  const walk = (v) => {
    if (typeof v === 'string') {
      const r = redact(v, options);
      merge(r.counts);
      return r.text;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return { value: walk(value), counts };
}

module.exports = { redact, redactDeep, secretValuesFromEnv };
