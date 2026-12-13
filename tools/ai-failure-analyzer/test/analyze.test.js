'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { analyze, assertRedacted } = require('../lib/analyze');
const { writeReports, toMarkdown } = require('../lib/report');
const { MockProvider } = require('../providers/mock');
const { FailureAnalysisProvider, validateResult } = require('../providers/provider');
const { createProvider } = require('../providers');
const { CATEGORIES: C } = require('../lib/categories');
const { FIXTURE, RESULTS, tempDir } = require('./helpers');

const base = { resultsFile: RESULTS, sourceRoot: FIXTURE, redactOptions: { secretValues: [] } };
const run = (extra = {}) => analyze({ ...base, ...extra });
const byTitle = (result, re) => result.failures.find((f) => re.test(f.title));

/** A provider that records what it was sent and answers like an AI would. */
class SpyAiProvider extends FailureAnalysisProvider {
  constructor(answer) {
    super();
    this.answer = answer;
    this.requests = [];
  }

  get info() {
    return { name: 'spy', kind: 'ai', model: 'spy-model', sendsDataExternally: true, supportsImages: false };
  }

  async analyze(request) {
    this.requests.push(request);
    return typeof this.answer === 'function' ? this.answer(request) : this.answer;
  }
}

test('mock run classifies the synthetic failures and marks every result as mock', async () => {
  const r = await run();
  assert.equal(r.isMock, true);
  assert.match(r.notice, /^MOCK ANALYSIS/);
  assert.deepEqual(r.totals.byCategory, {
    [C.AUTOMATION]: 3,
    [C.APPLICATION]: 1,
    [C.TEST_DATA]: 1,
    [C.ENVIRONMENT]: 5,
    [C.UNKNOWN]: 1,
  });
  assert.ok(r.failures.every((f) => f.classification.source === 'mock' && f.classification.provider === 'mock'));
  assert.ok(r.failures.every((f) => f.classification.summary.startsWith('[MOCK]')));
  assert.equal(byTitle(r, /Note list shows saved note/).classification.category, C.UNKNOWN);
  assert.equal(byTitle(r, /Case number shown/).classification.category, C.APPLICATION);
  assert.equal(r.flaky.length, 1);
});

test('one provider call per failure group, each with redacted evidence only', async () => {
  const mock = new MockProvider();
  const r = await run({ provider: mock });
  assert.equal(mock.requests.length, r.totals.groups);
  const sent = JSON.stringify(mock.requests);
  assert.doesNotMatch(sent, /qa\.user@example\.com|owner@example\.com|555-123-4567/);
  assert.doesNotMatch(sent, /FAKE-WEBM|FAKE-TRACE|FAKE-PNG/);
  const env = mock.requests.find((q) => q.widespread);
  assert.equal(env.memberCount, 5);
});

test('assertRedacted refuses evidence that still contains sensitive data', () => {
  assert.throws(() => assertRedacted({ evidence: { error: 'login a@b.io password=Hunter2' } }, { secretValues: [] }), /refusing to send unredacted evidence/);
  assert.doesNotThrow(() => assertRedacted({ evidence: { error: 'login [REDACTED:EMAIL]' } }, { secretValues: [] }));
});

test('an AI provider result is labelled AI, and its application-defect call without direct evidence is overruled', async () => {
  const spy = new SpyAiProvider({
    category: C.APPLICATION,
    confidence: 0.95,
    summary: 'The page shows the wrong value.',
    rootCause: 'Looks like a bug.',
    evidence: ['Expected differs from received'],
    recommendedAction: 'Raise a bug.',
  });
  const r = await run({ provider: spy });
  assert.equal(r.isMock, false);
  assert.match(r.notice, /^AI-GENERATED/);
  const plain = byTitle(r, /Note list shows saved note/).classification;
  assert.equal(plain.source, 'ai');
  assert.equal(plain.proposedCategory, C.APPLICATION);
  assert.equal(plain.category, C.UNKNOWN, 'no direct evidence, so not an application defect');
  assert.match(plain.guardrail, /direct evidence/);
  const withAlert = byTitle(r, /Case number shown/).classification;
  assert.equal(withAlert.category, C.APPLICATION, 'kept where the page showed an error');
});

