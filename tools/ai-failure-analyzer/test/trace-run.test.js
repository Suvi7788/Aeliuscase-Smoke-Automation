'use strict';

// First-attempt diagnostics, end to end: the real Playwright test runner with the AeliusCase project's own
// trace setting, run through run-local.js on the isolated fixture project in fixtures/trace-run (a
// throwaway localhost page with fake data). Nothing here touches the AeliusCase tests or any application.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { pathToFileURL } = require('url');
const { tempDir } = require('./helpers');

const REPO = path.join(__dirname, '..', '..', '..');
const RUNNER = path.join(__dirname, '..', 'run-local.js');
const FIXTURE_PROJECT = path.join(__dirname, 'fixtures', 'trace-run');
const REPO_NODE_MODULES = path.join(REPO, 'node_modules');

// Planted in the fixture page, its requests and responses; none may reach a report or a saved summary.
const FAKE = ['eyJhbGciOiJIUzI1NiJ9', 'FAKE-ACCESS-TOKEN-RUN', 'FAKE-PASSWORD-RUN', 'FAKE-SESSION-COOKIE-RUN', 'fake.runner@example.com', '321-54-9876', '555-987-6543', 'Fake Clientname', 'Bearer'];

const chromiumInstalled = (() => {
  try {
    const { chromium } = require(path.join(REPO_NODE_MODULES, '@playwright', 'test'));
    return fs.existsSync(chromium.executablePath());
  } catch {
    return false;
  }
})();
const skip = !chromiumInstalled && 'Chromium is not installed';

const CLEAN_ENV = ['CI', 'ENV', 'AI_PROVIDER', 'SKIP_FAILURE_ANALYSIS', 'TEST_LOCAL_RESULTS', 'TEST_LOCAL_OUT', 'KEEP_TRACES', 'TEST_USERNAME', 'TEST_PASSWORD', 'PLAYWRIGHT_HTML_OUTPUT_DIR', 'PLAYWRIGHT_HTML_REPORT', 'FIXTURE_TRACE', 'FIXTURE_RETRIES'];

/** use.trace, retries, screenshot and video from the project's playwright.config.js, read in a child process. */
function projectSettings(extraEnv = {}) {
  const env = { ...process.env };
  for (const n of CLEAN_ENV) delete env[n];
  Object.assign(env, extraEnv);
  const script = `const c = (await import(${JSON.stringify(pathToFileURL(path.join(REPO, 'playwright.config.js')).href)})).default;
process.stdout.write('\\nSETTINGS=' + JSON.stringify({ trace: c.use.trace, retries: c.retries, screenshot: c.use.screenshot, video: c.use.video }) + '\\n');`;
  // Run from an empty folder so the config finds no .env file to load.
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: tempDir('pw-config-'), env, encoding: 'utf8' });
  const line = (run.stdout || '').split('\n').find((l) => l.startsWith('SETTINGS='));
  assert.ok(line, `could not read playwright.config.js: ${run.stderr}`);
  return JSON.parse(line.slice('SETTINGS='.length));
}

let projectTrace;
function project() {
  projectTrace ??= projectSettings().trace;
  const dir = tempDir('trace-run-');
  fs.cpSync(FIXTURE_PROJECT, dir, { recursive: true });
  return dir;
}

function runLocal(dir, args, extraEnv = {}) {
  const env = { ...process.env, NODE_PATH: REPO_NODE_MODULES };
  for (const n of CLEAN_ENV) delete env[n];
  Object.assign(env, { FIXTURE_TRACE: JSON.stringify(projectTrace) }, extraEnv);
  const run = spawnSync(process.execPath, [RUNNER, ...args], { cwd: dir, env, encoding: 'utf8', timeout: 180000 });
  return { code: run.status, out: `${run.stdout}\n${run.stderr}` };
}

