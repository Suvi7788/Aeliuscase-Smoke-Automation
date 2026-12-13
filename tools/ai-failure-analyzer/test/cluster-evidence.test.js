'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { groupFailures, signatureOf } = require('../lib/cluster');
const { buildEvidence, snapshotExcerpt } = require('../lib/evidence');
const { collectArtifacts } = require('../lib/artifacts');
const { parseJunitFile } = require('../lib/parse-junit');
const { evaluateRules } = require('../lib/rules');
const { FIXTURE, RESULTS, failure } = require('./helpers');

const byTitle = (re) => parseJunitFile(RESULTS).failures.find((f) => re.test(f.title));
const opts = { artifactsRoot: FIXTURE, sourceRoot: FIXTURE, redactOptions: { secretValues: [] } };

test('signatures ignore URLs, values and numbers', () => {
  const a = signatureOf(failure({ error: 'Error: page.goto: net::ERR_CONNECTION_REFUSED at https://uat.example.test/messages' }));
  const b = signatureOf(failure({ error: 'Error: page.goto: net::ERR_CONNECTION_REFUSED at https://uat.example.test/events/print' }));
  assert.equal(a, b);
  const c = signatureOf(failure({ error: 'Error: expect(locator).toHaveValue(expected) failed\nLocator: getByRole(\'tabpanel\', { name: /Team Chat/ })\nExpected: "PI - 1"' }));
  const d = signatureOf(failure({ error: 'Error: expect(locator).toHaveValue(expected) failed\nLocator: getByRole(\'tabpanel\', { name: /Team Chat/ })\nExpected: "Civil - 2"' }));
  assert.equal(c, d);
  assert.match(c, /name: \/…\//, 'regex literals in locators are normalised');
});

test('groups the same error and marks it widespread across many spec files', () => {
  const groups = groupFailures(parseJunitFile(RESULTS).failures);
  const env = groups[0];
  assert.equal(env.members.length, 5);
  assert.equal(env.files.length, 3);
  assert.equal(env.widespread, true);
  assert.equal(groups.length, 7);
  assert.ok(groups.slice(1).every((g) => !g.widespread));
});

test('evidence is text only: video and trace are flagged, never included', () => {
  const f = byTitle(/Delete note/);
  const { evidence } = buildEvidence(f, collectArtifacts(f, FIXTURE), opts);
  const json = JSON.stringify(evidence);
  assert.doesNotMatch(json, /FAKE-WEBM|FAKE-TRACE|FAKE-PNG/, 'no media content in the evidence');
  assert.deepEqual(evidence.media.video, { available: true, sent: false });
  assert.deepEqual(evidence.media.trace, { available: true, sent: false, readForNetworkEvidence: false, fromAttempt: 1, source: null });
  // The fixture's trace.zip is a placeholder, not a ZIP: reported as unreadable, never guessed at.
  assert.equal(evidence.network.available, false);
  assert.match(evidence.network.reason, /could not be read \(not a ZIP archive\)/);
  assert.equal(evidence.pageSnapshot.fromAttempt, 1);
  assert.equal(evidence.retryHistory.length, 3);
});

test('evidence is redacted', () => {
  const f = byTitle(/Delete note/);
  const { evidence, redactions } = buildEvidence(f, collectArtifacts(f, FIXTURE), opts);
  const json = JSON.stringify(evidence);
  assert.doesNotMatch(json, /owner@example\.com|555-123-4567/);
  assert.deepEqual(redactions, { EMAIL: 1, PHONE: 1 });
});

test('evidence carries source snippets for the spec line and page-object frames', () => {
  const spec = byTitle(/Case number shown/);
  const { evidence } = buildEvidence(spec, collectArtifacts(spec, FIXTURE), opts);
  assert.equal(evidence.source[0].file, 'tests/case/createCase.spec.js');
  assert.match(evidence.source[0].code, />\s+38 \| .*toHaveText\('AE00200'\)/);

  const po = byTitle(/Edit party/);
  const { evidence: e2 } = buildEvidence(po, collectArtifacts(po, FIXTURE), opts);
  const frame = e2.source.find((s) => s.file === 'pages/PartyPage.js');
  assert.ok(frame, 'page object frame from the stack is included');
  assert.match(frame.code, />\s+12 \| .*firstName/);
});

test('screenshot is recommended only when the text evidence is thin', () => {
  const withSnapshot = byTitle(/Case number shown/);
  const a = buildEvidence(withSnapshot, collectArtifacts(withSnapshot, FIXTURE), opts).evidence.media.screenshot;
  assert.equal(a.available, true);
  assert.equal(a.recommended, false);

  const noScreenshot = byTitle(/Edit party/);
  const b = buildEvidence(noScreenshot, collectArtifacts(noScreenshot, FIXTURE), opts).evidence.media.screenshot;
  assert.deepEqual(b, { available: false, recommended: false, reason: 'no screenshot was saved' });
});

test('snapshot excerpt keeps alert lines and the locator area, and says when it truncates', () => {
  const lines = ['# Page snapshot', '```yaml'];
  for (let i = 0; i < 400; i += 1) lines.push(`- generic [ref=e${i}]: filler line ${i}`);
  lines.push('- alert [ref=e900]: Something went wrong');
  lines.push('- textbox "Group name" [ref=e901]');
  const md = lines.join('\n');
  const x = snapshotExcerpt(md, "Locator: locator('input[placeholder=\"Group name\"]')", 12000);
  assert.match(x.text, /alert: Something went wrong/);
  assert.match(x.text, /textbox "Group name"/);
  assert.doesNotMatch(x.text, /\[ref=/, 'ref noise is removed');
  assert.ok(!x.text.includes('filler line 10\n'), 'unrelated lines are left out');

  const tiny = snapshotExcerpt(md, 'no locator', 100);
  assert.equal(tiny.truncated, true);
  assert.match(tiny.text, /truncated: \d+ more characters not included/);
});

test('rule signals inside evidence are redacted too', () => {
  const f = failure({ error: 'Error: Case for qa.user@example.com already exists' });
  const { evidence } = buildEvidence(f, { items: [], missing: [] }, { ...opts, ruleSignals: evaluateRules(f) });
  assert.doesNotMatch(JSON.stringify(evidence.ruleSignals), /example\.com/);
});
