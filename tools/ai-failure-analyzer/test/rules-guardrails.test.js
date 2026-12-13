'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateRules } = require('../lib/rules');
const { enforce, classifyFromSignals, scoreSignals } = require('../lib/guardrails');
const { CATEGORIES: C } = require('../lib/categories');
const { failure } = require('./helpers');

const classify = (f, ctx) => classifyFromSignals(evaluateRules(failure(f), ctx));

test('network errors are environment issues', () => {
  const r = classify({ error: 'Error: page.goto: net::ERR_NAME_NOT_RESOLVED at https://uat.example.test/' });
  assert.equal(r.category, C.ENVIRONMENT);
  assert.ok(r.confidence >= 0.9);
});

test('a 503 page is an environment issue', () => {
  const r = classify({ error: 'Error: expect(page).toHaveTitle(expected) failed' }, { snapshotText: '- heading "503 Service Unavailable"' });
  assert.equal(r.category, C.ENVIRONMENT);
});

test('missing pipeline configuration is an environment issue', () => {
  assert.equal(classify({ error: 'Error: Missing TEST_USERNAME or TEST_PASSWORD environment variables' }).category, C.ENVIRONMENT);
});

test('strict mode violations and script errors are automation issues', () => {
  assert.equal(classify({ error: "Error: locator.click: Error: strict mode violation: getByRole('button') resolved to 2 elements" }).category, C.AUTOMATION);
  const r = classify({ error: "TypeError: Cannot read properties of undefined (reading 'x')", stack: ['at P.fill (D:\\repo\\pages\\P.js:3:1)'] });
  assert.equal(r.category, C.AUTOMATION);
  assert.equal(r.confidence, 0.85);
});

test('a locator that never matched an element visible on the page is an automation issue', () => {
  const r = classify(
    { error: 'Error: locator.click: Timeout 10000ms exceeded.', callLog: "- waiting for getByRole('button', { name: 'Save Party' })" },
    { snapshotText: '- button "Save Party"' },
  );
  assert.equal(r.category, C.AUTOMATION);
});

test('duplicate and missing records are test data issues', () => {
  assert.equal(classify({ error: 'Error: Case AUTOMATION-1 already exists' }).category, C.TEST_DATA);
  assert.equal(classify({ error: 'Error: could not find case AUTOMATION-PI in the case list' }).category, C.TEST_DATA);
});

test('an error shown by the application plus a wrong value is an application defect', () => {
  const r = classify(
    { error: 'Error: expect(locator).toHaveText(expected) failed\n\nLocator: x\nExpected: "A"\nReceived: ""' },
    { snapshotText: '- alert: Something went wrong while saving.' },
  );
  assert.equal(r.category, C.APPLICATION);
  assert.ok(r.confidence >= 0.75);
});

test('a wrong value on its own is UNKNOWN, never an application defect', () => {
  const r = classify({ error: 'Error: expect(locator).toHaveValue(expected) failed\n\nLocator: x\nExpected: "new name"\nReceived: "old name"' });
  assert.equal(r.category, C.UNKNOWN);
  assert.deepEqual(r.candidates, [C.APPLICATION, C.AUTOMATION]);
  assert.match(r.guardrail, /below/);
});

test('an error matching no rule is UNKNOWN', () => {
  const r = classify({ error: 'Something odd' });
  assert.equal(r.category, C.UNKNOWN);
  assert.equal(r.guardrail, 'no rule matched this failure');
});

test('two categories with close scores give UNKNOWN with both listed', () => {
  const r = classifyFromSignals([
    { category: C.AUTOMATION, rule: 'a', weight: 0.7 },
    { category: C.TEST_DATA, rule: 'b', weight: 0.65 },
  ]);
  assert.equal(r.category, C.UNKNOWN);
  assert.deepEqual(r.candidates, [C.AUTOMATION, C.TEST_DATA]);
});

test('guardrails: low confidence becomes UNKNOWN whatever the source', () => {
  const v = enforce({ category: C.AUTOMATION, confidence: 0.5 }, []);
  assert.equal(v.category, C.UNKNOWN);
  assert.match(v.guardrail, /below 0.6/);
});

test('guardrails: an application defect needs direct evidence even at high confidence', () => {
  const valueOnly = [{ category: C.APPLICATION, rule: 'value-mismatch', weight: 0.45 }];
  const v = enforce({ category: C.APPLICATION, confidence: 0.95 }, valueOnly);
  assert.equal(v.category, C.UNKNOWN);
  assert.match(v.guardrail, /direct evidence/);

  const direct = [{ category: C.APPLICATION, rule: 'http-500', weight: 0.75 }];
  assert.equal(enforce({ category: C.APPLICATION, confidence: 0.8 }, direct).category, C.APPLICATION);
  assert.equal(enforce({ category: C.APPLICATION, confidence: 0.7 }, direct).category, C.UNKNOWN, 'needs at least 0.75');
});

test('guardrails: an invalid category becomes UNKNOWN', () => {
  assert.equal(enforce({ category: 'BUG', confidence: 0.99 }, []).category, C.UNKNOWN);
});

test('signal scores combine but stay below certainty', () => {
  const s = scoreSignals([
    { category: C.ENVIRONMENT, weight: 0.9 },
    { category: C.ENVIRONMENT, weight: 0.9 },
    { category: C.ENVIRONMENT, weight: 0.9 },
  ]);
  assert.equal(s[C.ENVIRONMENT], 0.97);
});

test('different errors across retries count towards automation', () => {
  const signals = evaluateRules(failure({ attempts: [{ attempt: 0, message: 'Error: a' }, { attempt: 1, message: 'Error: b' }] }));
  assert.ok(signals.some((s) => s.rule === 'different-error-on-each-retry'));
});
