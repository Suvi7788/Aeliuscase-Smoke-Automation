'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { analyze } = require('../lib/analyze');
const { buildEvidence } = require('../lib/evidence');
const { collectArtifacts } = require('../lib/artifacts');
const { parseJunitFile } = require('../lib/parse-junit');
const { failureKind } = require('../lib/diagnosis');
const { groupContext, caseTypesOf } = require('../lib/group-context');
const { toMarkdown, writeReports } = require('../lib/report');
const { MockProvider } = require('../providers/mock');
const { FailureAnalysisProvider } = require('../providers/provider');
const { CATEGORIES: C } = require('../lib/categories');
const { EVIDENCE, EVIDENCE_RESULTS, tempDir } = require('./helpers');

const redactOptions = { secretValues: [] };
const opts = { artifactsRoot: EVIDENCE, sourceRoot: EVIDENCE, redactOptions, envName: 'uat' };
const failures = parseJunitFile(EVIDENCE_RESULTS).failures;
const byTitle = (re) => failures.find((f) => re.test(f.title));
const evidenceFor = (re) => {
  const f = byTitle(re);
  return buildEvidence(f, collectArtifacts(f, EVIDENCE), opts);
};
const run = (extra = {}) => analyze({ resultsFile: EVIDENCE_RESULTS, sourceRoot: EVIDENCE, redactOptions, envName: 'uat', ...extra });

// Planted in the fixture (trace, page snapshot, stdout); none may reach evidence or a report.
const SENSITIVE = /fake\.person@example\.com|owner\.fake@example\.com|555-123-4567|fake-session-cookie-value|fake-password-in-body|fake-access-token|eyJhbGciOiJIUzI1NiJ9|Jane Fakeperson|123-45-6789/;

test('failure kinds are read from the error text', () => {
  assert.equal(failureKind('TimeoutError: page.waitForResponse: Timeout 30000ms exceeded while waiting for event "response"'), 'network-wait-timeout');
  assert.equal(failureKind('Error: expect(locator).toHaveText(expected) failed\nExpected: "a"\nReceived: "b"'), 'assertion-mismatch');
  assert.equal(failureKind("Error: expect(locator).toBeVisible() failed\nLocator: getByText('x')"), 'locator-timeout');
  assert.equal(failureKind('Error: locator.click: Error: strict mode violation: getByRole(...) resolved to 2 elements'), 'strict-mode-violation');
  assert.equal(failureKind("TypeError: Cannot read properties of undefined (reading 'firstName')"), 'script-error');
  assert.equal(failureKind('Error: page.goto: net::ERR_CONNECTION_REFUSED'), 'navigation');
  assert.equal(failureKind('Test timeout of 100000ms exceeded.'), 'test-timeout');
  assert.equal(failureKind('Error: the app refused to save (POST /x/ was not sent): Warning'), 'custom-assertion');
});

test('evidence with a trace: expected request not sent, similar requests, browser errors, all redacted', () => {
  const { evidence, redactions } = evidenceFor(/\[PI\] Ledger receipt/);
  const exp = evidence.network.expectedRequests[0];
  assert.equal(evidence.network.available, true);
  assert.equal(evidence.network.fromAttempt, 1, 'the trace of the retry');
  assert.equal(exp.seen, false);
  const similar = exp.similarRequests.find((n) => n.status === 500);
  assert.equal(similar.path, '/api/Ledger/UpdateReceivedPayment/{id}');
  assert.match(similar.errorMessage, /could not be updated for \[REDACTED:EMAIL\]/, 'response error messages are redacted');
  assert.deepEqual(evidence.browser.pageMessages, ['The Amount field is required.', 'Warning: Receipt for [REDACTED:EMAIL] could not be saved']);
  assert.match(evidence.browser.consoleErrors[0].text, /\[REDACTED:EMAIL\]/);
  assert.equal(evidence.browser.pageErrors.length, 1);
  assert.equal(evidence.test.failingLine, 10);
  assert.equal(evidence.media.trace.sent, false);
  assert.equal(evidence.media.trace.readForNetworkEvidence, true);
  assert.ok(redactions.EMAIL >= 3 && redactions.PHONE >= 1);
  assert.doesNotMatch(JSON.stringify(evidence), SENSITIVE);
});

