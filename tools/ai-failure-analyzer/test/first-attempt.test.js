'use strict';

// First-attempt trace evidence with synthetic traces: which attempt's trace is used, what is reported
// when evidence is missing, redaction of captured network and browser data, saved summaries and the
// KEEP_TRACES clean-up. The source code comes from the evidence fixture (fixtures/evidence).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { analyze } = require('../lib/analyze');
const { toMarkdown } = require('../lib/report');
const { traceRetentionMode, removeAnalysedTraces } = require('../lib/trace-retention');
const { MockProvider } = require('../providers/mock');
const { EVIDENCE, tempDir, writeZip } = require('./helpers');

const FAKE_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzeW50aGV0aWMtdXNlciJ9.c3ludGhldGljLXNpZ25hdHVyZS12YWx1ZQ';
// Planted in the synthetic traces; none may reach the evidence, the provider, a report or a saved summary.
const PLANTED = [FAKE_JWT.slice(0, 20), 'SYNTH-COOKIE-VALUE', 'SYNTH-PASSWORD', 'SYNTH-ACCESS-TOKEN', 'SYNTH-REFRESH', 'synth.person@example.com', '987-65-4321', '555-222-3333', 'Synth Clientname', 'Bearer'];

const STACK = (specLine) => `    TimeoutError: page.waitForResponse: Timeout 30000ms exceeded while waiting for event "response"

       at ..\\pages\\LedgerSection.js:16

        at LedgerSection.save (D:\\agent\\_work\\7\\s\\pages\\LedgerSection.js:16:29)
        at LedgerSection.editReceipt (D:\\agent\\_work\\7\\s\\pages\\LedgerSection.js:27:17)
        at D:\\agent\\_work\\7\\s\\tests\\caseTypes\\ledger.spec.js:${specLine}:7`;

/** A synthetic Playwright trace. Each request: { method, url, status, body, headers, postData }. */
function makeTrace(file, { requests = [], consoleErrors = [], pageErrors = [], networkLog = true } = {}) {
  const entries = {};
  const network = [];
  const events = [{ type: 'context-options', version: 8, browserName: 'chromium' }];
  requests.forEach((r, i) => {
    const body = r.body ? JSON.stringify(r.body) : null;
    const ref = body ? `${crypto.createHash('sha1').update(body).digest('hex')}.json` : null;
    if (ref) entries[`resources/${ref}`] = body;
    network.push(JSON.stringify({
      type: 'resource-snapshot',
      snapshot: {
        request: { method: r.method, url: r.url, headers: r.headers || [], postData: r.postData ? { text: r.postData } : undefined },
        response: { status: r.status, statusText: '', headers: [{ name: 'set-cookie', value: 'session=SYNTH-COOKIE-VALUE' }], content: { mimeType: 'application/json', size: body ? body.length : 0, _sha1: ref || undefined }, _failureText: r.status === -1 ? 'net::ERR_CONNECTION_REFUSED' : undefined },
        _monotonicTime: 1000 + i,
        time: 20,
      },
    }));
  });
  consoleErrors.forEach((text, i) => events.push({ type: 'console', messageType: 'error', text, time: 1100 + i, location: { url: 'http://app.test/main.js' } }));
  pageErrors.forEach((message, i) => events.push({ type: 'event', method: 'pageError', time: 1200 + i, params: { error: { error: { message, name: 'TypeError' } } } }));
  entries['trace.trace'] = events.map((e) => JSON.stringify(e)).join('\n');
  if (networkLog) entries['trace.network'] = network.join('\n');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return writeZip(file, entries);
}

