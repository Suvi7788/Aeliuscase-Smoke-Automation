'use strict';

const { CATEGORIES: C, isCategory } = require('./categories');

// Turns evidence into a final category and applies the same safety rules to every source,
// rules, mock or a real AI provider:
//  - below MIN_CONFIDENCE the result is UNKNOWN;
//  - APPLICATION_DEFECT needs a higher confidence AND at least one direct signal (an error shown
//    by the application, an HTTP 500), never just "a value was different";
//  - two categories that score about the same make the result UNKNOWN, with both listed.

const MIN_CONFIDENCE = 0.6;
const MIN_APPLICATION_CONFIDENCE = 0.75;
const TIE_MARGIN = 0.1;
const DIRECT_APPLICATION_RULES = new Set(['error-message-on-page', 'http-500']);

function round(n) {
  return Math.round(n * 100) / 100;
}

/** Combines a category's signals: independent evidence adds up, but never reaches certainty. */
function scoreSignals(signals) {
  const scores = {};
  for (const category of Object.values(C)) {
    if (category === C.UNKNOWN) continue;
    const ws = signals.filter((s) => s.category === category).map((s) => s.weight);
    scores[category] = ws.length ? round(Math.min(0.97, 1 - ws.reduce((p, w) => p * (1 - w), 1))) : 0;
  }
  return scores;
}

function hasDirectApplicationEvidence(signals) {
  return signals.some((s) => s.category === C.APPLICATION && DIRECT_APPLICATION_RULES.has(s.rule));
}

/**
 * Applies the rules above to a proposed classification.
 * @param {{category: string, confidence: number}} proposal
 * @param {Array} signals  rule signals for the same failure
 * @returns {{category, confidence, guardrail: string|null, candidates: string[]}}
 */
function enforce(proposal, signals, scores = scoreSignals(signals)) {
  const category = isCategory(proposal.category) ? proposal.category : C.UNKNOWN;
  const confidence = Math.max(0, Math.min(1, Number(proposal.confidence) || 0));
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const candidates = ranked.filter(([, s]) => s > 0).slice(0, 2).map(([c]) => c);

  if (category === C.UNKNOWN) return { category, confidence, guardrail: null, candidates };
  if (confidence < MIN_CONFIDENCE) {
    return { category: C.UNKNOWN, confidence, guardrail: `confidence ${confidence} is below ${MIN_CONFIDENCE}`, candidates: candidates.length ? candidates : [category] };
  }
  if (category === C.APPLICATION) {
    if (confidence < MIN_APPLICATION_CONFIDENCE) {
      return { category: C.UNKNOWN, confidence, guardrail: `an application defect needs confidence of at least ${MIN_APPLICATION_CONFIDENCE}`, candidates: [C.APPLICATION, ...candidates.filter((c) => c !== C.APPLICATION)].slice(0, 2) };
    }
    if (!hasDirectApplicationEvidence(signals)) {
      return { category: C.UNKNOWN, confidence, guardrail: 'an application defect needs direct evidence (an error shown by the application or an HTTP 500); a different value alone is not enough', candidates: [C.APPLICATION, ...candidates.filter((c) => c !== C.APPLICATION)].slice(0, 2) };
    }
  }
  return { category, confidence, guardrail: null, candidates };
}

/** Classification from rule signals alone: highest score, unless it is close to the runner-up. */
function classifyFromSignals(signals) {
  const scores = scoreSignals(signals);
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [top, second] = ranked;
  if (!top || top[1] === 0) {
    return { category: C.UNKNOWN, confidence: 0, guardrail: 'no rule matched this failure', candidates: [], scores };
  }
  if (second && second[1] > 0 && top[1] - second[1] < TIE_MARGIN) {
    return { category: C.UNKNOWN, confidence: top[1], guardrail: `${top[0]} (${top[1]}) and ${second[0]} (${second[1]}) are too close to choose`, candidates: [top[0], second[0]], scores };
  }
  return { ...enforce({ category: top[0], confidence: top[1] }, signals, scores), scores };
}

module.exports = { enforce, classifyFromSignals, scoreSignals, MIN_CONFIDENCE, MIN_APPLICATION_CONFIDENCE, TIE_MARGIN };