test('a provider that throws or returns a malformed answer gives UNKNOWN, and the run still completes', async () => {
  const broken = new SpyAiProvider((req) => {
    if (req.widespread) throw new Error('rate limited');
    return { category: 'BUG', confidence: 2 };
  });
  const r = await run({ provider: broken });
  assert.ok(r.failures.every((f) => f.classification.category === C.UNKNOWN));
  assert.ok(r.failures.every((f) => f.classification.source === 'error'));
  assert.match(byTitle(r, /Open firm dashboard/).classification.providerError, /rate limited/);
  assert.match(byTitle(r, /Add party/).classification.providerError, /invalid provider result/);
});

test('groups past --max-groups are not sent and are reported as skipped', async () => {
  const mock = new MockProvider();
  const r = await run({ provider: mock, maxGroups: 2 });
  assert.equal(mock.requests.length, 2);
  assert.equal(r.totals.analysedGroups, 2);
  const skipped = r.failures.filter((f) => f.classification.source === 'skipped');
  assert.ok(skipped.length > 0);
  assert.ok(skipped.every((f) => f.classification.category === C.UNKNOWN));
});

test('mock overrides drive specific answers, still through the guardrails', async () => {
  const id = (await run()).failures.find((f) => /Add party/.test(f.title)).id;
  const r = await run({
    providerOptions: {
      overrides: { [id]: { category: C.TEST_DATA, confidence: 0.55, summary: 's', rootCause: 'r', evidence: [], recommendedAction: 'a' } },
    },
  });
  const c = byTitle(r, /Add party/).classification;
  assert.equal(c.proposedCategory, C.TEST_DATA);
  assert.equal(c.category, C.UNKNOWN, '0.55 is below the confidence floor');
});

test('reports are written as JSON and Markdown, with the mock banner and artifact links', async () => {
  const r = await run();
  const out = tempDir();
  const { jsonPath, mdPath } = writeReports(r, out, { artifactsLinkBase: path.relative(out, FIXTURE).replace(/\\/g, '/') });
  const json = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  assert.equal(json.schemaVersion, 2);
  assert.equal(json.failures.length, 11);
  const md = fs.readFileSync(mdPath, 'utf8');
  assert.match(md, /MOCK ANALYSIS: not AI-generated/);
  assert.match(md, /## Environment issue \(5\)/);
  assert.match(md, /## Unknown \(1\)/);
  assert.match(md, /Possible categories:/);
  assert.match(md, /\[trace\]\([^)]*case-notes-Notes-Delete-note-smoke-chromium-retry1\/trace\.zip\)/);
  assert.match(md, /## Flaky/);
  assert.doesNotMatch(md, /qa\.user@example\.com|owner@example\.com|Hunter2/);
});

test('Markdown for an AI run carries the AI banner instead', async () => {
  const spy = new SpyAiProvider({ category: C.UNKNOWN, confidence: 0.2, summary: 's', rootCause: 'r', evidence: [], recommendedAction: 'a' });
  const md = toMarkdown(await run({ provider: spy }));
  assert.match(md, /AI-generated analysis/);
  assert.doesNotMatch(md, /MOCK ANALYSIS/);
});

test('provider registry: mock by default, planned providers fail loudly', () => {
  assert.equal(createProvider('mock').info.kind, 'mock');
  assert.throws(() => createProvider('anthropic'), /planned but not implemented/);
  assert.throws(() => createProvider('nope'), /Unknown provider/);
});

test('validateResult lists every problem', () => {
  assert.throws(() => validateResult({ category: 'X', confidence: 5, evidence: 'no' }), /category .*confidence .*summary .*rootCause .*recommendedAction .*evidence/);
});

test('CLI writes both reports and never fails the build by default', async () => {
  const { spawnSync } = require('child_process');
  const out = tempDir();
  const cli = path.join(__dirname, '..', 'cli.js');
  const ok = spawnSync(process.execPath, [cli, '--results', RESULTS, '--source-root', FIXTURE, '--out', out], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(fs.existsSync(path.join(out, 'analysis.json')));
  assert.ok(fs.existsSync(path.join(out, 'analysis.md')));

  const missing = spawnSync(process.execPath, [cli, '--results', path.join(out, 'nope.xml'), '--out', out], { encoding: 'utf8' });
  assert.equal(missing.status, 0, 'non-blocking by default');
  assert.match(missing.stderr, /did not complete/);
  const strict = spawnSync(process.execPath, [cli, '--results', path.join(out, 'nope.xml'), '--out', out, '--strict'], { encoding: 'utf8' });
  assert.equal(strict.status, 1);
});