test('diagnosis separates facts, observations, unconfirmed explanations, investigations and missing evidence', () => {
  const d = evidenceFor(/\[PI\] Ledger receipt/).evidence.diagnosis;
  assert.equal(d.kind, 'network-wait-timeout');
  assert.ok(d.facts.some((f) => /waiting for PUT \/\\\/api\\\/Ledger\\\/UpdateReceipt\$\/ \(passed in at pages\/LedgerSection\.js:27\)/.test(f)));
  assert.ok(d.facts.includes('No response matching it arrived within 30000 ms'));
  assert.ok(d.facts.some((f) => /network log does not contain it/.test(f)));
  assert.ok(d.facts.includes('Failed on all 2 attempts'));
  assert.ok(d.observations.some((o) => /Requests to the same API area/.test(o)));
  assert.ok(d.possibleExplanations.length >= 2);
  assert.ok(d.possibleExplanations.every((x) => x.confirmed === false && x.basis), 'every explanation is unconfirmed and says what it rests on');
  assert.match(d.possibleExplanations[0].text, /different request than the test expects/);
  assert.ok(d.recommendedInvestigations.some((i) => /check whether PUT/.test(i)));
  assert.deepEqual(d.missingEvidence, []);
});

test('evidence without a trace says so and recommends recording one', () => {
  const { evidence } = evidenceFor(/Ledger total/);
  assert.equal(evidence.network.available, false);
  assert.match(evidence.network.reason, /no trace was recorded for this test: the trace setting the run used did not record its only attempt/);
  assert.equal(evidence.browser.available, false);
  const d = evidence.diagnosis;
  assert.equal(d.kind, 'assertion-mismatch');
  assert.ok(d.recommendedInvestigations[0].includes('`npm run test:uat -- tests/caseTypes/ledger.spec.js:20 --trace on`'));
  assert.ok(d.missingEvidence.some((m) => /^Network and console log: no trace/.test(m)));
  assert.ok(d.missingEvidence.includes('Screenshot not found'));
});

test('listed but missing artifacts are reported as missing evidence', () => {
  const { evidence } = evidenceFor(/\[PI\] Ledger cost/);
  assert.ok(evidence.diagnosis.missingEvidence.includes('1 artifact(s) listed in results.xml but not on disk'));
  assert.equal(evidence.media.screenshot.available, false);
});

test('group context: case types, common location, different steps and a cautious connection assessment', async () => {
  const r = await run();
  const g = r.groups.find((x) => x.size === 3);
  const c = g.context;
  assert.deepEqual(c.caseTypes, [{ value: 'PI', count: 2 }, { value: 'Civil', count: 1 }]);
  assert.equal(c.commonFailingLocation, 'pages/LedgerSection.js:16');
  assert.equal(c.entryPoints.length, 2);
  assert.equal(c.commonExpectedRequest, null, 'two different requests: no common endpoint');
  assert.ok(c.differences.some((d) => /2 different requests/.test(d)));
  assert.equal(c.connection.assessment, 'shared-code-different-steps');
  assert.match(c.connection.caveat, /does not by itself mean/);
  assert.equal(r.groups.find((x) => x.size === 1).context.connection.assessment, 'single-test');
});

