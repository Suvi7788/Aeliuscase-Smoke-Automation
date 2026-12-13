'use strict';

const fs = require('fs');
const { FailureAnalysisProvider } = require('./provider');
const { classifyFromSignals } = require('../lib/guardrails');
const { CATEGORIES: C, LABELS } = require('../lib/categories');

// Stand-in for a real AI provider: no network, no API key, deterministic. It classifies from
// the rule signals already in the evidence and writes fixed, templated explanations. Every
// result it returns is marked as mock by the analyzer, so it can't be mistaken for an AI answer.
//
// Optional overrides (for tests): a JSON file or object keyed by test id or group signature,
// whose values are full provider results. Lets a test drive a specific answer through the
// pipeline, including answers the guardrails must reject.

const ACTIONS = {
  [C.ENVIRONMENT]: 'Check that UAT and its services were up at the time of the run, then re-run the affected tests.',
  [C.AUTOMATION]: 'Review the test or page object at the failing line: selector, waits and the order of steps.',
  [C.TEST_DATA]: 'Check the records the test depends on exist in UAT in the expected state, then reset or recreate them.',
  [C.APPLICATION]: 'Reproduce the steps manually in UAT. If the application behaves the same, raise a defect with this evidence.',
  [C.UNKNOWN]: 'Not enough evidence to classify. Open the screenshot and trace for this test and decide manually.',
};

class MockProvider extends FailureAnalysisProvider {
  constructor(options = {}) {
    super(options);
    let overrides = options.overrides || {};
    if (typeof overrides === 'string') overrides = JSON.parse(fs.readFileSync(overrides, 'utf8'));
    this.overrides = overrides;
    this.requests = []; // kept for inspection in tests
  }

  get info() {
    return { name: 'mock', kind: 'mock', model: 'mock-rules-v1', sendsDataExternally: false, supportsImages: false };
  }

  async analyze(request) {
    this.requests.push(request);
    const override = this.overrides[request.evidence?.test?.id] || this.overrides[request.signature];
    if (override) return { ...override };

    const signals = request.evidence?.ruleSignals || [];
    const decided = classifyFromSignals(signals);
    const top = [...signals].sort((a, b) => b.weight - a.weight).slice(0, 3);
    const label = LABELS[decided.category];
    const why = decided.guardrail
      ? `Rule signals are inconclusive (${decided.guardrail}).`
      : `Strongest rule signal: ${top[0].rule} (${top[0].detail}).`;
    return {
      category: decided.category,
      confidence: decided.confidence,
      summary: `[MOCK] ${label}: ${why}`,
      rootCause: `[MOCK] Not an AI judgement. Derived from ${signals.length} rule signal(s)${top.length ? `: ${top.map((s) => s.rule).join(', ')}` : ''}.`,
      evidence: top.map((s) => `${s.rule} -> ${LABELS[s.category]} (weight ${s.weight}): ${s.detail}`),
      recommendedAction: ACTIONS[decided.category],
    };
  }
}

module.exports = { MockProvider };