/** Every file under dir/sub, as forward-slash paths relative to dir. */
function filesUnder(dir, sub) {
  const root = path.join(dir, sub);
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { recursive: true }).map((p) => `${sub}/${String(p).replace(/\\/g, '/')}`).filter((p) => fs.statSync(path.join(dir, p)).isFile());
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function assertNoFake(text, where) {
  for (const v of FAKE) assert.ok(!text.includes(v), `${where} must not contain "${v}"`);
}

test('the project config records the first attempt and keeps it on failure; retries, screenshots and video unchanged', () => {
  const local = projectSettings();
  assert.deepEqual(local, { trace: { mode: 'retain-on-first-failure', screenshots: false }, retries: 0, screenshot: 'only-on-failure', video: 'retain-on-failure' });
  assert.equal(projectSettings({ CI: '1' }).retries, 2, 'CI retries unchanged');
});

test('a first-attempt failure without retries has a trace with network and console evidence; a passed test leaves nothing', { skip }, () => {
  const dir = project();
  const { code, out } = runLocal(dir, ['--grep', '@trace-fail|@trace-pass']);
  assert.equal(code, 1, out);

  const traces = filesUnder(dir, 'test-results').filter((f) => f.endsWith('trace.zip'));
  assert.equal(traces.length, 1, `one trace, for the failed test only: ${traces}`);
  assert.match(traces[0], /receipt-save-shows-a-confirmation/);
  assert.ok(!/-retry\d/.test(traces[0]), 'from the first attempt');
  assert.ok(!filesUnder(dir, 'test-results').some((f) => /receipts-page-opens/.test(f)), 'the passed test left no artifacts');

  const a = readJson(path.join(dir, 'ai-analysis', 'analysis.json'));
  assert.equal(a.failures.length, 1);
  const d = a.failures[0].diagnostics;
  assert.equal(d.trace.recorded, true);
  assert.equal(d.trace.source, 'trace');
  assert.equal(d.trace.attempt, 0);
  assert.equal(d.network.available, true);
  assert.equal(d.console.available, true);
  assert.ok(d.console.consoleErrors >= 1 && d.console.pageErrors >= 1, JSON.stringify(d.console));
  const put = d.httpFailures.find((h) => h.method === 'PUT');
  assert.equal(put.path, '/api/Ledger/UpdateReceivedPayment/{id}');
  assert.equal(put.status, 500);
  assert.match(put.errorMessage, /Receipt could not be saved/);
  assert.deepEqual(a.evidenceAvailability, { failures: 1, withTrace: 1, withNetwork: 1, withConsole: 1, fromSavedSummary: 0 });
  assert.deepEqual(a.traceSummaries, [], 'no summaries written while traces are kept');
  assert.ok(fs.existsSync(path.join(dir, traces[0])), 'the raw trace is kept by default');
  assert.equal(readJson(path.join(dir, 'ai-analysis', 'last-run.json')).traceRetention.mode, 'keep');

  const md = fs.readFileSync(path.join(dir, 'ai-analysis', 'analysis.md'), 'utf8');
  assert.match(md, /## Evidence availability by test/);
  assert.match(md, /UpdateReceivedPayment\/\{id\} → 500/);
  assertNoFake(md, 'analysis.md');
  assertNoFake(JSON.stringify(a), 'analysis.json');
});

test('with retries, a failed test has one trace (first attempt) and a flaky test is not analysed', { skip }, () => {
  const dir = project();
  const { code, out } = runLocal(dir, ['--grep', '@trace-fail|@trace-flaky'], { FIXTURE_RETRIES: '1' });
  assert.equal(code, 1, out);
  const all = filesUnder(dir, 'test-results');
  const failTraces = all.filter((f) => /receipt-save-shows-a-confirmation/.test(f) && f.endsWith('trace.zip'));
  assert.equal(failTraces.length, 1, `exactly one trace for the failed test: ${failTraces}`);
  assert.ok(!/-retry\d/.test(failTraces[0]), 'the retry was not recorded');
  assert.ok(all.some((f) => /receipt-save-shows-a-confirmation.*-retry1\//.test(f)), 'the retry ran and left its own screenshot');

  const a = readJson(path.join(dir, 'ai-analysis', 'analysis.json'));
  assert.equal(a.failures.length, 1, 'the flaky test is not a failure');
  assert.equal(a.flaky.length, 1);
  const f = a.failures[0];
  assert.equal(f.retries, 1);
  assert.equal(f.diagnostics.trace.attempt, 0);
  assert.deepEqual(f.diagnostics.trace.otherAttempts, []);
  assert.equal(a.groups[0].evidenceCoverage.httpFailures.find((h) => h.method === 'PUT').tests, 1, 'counted once, not once per attempt');
});

test('KEEP_TRACES=0 removes a raw trace and its HTML report copy only after analysis, keeping a redacted summary', { skip }, () => {
  const dir = project();
  const { code, out } = runLocal(dir, ['--grep', '@trace-fail'], { KEEP_TRACES: '0' });
  assert.equal(code, 1, out);
  const all = filesUnder(dir, 'test-results');
  assert.equal(all.filter((f) => f.endsWith('trace.zip')).length, 0, 'raw trace removed');
  const summaries = all.filter((f) => f.endsWith('trace.summary.json'));
  assert.equal(summaries.length, 1);
  assert.equal(filesUnder(dir, 'playwright-report').filter((f) => f.endsWith('.zip')).length, 0, 'the HTML report copy is removed too');

  const status = readJson(path.join(dir, 'ai-analysis', 'last-run.json'));
  assert.equal(status.traceRetention.mode, 'remove-after-analysis');
  assert.equal(status.traceRetention.removed, 1);
  assert.equal(status.traceRetention.reportCopiesRemoved, 1);
  assert.deepEqual(status.traceRetention.kept, []);
  assert.match(out, /Traces \(KEEP_TRACES=0\): 1 removed after analysis/);

  // This run's report was made from the raw trace, before it was removed.
  const a = readJson(path.join(dir, 'ai-analysis', 'analysis.json'));
  assert.equal(a.failures[0].diagnostics.network.available, true);
  const summaryText = fs.readFileSync(path.join(dir, summaries[0]), 'utf8');
  assertNoFake(summaryText, 'trace.summary.json');
  assert.match(summaryText, /UpdateReceivedPayment\/\{id\}/);

  // A later analysis of the same results reads the saved summary.
  const again = spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), '--results', 'results.xml', '--out', 'again'], { cwd: dir, encoding: 'utf8' });
  assert.equal(again.status, 0, again.stderr);
  const b = readJson(path.join(dir, 'again', 'analysis.json'));
  assert.equal(b.failures[0].diagnostics.trace.source, 'trace-summary');
  assert.equal(b.failures[0].diagnostics.network.available, true);
  assert.deepEqual(b.failures[0].diagnostics.httpFailures, a.failures[0].diagnostics.httpFailures);
  assert.match(fs.readFileSync(path.join(dir, 'again', 'analysis.md'), 'utf8'), /saved summary/);
});

test('KEEP_TRACES=0 keeps every trace when the analysis fails', { skip }, () => {
  const dir = project();
  const { code, out } = runLocal(dir, ['--grep', '@trace-fail'], { KEEP_TRACES: '0', AI_PROVIDER: 'no-such-provider' });
  assert.equal(code, 1, out);
  assert.match(out, /Failure analysis FAILED/);
  assert.equal(filesUnder(dir, 'test-results').filter((f) => f.endsWith('trace.zip')).length, 1, 'trace kept');
  assert.equal(filesUnder(dir, 'playwright-report').filter((f) => f.endsWith('.zip')).length, 1, 'HTML report copy kept');
  const status = readJson(path.join(dir, 'ai-analysis', 'last-run.json'));
  assert.equal(status.analysis, 'failed');
  assert.equal(status.traceRetention.removed, 0);
});