test('group context: different failing locations and missing stack frames are not called connected', () => {
  const member = (title, file, line) => ({ title, file: 'a.spec.js', line: 1, retries: 0, _src: { callPath: file ? [{ file, line, function: 'f', role: 'page-object' }] : [], expectedRequests: [] } });
  const a = member('[PI] A', 'pages/A.js', 10);
  const b = member('[PI] B', 'pages/B.js', 20);
  const sources = new Map([a, b].map((m) => [m, m._src]));
  assert.equal(groupContext({ members: [a, b] }, sources).connection.assessment, 'different-locations');
  const x = member('X'), y = member('Y');
  assert.equal(groupContext({ members: [x, y] }, new Map([x, y].map((m) => [m, m._src]))).connection.assessment, 'insufficient-evidence');
  assert.deepEqual(caseTypesOf('[WCAB] WCAB Books › [WCAB] Books receipt @smoke'), ['WCAB']);
  assert.deepEqual(caseTypesOf('Plain title'), []);
});

test('guardrails hold: an HTTP 500 seen only in the network log does not make an application defect', async () => {
  const r = await run();
  assert.ok(r.failures.every((f) => f.classification.category === C.UNKNOWN), 'mock: all UNKNOWN, as before');

  class EagerAi extends FailureAnalysisProvider {
    get info() {
      return { name: 'eager', kind: 'ai', model: 'eager', sendsDataExternally: true, supportsImages: false };
    }

    async analyze() {
      return { category: C.APPLICATION, confidence: 0.95, summary: 'API returned 500', rootCause: 'server bug', evidence: ['HTTP 500'], recommendedAction: 'raise a bug' };
    }
  }
  const ai = await run({ provider: new EagerAi() });
  const rep = ai.failures.find((f) => /\[PI\] Ledger receipt/.test(f.title)).classification;
  assert.equal(rep.proposedCategory, C.APPLICATION);
  assert.equal(rep.category, C.UNKNOWN);
  assert.match(rep.guardrail, /direct evidence/);
});

test('the provider receives group context and the new evidence, redacted', async () => {
  const mock = new MockProvider();
  await run({ provider: mock });
  const req = mock.requests.find((q) => q.memberCount === 3);
  assert.equal(req.groupContext.connection.assessment, 'shared-code-different-steps');
  assert.equal(req.evidence.network.available, true);
  assert.ok(req.evidence.code.callPath.length === 3);
  assert.doesNotMatch(JSON.stringify(mock.requests), SENSITIVE);
});

test('the report has the nine sections in order, and the JSON the same evidence', async () => {
  const r = await run();
  const md = toMarkdown(r);
  const order = [
    '## Summary',
    '## Failure groups',
    '### Group `',
    '## Unknown (4)',
    '## Evidence and diagnosis by group',
    '#### Source code',
    '#### API and network',
    '#### Browser',
    '#### What is known',
    '**Confirmed facts**',
    '**Observations**',
    '#### Possible explanations (unconfirmed)',
    '#### Recommended next investigation',
    '#### Missing evidence',
    '## Missing evidence and limitations',
  ];
  let at = -1;
  for (const heading of order) {
    const next = md.indexOf(heading, at + 1);
    assert.ok(next > at, `"${heading}" appears after the previous section`);
    at = next;
  }
  assert.match(md, /\*\*Likely connected\?\*\* `shared-code-different-steps`/);
  assert.match(md, /\| PUT \| `127\.0\.0\.1\/api\/Ledger\/UpdateReceivedPayment\/\{id\}` \| 500 Internal Server Error \|/);
  assert.match(md, /\*\*Call path:\*\* `LedgerSection\.save \(pages\/LedgerSection\.js:16\) <- LedgerSection\.editCost/);
  assert.match(md, /called on the failing test line; not on the stack/);
  assert.doesNotMatch(md, SENSITIVE);

  const out = tempDir();
  const { jsonPath } = writeReports(r, out);
  const json = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  assert.equal(json.schemaVersion, 4);
  const g = json.groups.find((x) => x.size === 3);
  assert.ok(g.context && g.diagnosis && g.evidence.network && g.evidence.browser && g.evidence.code && g.evidence.source.length);
  const f = json.failures.find((x) => /\[PI\] Ledger cost/.test(x.title));
  assert.equal(f.code.failingTestLine, 16);
  assert.match(f.code.callPath, /editCost/);
  assert.doesNotMatch(JSON.stringify(json), SENSITIVE);
});