const AUTH_HEADERS = [{ name: 'Authorization', value: `Bearer ${FAKE_JWT}` }, { name: 'Cookie', value: 'session=SYNTH-COOKIE-VALUE; refresh=SYNTH-REFRESH' }];
const FAILING_SAVE = { method: 'PUT', url: 'http://app.test/api/Ledger/UpdateReceivedPayment/41', status: 500, headers: AUTH_HEADERS, postData: '{"password":"SYNTH-PASSWORD","client":"Synth Clientname"}', body: { succeeded: false, message: 'Receipt could not be saved for synth.person@example.com (555-222-3333)', data: { ssn: '987-65-4321', client: 'Synth Clientname' } } };
const LOAD = { method: 'GET', url: 'http://app.test/api/Ledger/GetReceipts?caseId=41&access_token=SYNTH-ACCESS-TOKEN', status: 200, headers: AUTH_HEADERS, body: { data: [{ client: 'Synth Clientname' }] } };
const OTHER_404 = { method: 'GET', url: 'http://app.test/api/Ledger/Other/9', status: 404, body: { title: 'Not Found' } };

function testcase({ title, specLine, retries = 0, attachments = [] }) {
  const retryBlocks = Array.from({ length: retries }, (_, i) => `\n    Retry #${i + 1} ───────────────────────────────────────\n\n${STACK(specLine)}\n`).join('');
  return `<testcase name="[PI] Ledger › ${title} @smoke" classname="caseTypes\\ledger.spec.js" time="10">
<failure message="ledger.spec.js:7:5 ${title} @smoke" type="FAILURE">
<![CDATA[  [chromium] › caseTypes\\ledger.spec.js:7:5 › [PI] Ledger › ${title} @smoke

${STACK(specLine)}
${retryBlocks}]]>
</failure>
<system-out>
<![CDATA[${attachments.map((a) => `\n[[ATTACHMENT|${a.replace(/\//g, '\\')}]]\n`).join('')}]]>
</system-out>
</testcase>`;
}

const folder = (slug, retry = 0) => `test-results/caseTypes-ledger-PI-Ledger-${slug}-smoke-chromium${retry ? `-retry${retry}` : ''}`;

/**
 * A synthetic run:
 *  first   failed, no retries, trace on attempt 0 (retain-on-first-failure, local)
 *  ci      failed on all 3 attempts, trace on attempt 0 only (retain-on-first-failure, CI)
 *  both    failed twice, a trace on attempts 0 and 1 (trace 'on' or 'retain-on-failure')
 *  legacy  failed twice, trace on retry 1 only (the old 'on-first-retry')
 *  none    failed, no trace recorded
 *  gone    failed, trace listed in results.xml but deleted
 *  nonet   failed, trace without a network log
 *  passed  passed, no artifacts
 */
function syntheticRun() {
  const dir = tempDir('first-attempt-');
  const cases = [];
  const t = (slug, attempt, opts) => makeTrace(path.join(dir, folder(slug, attempt), 'trace.zip'), opts);
  const full = { requests: [LOAD, FAILING_SAVE], consoleErrors: [`Save failed for synth.person@example.com, token ${FAKE_JWT}`], pageErrors: ['Cannot read amount for SSN 987-65-4321'] };

  t('first', 0, full);
  cases.push(testcase({ title: 'first', specLine: 10, attachments: [`${folder('first')}/trace.zip`] }));
  t('ci', 0, full);
  cases.push(testcase({ title: 'ci', specLine: 10, retries: 2, attachments: [`${folder('ci')}/trace.zip`, `${folder('ci', 1)}/test-failed-1.png`, `${folder('ci', 2)}/test-failed-1.png`] }));
  t('both', 0, full);
  t('both', 1, { requests: [OTHER_404] });
  cases.push(testcase({ title: 'both', specLine: 10, retries: 1, attachments: [`${folder('both')}/trace.zip`, `${folder('both', 1)}/trace.zip`] }));
  t('legacy', 1, full);
  cases.push(testcase({ title: 'legacy', specLine: 10, retries: 1, attachments: [`${folder('legacy', 1)}/trace.zip`] }));
  fs.mkdirSync(path.join(dir, folder('none')), { recursive: true });
  fs.writeFileSync(path.join(dir, folder('none'), 'test-failed-1.png'), 'FAKE-PNG');
  cases.push(testcase({ title: 'none', specLine: 10, attachments: [`${folder('none')}/test-failed-1.png`] }));
  cases.push(testcase({ title: 'gone', specLine: 10, attachments: [`${folder('gone')}/trace.zip`] }));
  t('nonet', 0, { ...full, networkLog: false });
  cases.push(testcase({ title: 'nonet', specLine: 10, attachments: [`${folder('nonet')}/trace.zip`] }));
  cases.push('<testcase name="[PI] Ledger › passed @smoke" classname="caseTypes\\ledger.spec.js" time="3"></testcase>');

  const xml = `<testsuites tests="8" failures="7" skipped="0" errors="0" time="80">
<testsuite name="caseTypes\\ledger.spec.js" tests="8" failures="7" skipped="0" errors="0" time="80">
${cases.join('\n')}
</testsuite>
</testsuites>`;
  fs.writeFileSync(path.join(dir, 'results.xml'), xml);
  return dir;
}

class CapturingProvider extends MockProvider {
  constructor() {
    super();
    this.requests = [];
  }

  async analyze(request) {
    this.requests.push(request);
    return super.analyze(request);
  }
}

async function run(dir, extra = {}) {
  return analyze({ resultsFile: path.join(dir, 'results.xml'), artifactsRoot: dir, sourceRoot: EVIDENCE, testDir: 'tests', envName: 'uat', ...extra });
}

const byTitle = (result, title) => result.failures.find((f) => f.title.includes(`› ${title} @smoke`));

test('each failure uses the trace of its first failed attempt that has one, never mixing attempts', async () => {
  const result = await run(syntheticRun());
  assert.equal(result.failures.length, 7, 'the passed test is not analysed');

  const first = byTitle(result, 'first').diagnostics;
  assert.deepEqual([first.trace.attempt, first.trace.source, first.trace.otherAttempts], [0, 'trace', []]);
  assert.equal(first.network.available, true);
  assert.equal(first.console.available, true);
  assert.deepEqual(first.httpFailures.map((h) => `${h.method} ${h.path} ${h.status}`), ['PUT /api/Ledger/UpdateReceivedPayment/{id} 500']);
  assert.deepEqual(first.expectedRequests.map((x) => x.seen), [false], 'PUT UpdateReceipt was not sent');

  const ci = byTitle(result, 'ci');
  assert.equal(ci.retries, 2);
  assert.deepEqual([ci.diagnostics.trace.attempt, ci.diagnostics.trace.otherAttempts], [0, []]);

  const both = byTitle(result, 'both').diagnostics;
  assert.deepEqual([both.trace.attempt, both.trace.otherAttempts], [0, [1]], 'attempt 0 used, attempt 1 only listed');
  assert.ok(!both.httpFailures.some((h) => h.status === 404), 'nothing from the second attempt\'s trace');

  const legacy = byTitle(result, 'legacy').diagnostics;
  assert.deepEqual([legacy.trace.attempt, legacy.network.available], [1, true], 'older on-first-retry runs still work');
});

test('missing evidence is reported per test with the reason', async () => {
  const result = await run(syntheticRun());
  const none = byTitle(result, 'none').diagnostics;
  assert.equal(none.trace.recorded, false);
  assert.deepEqual(none.missing.map((m) => m.evidence), ['network and console', 'page snapshot'], 'one entry when the reason is the same');
  assert.match(none.missing[0].reason, /no trace was recorded for this test/);

  const gone = byTitle(result, 'gone').diagnostics;
  assert.match(gone.network.reason, /listed in results\.xml is missing/);

  const nonet = byTitle(result, 'nonet').diagnostics;
  assert.equal(nonet.network.available, false);
  assert.match(nonet.network.reason, /no network log .*DOM snapshots/);
  assert.equal(nonet.console.available, true, 'console evidence from the same trace');
  assert.equal(nonet.console.pageErrors, 1);

  assert.deepEqual(result.evidenceAvailability, { failures: 7, withTrace: 5, withNetwork: 4, withConsole: 5, fromSavedSummary: 0 });
});

test('group coverage counts each test once and the representative is a member with a trace', async () => {
  const result = await run(syntheticRun());
  assert.equal(result.groups.length, 1, 'same error: one group');
  const g = result.groups[0];
  const cv = g.evidenceCoverage;
  assert.deepEqual([cv.tests, cv.withTrace, cv.withNetwork, cv.withConsole], [7, 5, 4, 5]);
  assert.deepEqual(cv.traceAttempts, [0, 1]);
  const put = cv.httpFailures.find((h) => h.method === 'PUT');
  assert.equal(put.tests, 4, 'first, ci, both, legacy: once each');
  assert.ok(!cv.httpFailures.some((h) => h.status === 404));
  assert.deepEqual(cv.expectedRequests.map((x) => [x.sent, x.notSent, x.unknown]), [[0, 4, 3]]);
  // none, gone and nonet: three different reasons, one test each.
  assert.equal(cv.missing.filter((m) => m.evidence.startsWith('network')).reduce((a, m) => a + m.tests, 0), 3);
  const rep = result.failures.find((f) => f.isGroupRepresentative);
  assert.ok(rep.diagnostics.trace.recorded, 'representative has a trace');
  assert.equal(g.evidence.network.available, true);
  assert.equal(result.failures.filter((f) => f.isGroupRepresentative).length, 1);
});

test('captured headers, cookies, tokens, bodies and personal data are redacted everywhere', async () => {
  const dir = syntheticRun();
  const provider = new CapturingProvider();
  const result = await run(dir, { provider, writeTraceSummaries: true });
  const md = toMarkdown(result);
  const json = JSON.stringify(result);
  const sent = JSON.stringify(provider.requests);
  const summaries = result.traceSummaries.map((s) => fs.readFileSync(path.join(dir, ...s.summary.split('/')), 'utf8'));
  assert.ok(summaries.length >= 4);
  for (const [where, text] of [['analysis.md', md], ['analysis.json', json], ['provider request', sent], ...summaries.map((s, i) => [`summary ${i}`, s])]) {
    for (const v of PLANTED) assert.ok(!text.includes(v), `${where} must not contain "${v}"`);
  }
  // What is kept: method, masked path, parameter names, status, and the redacted error message.
  const h = byTitle(result, 'first').diagnostics.httpFailures[0];
  assert.match(h.errorMessage, /Receipt could not be saved for \[REDACTED:EMAIL\]/);
  const load = result.groups[0].evidence.network.recentApiRequests.find((n) => n.method === 'GET');
  assert.deepEqual(load.queryParams, ['caseId', 'access_token'], 'query parameter names only, no values');
  assert.ok(sent.includes('"evidenceCoverage"'), 'the provider gets the group coverage');
});

test('the Markdown report shows evidence availability by test, group coverage and reasons', async () => {
  const md = toMarkdown(await run(syntheticRun()));
  assert.match(md, /- Evidence: 5 of 7 failed test\(s\) have a trace, 4 network, 5 console/);
  assert.match(md, /## Evidence availability by test/);
  assert.match(md, /\| \[PI\] Ledger › both @smoke \| `[0-9a-f]+` \| yes, attempt 0 \(also on 1: not used\) \|/);
  assert.match(md, /- \*\*Evidence:\*\* trace 5\/7, network 4\/7, console 5\/7 \(from attempt 0, 1\)/);
  assert.match(md, /- \*\*HTTP failures:\*\* `PUT app\.test\/api\/Ledger\/UpdateReceivedPayment\/\{id\} → 500` in 4\/7 test\(s\)/);
  assert.match(md, /network and console: no trace was recorded for this test/);
  const order = ['## Failure groups', '## Evidence availability by test', '## Unknown (7)', '## Evidence and diagnosis by group', '## Missing evidence and limitations'];
  let at = -1;
  for (const h of order) {
    const next = md.indexOf(h, at + 1);
    assert.ok(next > at, `${h} after the previous section`);
    at = next;
  }
});

test('a saved summary replaces a removed trace in a later analysis', async () => {
  const dir = syntheticRun();
  const first = await run(dir, { writeTraceSummaries: true });
  const entry = first.traceSummaries.find((s) => s.trace.includes('-first-'));
  assert.equal(entry.written, true);
  fs.rmSync(path.join(dir, ...entry.trace.split('/')));
  const again = await run(dir);
  const d = byTitle(again, 'first').diagnostics;
  assert.equal(d.trace.source, 'trace-summary');
  assert.equal(d.network.available, true);
  assert.deepEqual(d.httpFailures, byTitle(first, 'first').diagnostics.httpFailures);
  assert.deepEqual(d.expectedRequests, byTitle(first, 'first').diagnostics.expectedRequests);
  assert.equal(again.evidenceAvailability.fromSavedSummary, 1);
  assert.deepEqual(again.traceSummaries, [], 'nothing written without writeTraceSummaries');
});

test('KEEP_TRACES: keep by default; remove only verified, unchanged traces inside test-results', async () => {
  assert.equal(traceRetentionMode({}).mode, 'keep');
  for (const v of ['1', 'true', 'YES', '']) assert.equal(traceRetentionMode({ KEEP_TRACES: v }).mode, 'keep');
  for (const v of ['0', 'false', 'No']) assert.equal(traceRetentionMode({ KEEP_TRACES: v }).mode, 'remove-after-analysis');
  assert.equal(traceRetentionMode({ KEEP_TRACES: 'maybe' }).mode, 'keep', 'unrecognised values keep traces');

  const dir = syntheticRun();
  const result = await run(dir, { writeTraceSummaries: true });
  const reportDir = path.join(dir, 'playwright-report');
  fs.mkdirSync(path.join(reportDir, 'data'), { recursive: true });
  const firstEntry = result.traceSummaries.find((s) => s.trace.includes('-first-'));
  fs.writeFileSync(path.join(reportDir, 'data', `${firstEntry.traceSha1}.zip`), 'copy');
  fs.writeFileSync(path.join(reportDir, 'data', 'unrelated.png'), 'keep me');

  // Tamper: one trace changed after its summary was written, one summary deleted, one entry pointing outside.
  const changed = result.traceSummaries.find((s) => s.trace.includes('-ci-'));
  fs.appendFileSync(path.join(dir, ...changed.trace.split('/')), 'x');
  const noSummary = result.traceSummaries.find((s) => s.trace.includes('-both-'));
  fs.rmSync(path.join(dir, ...noSummary.summary.split('/')));
  const outside = path.join(dir, 'outside.zip');
  fs.writeFileSync(outside, 'not a test result');
  const analysisFile = path.join(dir, 'analysis.json');
  fs.writeFileSync(analysisFile, JSON.stringify({ traceSummaries: [...result.traceSummaries, { trace: 'outside.zip', summary: 'outside.summary.json', traceSha1: 'abc', written: true }] }));

  const r = removeAnalysedTraces({ analysisFile, artifactsRoot: dir, reportDir });
  assert.ok(r.removed.some((t) => t.includes('-first-')));
  assert.ok(!fs.existsSync(path.join(dir, ...firstEntry.trace.split('/'))));
  assert.ok(fs.existsSync(path.join(dir, ...firstEntry.summary.split('/'))), 'summary kept');
  assert.equal(r.reportCopiesRemoved, 1);
  assert.ok(fs.existsSync(path.join(reportDir, 'data', 'unrelated.png')));
  const keptReason = (part) => r.kept.find((k) => k.trace.includes(part))?.reason;
  assert.match(keptReason('-ci-'), /changed after its summary/);
  assert.match(keptReason('-both-'), /summary could not be read/);
  assert.match(keptReason('outside.zip'), /not a trace\.zip inside test-results/);
  for (const part of ['-ci-', '-both-']) assert.ok(fs.existsSync(path.join(dir, ...result.traceSummaries.find((s) => s.trace.includes(part)).trace.split('/'))));
  assert.ok(fs.existsSync(outside));

  // No analysis.json: nothing is removed.
  const none = removeAnalysedTraces({ analysisFile: path.join(dir, 'missing.json'), artifactsRoot: dir, reportDir });
  assert.deepEqual(none.removed, []);
});
